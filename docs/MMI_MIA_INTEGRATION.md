# MMI and Mia integration

**Goal:** make Mia cheaper and more reliable for questions the app can answer from accepted data, without removing her personality, memory, voice, safety rules or existing AI provider.

## 1. What changed

```mermaid
sequenceDiagram
  participant U as User
  participant C as Mia client
  participant A as /api/mia
  participant R as MMI router
  participant D as Retrieval/safety
  participant L as Lovable AI

  U->>C: Ask a recipe question
  C->>A: POST messages
  A->>A: Auth + rate limit
  A->>R: routeMmiRequest
  alt high-confidence supported task
    R->>D: retrieve + safety
    D-->>A: reply + mmi metadata
    A-->>C: deterministic reply
  else unsupported or low confidence
    R-->>A: fallback
    A->>A: requireAiCredit
    A->>L: existing Mia prompt
    L-->>A: answer
    A-->>C: AI reply
  end
```

## 2. Personality preservation

- `MIA_INSTRUCTIONS` and `miaIntentGuidance` are unchanged for AI fallback.
- Deterministic answers are factual and short; they do not pretend to be a different assistant.
- Voice mode still uses the existing speech path; deterministic answers are returned as normal replies and can be spoken by the existing client.
- Conversation history and memory are unchanged.
- Allergen and food-safety rules remain conservative.
- No fake model response is introduced.

## 3. Recipe experience

- Retrieval returns accepted recipe IDs, ingredients, method, time, servings, allergens, source and verification status.
- Recipe cards outside Mia are unchanged; MMI does not replace Firestore recipe documents.
- Generated recipe records carry “not human-verified” provenance.
- If no recipe is confident, Mia’s existing recipe generation handles the request.

## 4. Quota behaviour

Deterministic answers are not AI inference:

- server: router runs before `requireAiCredit`;
- client: `mmi` metadata prevents local free-quota decrement;
- stream parser: `src/lib/ai-api.ts` preserves `mmi` in SSE responses.

Existing free/premium entitlement still applies before the request and existing rate limits still protect the endpoint.

## 5. Safety behaviour

Examples:

| User | Saved allergy | Result |
|---|---|---|
| “Recommend me a bobotie recipe.” | Eggs | `blocked`; no recipe returned; explanation |
| “What ingredients do I need for bobotie?” | Eggs | Ingredients + explicit conflict warning |
| “Is Bobotie gluten-free?” | None | Stored allergen answer + disclaimer |
| “Can I freeze leftover chicken?” | None | USDA FSIS storage/temperature guidance |

If the profile lookup fails, the router still works but cannot apply personal allergy filters. The answer includes general allergen disclaimers. Do not treat a failed profile lookup as proof of safety.

## 6. Observability

- `mmi.latencyMs` is returned for every deterministic answer.
- Server logs include task, status and error name only.
- No message text, pantry content or allergy list is logged by the router.
- Shadow mode remains opt-in and disabled.

## 7. Failure behaviour

| Failure | Behaviour |
|---|---|
| Retrieval throws | Log error name; fall through to AI |
| No confident match | Fall through to AI |
| Unsupported intent | Fall through to AI |
| Provider unavailable | Existing bounded 502 |
| Firestore quota | Existing bounded 503 |
| Router disabled | Existing AI-only path |

## 8. UI follow-up

The current client consumes `reply`; `mmi` metadata is additive. A future UI can render recipe cards, provenance badges and safety warnings from `mmi.recipeIds`/`mmi.safety` without changing the API contract. This branch does not redesign the Mia screen.


## 8. Parent orchestrator integration (2026-12-03 follow-up)

The API now calls `orchestrateParentReply()` after the deterministic router declines. The orchestrator:

1. maps the task to one of 15 capabilities;
2. runs deterministic specialists when recipe ingredients are supplied (scaling, shopping list);
3. selects the parent only for parent-required capabilities;
4. calls the existing provider adapter with the existing Mia instructions;
5. reviews the parent output;
6. retries retryable failures within the configured cap;
7. returns a safe fallback or a bounded API error.

The existing `{ reply, quota? }` response shape is preserved. Streaming still works through `streamParentReply()` and the existing SSE contract. `mmi` metadata remains on deterministic responses.

Parent provider status is available to admins through `getMmiStatus()`; it exposes no key, endpoint or raw error.
