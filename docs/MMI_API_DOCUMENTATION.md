# MMI API documentation

## 1. Public Mia endpoint

`POST /api/mia`

Authentication: Firebase bearer token through the existing `authenticateApiRequest` flow. Premium/free entitlement is enforced by the existing RevenueCat/Whop path.

### Request

```json
{
  "messages": [{ "role": "user", "content": "What ingredients do I need for bobotie?" }],
  "stream": true,
  "voice": false,
  "recipe": null
}
```

`message` is also accepted as a shortcut for a single user turn.

### Deterministic response

```json
{
  "reply": "South African Beef Bobotie uses:\n- 500 g beef mince\n...",
  "mmi": {
    "engine": "retrieval",
    "task": "recipe.search",
    "status": "answered",
    "confidence": 0.52,
    "recipeIds": ["mmi-generated-5e3769cdc5628eec"],
    "warnings": ["Recipe record is generated and not human-verified."],
    "citations": [],
    "safety": {
      "safe": true,
      "matchedAllergens": [],
      "uncertainIngredients": [],
      "warning": null
    },
    "latencyMs": 2
  }
}
```

Streaming mode sends one SSE frame:

```text
data: {"done":true,"reply":"...","mmi":{...}}

```

### Fallback response

When the router does not intercept, the endpoint behaves exactly as before:

```json
{ "reply": "Mia's existing AI answer" }
```

Optional `quota` is returned after AI credit consumption, as before.

### `mmi.status`

| Status     | Meaning                                                               |
| ---------- | --------------------------------------------------------------------- |
| `answered` | Deterministic/retrieval answer; safe                                  |
| `blocked`  | The request conflicts with a saved allergy; no unsafe recipe returned |
| `fallback` | Not returned to clients; the request continues to AI                  |

### `mmi.task`

One of the 21 typed task routes in `src/lib/mmi/router.server.ts`, including food safety.

### Errors

| Status  | Code             | Meaning                                 |
| ------- | ---------------- | --------------------------------------- |
| 400     | —                | Invalid conversation or message         |
| 401/403 | —                | Authentication failure                  |
| 402     | free-limit code  | Free allowance exhausted                |
| 413     | —                | Request too large                       |
| 429     | `rate_limited`   | Rate limit or bounded preflight timeout |
| 502     | —                | AI provider failure                     |
| 503     | `database_quota` | Firestore quota exhausted               |

Error bodies do not expose provider internals.

## 2. Internal functions

### `routeMmiRequest(message, context)`

```ts
type MmiRouterResult = {
  task: MmiRouterTask;
  status: "answered" | "fallback" | "blocked";
  intercept: boolean;
  reply?: string;
  recipeIds: string[];
  confidence: number;
  safety?: MmiRetrievalSafety;
  warnings: string[];
  citations: string[];
  engine: "deterministic" | "retrieval";
  latencyMs: number;
};
```

`intercept: false` means the caller must continue to the existing AI path. It never returns a fabricated reply.

### `answerMmiRetrieval(message, context)`

Returns `MmiRetrievalAnswer | null`. Null means “not confident enough” or “unsupported intent”.

Context:

```ts
type MmiRetrievalContext = {
  preferences?: FoodPreferences | null;
  pantry?: string[];
};
```

### `answerFoodSafety(message)`

Returns sourced temperature/storage guidance or `null`. Source: `data/mmi/reference/food-safety.json` (USDA FSIS).

## 3. Environment variables

| Variable                                          | Default                  | Purpose                                                           |
| ------------------------------------------------- | ------------------------ | ----------------------------------------------------------------- |
| `MMI_RETRIEVAL_ENABLED`                           | enabled unless `"false"` | Kill switch for deterministic routing                             |
| `MMI_SHADOW_ENABLED`                              | disabled                 | Opt-in shadow comparison                                          |
| `MMI_SHADOW_ENDPOINT`                             | unset                    | Shadow receiver URL                                               |
| `LOVABLE_API_KEY` / `LOVABLE_AI_API_KEY`          | unset                    | Existing Lovable AI provider                                      |
| `MMI_LOCAL_ENDPOINT`                              | unset                    | Opt-in localhost parent endpoint, e.g. `http://127.0.0.1:8000/v1` |
| `MMI_LOCAL_MODEL`                                 | `qwen2.5-0.5b-instruct`  | Label for the local parent model                                  |
| `AI_GATEWAY_API_KEY`                              | unset                    | Existing Vercel AI Gateway provider                               |
| `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` | unset                    | Existing Gemini provider                                          |

No secret value is documented or committed.

## 4. Rate limiting and credits

Order in `src/routes/api/mia.ts`:

1. authenticate;
2. validate;
3. rate limit;
4. load profile/pantry with timeout;
5. MMI router;
6. if intercepted: return without AI credit;
7. otherwise: `requireAiCredit`;
8. existing AI provider.

The client (`src/components/mia-provider.tsx`) does not decrement local free quota when the response includes `mmi`.

## 5. Backwards compatibility

- Existing request fields are unchanged.
- Existing response `reply` is unchanged.
- `mmi` is additive.
- Streaming responses preserve `mmi` without breaking clients that only read `reply`.
- Setting `MMI_RETRIEVAL_ENABLED=false` restores the previous AI-only path.

## Parent orchestration (2026-12-03 follow-up)

`/api/mia` now uses `orchestrateParentReply()` after deterministic routing declines.

- Authentication and rate limiting still run first.
- Deterministic/retrieval answers still skip AI credit.
- Parent-required tasks call the existing provider adapter.
- Parent output is reviewed before return.
- Retryable failures are capped by `MMI_PARENT_MAX_RETRIES` (0–2).
- A failed parent returns a safe fallback or a bounded 502/503, never a blank reply or provider detail.
- Streaming uses `streamParentReply()` and preserves the existing SSE frames.

Optional recipe context for deterministic specialists:

```json
{
  "message": "Double this recipe",
  "recipe": {
    "name": "Test bake",
    "servings": 4,
    "steps": ["Mix", "Bake"],
    "step": 0,
    "ingredients": ["500 g beef mince", "2 eggs", "1 cup rice"]
  }
}
```

With ingredients supplied, scaling and shopping-list tasks answer deterministically and do not consume AI credit.
