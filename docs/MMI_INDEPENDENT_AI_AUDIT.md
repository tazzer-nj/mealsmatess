# MMI independent AI audit

**Audit date:** 2026-12-03
**Branch:** `feat/mmi-independent-ai`
**Starting reference:** `bc4a904` (`feat(mmi): add safe deterministic router and retrieval`)
**Production URL:** https://mealsmates.site
**Audit scope:** repository state, MMI runtime, datasets, training/evaluation assets, model registry, MealMate integration, security and infrastructure blockers.

> This document separates verified repository behaviour from infrastructure that has not been provisioned. Nothing is marked production-approved without evidence.

---

## 1. Executive summary

MMI is **not yet an independently hosted production AI system**.

What exists and works:

- A real MealMate application with Firebase authentication, Firestore data, recipe generation, saved recipes, pantry, planner, Mia chat, RevenueCat/Whop entitlement code and Vercel deployment configuration.
- A deterministic MMI router and retrieval layer with allergen filtering, provenance and a kill switch.
- A parent orchestrator that selects deterministic capabilities first and falls back to the configured language-model provider.
- An OpenAI-compatible open-source provider path (`OPEN_SOURCE_AI_BASE_URL`, `OPEN_SOURCE_AI_MODEL`, `OPEN_SOURCE_AI_API_KEY`).
- A real experimental Qwen2.5-0.5B LoRA adapter and CPU training/evaluation scripts.
- A 1,100-case candidate evaluation corpus and a 35-recipe validated pilot dataset.

What does not exist yet:

- A provisioned cloud GPU inference service.
- A production-qualified open-weight parent model.
- Human-verified evaluation cases (0 of 1,100).
- A commercially cleared training corpus.
- A trained model that beats the baseline on held-out quality and latency gates.
- A verified production deployment of this branch.

The application must keep using the existing provider fallback until the owned model passes the promotion gates.

---

## 2. Verified architecture

```mermaid
flowchart TD
  A[Web / Android / Instagram browser] --> B[Authenticated Mia API]
  B --> C[MMI central router]
  C -->|high-confidence recipe, pantry or food-safety task| D[Deterministic answer]
  D --> E[Allergen and safety filter]
  E --> B
  C -->|unsupported or low confidence| F[MMI parent orchestrator]
  F --> G[Deterministic specialists]
  G --> B
  F --> H[Parent provider adapter]
  H -->|OPEN_SOURCE_AI_BASE_URL| I[Independent OpenAI-compatible endpoint]
  H -->|fallback| J[Lovable / Vercel / Gemini]
  I --> B
  J --> B
```

The independent path is implemented in code. It becomes active only when `OPEN_SOURCE_AI_BASE_URL` is set. No independent endpoint is configured in this environment.

---

## 3. Repository inventory

| Area                          | Current state                                                                 | Evidence                                                   |
| ----------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Application routes            | Present                                                                       | `src/routes/`                                              |
| Authentication                | Firebase client + Admin adapter                                               | `src/lib/firebase*`, `src/server/firebase-admin.ts`        |
| Subscription handling         | RevenueCat + Whop code present                                                | `src/server/revenuecat.ts`, `src/server/whop.ts`           |
| Mia chat API                  | Present, streaming SSE, auth and rate limits                                  | `src/routes/api/mia.ts`                                    |
| Deterministic router          | Present, 21 task families                                                     | `src/lib/mmi/router.server.ts`                             |
| Retrieval                     | Present, stopwords, synonyms, typo tolerance, allergen filtering              | `src/lib/mmi/retrieval.server.ts`                          |
| Food safety                   | Present, USDA FSIS reference table                                            | `src/lib/mmi/food-safety.ts`                               |
| Parent orchestrator           | Present                                                                       | `src/lib/mmi/parent/parent-orchestrator.server.ts`         |
| Parent provider adapter       | Lovable/Vercel/Gemini, local Qwen, and open-source OpenAI-compatible endpoint | `src/lib/mmi/parent/lovable-provider.server.ts`            |
| Open-source streaming         | Added in this branch                                                          | `src/lib/ai-engine.server.ts`                              |
| Open-source structured output | Fixed in this branch                                                          | `src/lib/ai-engine.server.ts`                              |
| Capability registry           | 15 capabilities with schemas and modes                                        | `src/lib/mmi/capabilities.ts`                              |
| Specialist handlers           | Scaling, shopping list, ingredient parsing                                    | `src/lib/mmi/specialists.server.ts`                        |
| Teacher pipeline              | Quarantine, checksum, dedupe, human-approval export gate                      | `src/lib/mmi/parent/teacher-pipeline.server.ts`            |
| Model registry (code)         | 13 candidate/experimental entries, 0 approved                                 | `src/lib/mmi/registry.ts`                                  |
| Model registry (data)         | 6 entries, 0 approved                                                         | `data/mmi/models/registry.json`                            |
| Evaluation candidates         | 1,100, 0 human-verified                                                       | `data/mmi/eval-candidates.jsonl`, `data/mmi/manifest.json` |
| Validated pilot recipes       | 35                                                                            | `data/mmi/validated/pilot-100-accepted.jsonl`              |
| Training examples             | 152 total in `sft.jsonl`; 35 pilot SFT examples                               | `data/mmi/training/`                                       |
| Historical adapter            | Qwen2.5-0.5B food LoRA                                                        | `data/mmi/models/qwen2.5-0.5b-food-lora/`                  |
| Pilot adapter                 | Qwen2.5-0.5B pilot LoRA                                                       | `data/mmi/models/qwen2.5-0.5b-pilot-lora/`                 |
| Benchmark scripts             | Hosted, local GGUF, Transformers, LoRA loss                                   | `scripts/mmi/`                                             |
| Endpoint verification         | Added in this branch                                                          | `scripts/mmi/check_mmi_endpoint.mjs`                       |
| Endpoint benchmark            | Added in this branch                                                          | `scripts/mmi/run_endpoint_benchmark.mjs`                   |
| Deployment artifacts          | Vercel config present; MMI GPU artifacts added in this branch                 | `vercel.json`, `deploy/mmi/`                               |

