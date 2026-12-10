# MMI parent AI architecture

**Implemented in:** `bc4a904` + this branch follow-up  
**Parent provider:** existing Lovable AI Gateway adapter, with the existing Vercel AI Gateway and Gemini SDK failover chain.  
**Status:** implemented and tested locally. Live parent calls require server-side credentials and are **not** claimed as tested in this environment.

## 1. Three layers

```mermaid
flowchart TD
  A[User message] --> B[Authentication and user context]
  B --> C[MMI task classifier]
  C --> D{Validated MMI capability?}
  D -->|deterministic or retrieval| E[MMI specialist engine]
  E --> F[Validation and safety checks]
  F --> G[Mia response]
  D -->|unsupported or low confidence| H[Parent orchestrator]
  H --> I[Lovable AI parent provider]
  I --> J[Response reviewer]
  J --> G
  J -->|invalid or failed| K[Safe fallback]
  K --> G
  G --> L[Privacy-safe telemetry]
```

### Layer A — Lovable AI parent

- Uses the existing `src/lib/ai-engine.server.ts` provider chain; no invented endpoint or header.
- The server-side key is read only from `LOVABLE_API_KEY` or `LOVABLE_AI_API_KEY`.
- The key is never returned by status, health, admin or error endpoints.
- Parent responses are treated as untrusted until reviewed.
- Parent-generated training examples are candidates only; they are not ground truth.

### Layer B — MMI specialist layer

`src/lib/mmi/capabilities.ts` defines 15 capabilities with modes, confidence thresholds, safety flags and required user context. Deterministic handlers exist for recipe retrieval, food safety, ingredient parsing, scaling and shopping-list consolidation. Parent-required capabilities are explicitly marked; the router does not pretend they are implemented deterministically.

### Layer C — Mia

Mia keeps the existing prompt, personality, voice, history, pantry context, authentication and subscription rules. Deterministic answers return before AI credits are consumed. Parent answers still consume the existing AI credit path.

## 2. Modules

| Module | Purpose |
|---|---|
| `src/lib/mmi/parent/lovable-provider.server.ts` | Secure server-only provider wrapper and explicit admin probe |
| `src/lib/mmi/parent/task-classifier.server.ts` | Maps Mia messages to task + capability |
| `src/lib/mmi/parent/model-selector.server.ts` | Chooses MMI, parent or blocked |
| `src/lib/mmi/parent/parent-orchestrator.server.ts` | Deterministic-first orchestration, parent call, validation, fallback |
| `src/lib/mmi/parent/response-reviewer.server.ts` | Rejects empty, oversized, secret-bearing or instruction-leaking output |
| `src/lib/mmi/parent/fallback-manager.server.ts` | Retry policy and safe capability-specific fallback text |
| `src/lib/mmi/parent/parent-telemetry.server.ts` | In-process counters without message content |
| `src/lib/mmi/parent/teacher-pipeline.server.ts` | Structured candidate generation, validation, dedupe, quarantine and export gates |
| `src/lib/mmi/specialists.server.ts` | Deterministic scaling, shopping list and ingredient parsing |

## 3. Request rules

1. Authenticate and rate-limit before any model call.
2. Load only the current user's profile and pantry.
3. Classify the task.
4. Try deterministic/retrieval capabilities only when confidence and safety allow.
5. Otherwise select the parent provider.
6. Review the parent output before returning it.
7. Retry at most the configured limit for retryable provider errors.
8. Return a safe fallback or a bounded API error; never expose provider internals.
9. Record capability, provider, fallback flag, success and latency only.

## 4. Response metadata

Deterministic responses expose additive `mmi` metadata. Parent responses keep the existing `{ reply, quota? }` shape so existing clients and tests do not break. Internal telemetry records parent selection and fallback without user content.

## 5. Provider status

`getParentProviderStatus()` returns only:

- configured / not configured;
- provider family;
- model label;
- server-only flag;
- which known provider is configured.

It never returns a key, authorization header, endpoint or raw error.

## 6. Configuration

| Variable | Purpose |
|---|---|
| `LOVABLE_API_KEY` / `LOVABLE_AI_API_KEY` | Parent provider key; server only |
| `AI_GATEWAY_API_KEY` | Existing Vercel gateway fallback |
| `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` | Existing Gemini fallback |
| `MMI_RETRIEVAL_ENABLED` | Deterministic router kill switch |
| `MMI_PARENT_MAX_RETRIES` | Parent retry cap (0–2) |
| `MMI_SHADOW_ENABLED` | Optional shadow comparison, off by default |

## 7. What is verified

- TypeScript, ESLint, full test suite and production build pass.
- Unit tests cover capability mapping, schemas, orchestrator deterministic/parent/fallback paths, response review, telemetry, teacher validation and API auth/streaming.
- The teacher CLI refuses to run without a parent key.
- No live parent request was made because this environment has no valid Lovable credential and no deployment authorisation.

## 8. What is not verified

- Real Lovable latency, rate-limit behaviour and cost.
- Live parent output quality on the 1,100-case corpus.
- Hosted fallback from Lovable to Vercel/Gemini under production failure.
- Human review of teacher or evaluation candidates.