---

## 4. What works, what is experimental, what is blocked

### Working and test-covered

- Deterministic recipe retrieval with confidence thresholds.
- Allergen filtering and unsafe-recommendation blocking.
- Food-safety answers with a cited reference table.
- Empty-pantry answers without waiting for a language model.
- Theme switching when subscription verification is unavailable (free themes stay local).
- Parent fallback to a safe capability-specific reply when the provider fails.
- Open-source endpoint support for text, structured output and streaming.
- Authentication and user-scoped API access.
- Production build and TypeScript checks.

### Experimental

- Qwen2.5-0.5B food LoRA and pilot LoRA adapters.
- Local Qwen parent provider (`MMI_LOCAL_ENDPOINT`).
- Teacher candidate pipeline.
- Deterministic specialist scaling and shopping-list helpers.
- Shadow-mode evaluation.

### Blocked

| Blocker                     | Why it blocks                                           | Required action                                                   |
| --------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| No cloud GPU                | Cannot serve a 7B+ open-weight model at product latency | Approve provider, GPU type, budget and duration                   |
| No independent endpoint     | `OPEN_SOURCE_AI_BASE_URL` is unset                      | Provision vLLM or compatible service and set server-side env vars |
| 0 human-verified evals      | Automated cases cannot prove quality or safety          | Named human review and adjudication                               |
| CC BY-SA training text      | Commercial licence review incomplete                    | Legal decision or replacement corpus                              |
| Firestore quota             | Production reads have been exhausted historically       | Restore/raise quota and verify health endpoint                    |
| No real device/browser      | Instagram/Android issues cannot be proven in Chromium   | Device lab or emulator verification                               |
| No deployment authorisation | Production deploy is an external action                 | Explicit approval and Vercel access                               |

---

## 5. Gap analysis against the MMI program

| Program phase                    | Status                  | Notes                                                                                                                   |
| -------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 0. Repository audit              | **This document**       | Current runtime inspected; stale docs are not treated as evidence                                                       |
| 1. Parent model benchmark        | Partial                 | 1,100 cases and scripts exist; no GPU baseline; candidates not fully benchmarked                                        |
| 2. Cloud GPU infrastructure      | Artifacts only          | Compose and verification script added; no resource provisioned                                                          |
| 3. Parent orchestrator           | Implemented             | Deterministic-first, capability selection, review, retry, fallback, telemetry                                           |
| 4. Specialist capabilities       | Partial                 | Deterministic scaling/shopping/pantry/food safety exist; nutrition, vision and full meal planning still provider-backed |
| 5. 100,000-example dataset       | Not achieved            | 152 SFT examples; pilot only                                                                                            |
| 6. Open dataset catalogue        | Partial                 | Wikibooks corpus and governance docs exist; commercial clearance incomplete                                             |
| 7. Provider-independent pipeline | Partial                 | Teacher interface exists; dataset generation still small                                                                |
| 8. Training                      | Experimental            | CPU LoRA only; no GPU SFT/QLoRA run                                                                                     |
| 9. Model registry                | Implemented             | 0 approved; promotion gates enforced                                                                                    |
| 10. Retrieval                    | Implemented for recipes | No hybrid embedding benchmark at scale                                                                                  |
| 11. Tool calling                 | Partial                 | Safe specialist operations exist; no broad model-driven tool registry                                                   |
| 12. Evaluation                   | Partial                 | 1,100 candidates; 0 human-verified; objective scoring scripts exist                                                     |
| 13. Self-improvement             | Partial                 | Feedback/regression loop not complete                                                                                   |
| 14. MMI API and Mia integration  | Partial                 | Mia uses orchestrator; independent endpoint is configurable but not provisioned                                         |
| 15. Security                     | Partial                 | Auth, user scoping and secret handling reviewed; full audit pending                                                     |
| 16. Production operations        | Not ready               | No GPU monitoring, cost tracking or rollback drill                                                                      |
| 17. Acceptance tests             | Partial                 | Unit/integration tests pass; real endpoint acceptance not run                                                           |
| 18. Documentation                | Partial                 | Existing docs plus this audit; several required docs still missing or stale                                             |

---

## 6. Changes made in this branch

1. Fixed `generateAiObject` so an open-source endpoint is actually used for structured output. Previously the open-source provider fell through to the Gemini branch.
2. Added real SSE streaming for the open-source OpenAI-compatible endpoint. Streaming falls back to the normal text path if the endpoint fails before the first token.
3. Added `open-source` to the parent provider status and exposed `openSourceConfigured` without leaking the endpoint or key.
4. Added `scripts/mmi/check_mmi_endpoint.mjs` to verify `/health`, `/ready`, a non-empty `/v1/models` list containing the exact model, a real chat completion and a real SSE stream.
5. Added GPU deployment artifacts under `deploy/mmi/`.
6. Preserved the existing theme and empty-pantry fixes from the previous production-readiness work.

No RevenueCat, Whop, Firebase, Supabase or existing recipe-generation code was removed. No Convex or new database was introduced. No secret was added to source.

---

## 7. Security review notes

- Provider credentials remain server-side.
- The parent status endpoint returns provider labels and model names, not URLs or keys.
- The endpoint verification script prints only whether a key is configured.
- User-scoped API access remains enforced by `authenticateApiRequest`.
- Allergy and food-safety answers remain conservative.
- Prompt-injection text is treated as data by the parent instructions.
- The main unresolved security risk is training-data provenance and the absence of a human review gate for evaluation cases.

---

## 8. Verification results

| Check                                                          | Result                                                   |
| -------------------------------------------------------------- | -------------------------------------------------------- |
| `npx tsc --noEmit`                                             | Pass                                                     |
| `npx vitest run`                                               | **100 files, 606 tests passed**                          |
| `npm run build`                                                | Pass (Nitro/PWA, `/sw.js` manifest synced)               |
| `node scripts/mmi/check_mmi_endpoint.mjs` against a local mock | Pass: health, readiness, models, chat and stream checks  |
| End-to-end Mia request through a mock independent endpoint     | Blocked by Firestore quota before the chat screen loaded |
| Firestore production reads                                     | **Blocked**: `RESOURCE_EXHAUSTED` free daily read quota  |

The endpoint verification script passed against a local mock, proving the checks work. It has not passed against a real cloud endpoint because none is provisioned.

The end-to-end Mia test confirmed a separate production blocker: the QA account can authenticate, but the access gate cannot read onboarding/preferences while Firestore is over quota, so the app shows “Could not verify your account setup”. This is an infrastructure quota issue, not an MMI provider failure. The app does not bypass the paywall or onboarding gate during the outage.

## 9. Verification commands

```bash
npx tsc --noEmit
npx vitest run
npm run build
node scripts/mmi/check_mmi_endpoint.mjs --base-url "$OPEN_SOURCE_AI_BASE_URL" --model "$OPEN_SOURCE_AI_MODEL"
MMI_API_KEY=... node scripts/mmi/run_endpoint_benchmark.mjs \
  --base-url "$OPEN_SOURCE_AI_BASE_URL" --model "$OPEN_SOURCE_AI_MODEL" \
  --limit 100 --output data/mmi/results/mmi-qwen-7b-baseline.json
```

The endpoint check requires a real independent endpoint. It cannot pass in this environment until one is provisioned.

---

## 10. Decision

Do **not** promote an owned model, remove the existing provider fallback, or claim independent production inference yet.

The next safe increment is to provision an approved GPU endpoint, run the 1,100-case benchmark against it, and compare it with the existing provider. That requires explicit approval of provider, GPU, cost and duration.
