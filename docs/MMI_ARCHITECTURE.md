# MMI architecture

**Status:** deterministic router and retrieval are implemented in this branch. Owned model remains experimental and unpromoted.

## 1. Design goals

1. Answer only when the system has enough evidence.
2. Never replace existing Mia AI with a fake deterministic answer.
3. Keep allergen and food-safety decisions conservative.
4. Preserve provenance for every recipe claim.
5. Make every route disableable without a database migration.

## 2. Request flow

```mermaid
flowchart TD
  A[POST /api/mia] --> B[Authenticate + validate]
  B --> C[Rate limit]
  C --> D[Load profile + pantry with timeout]
  D --> E{MMI_RETRIEVAL_ENABLED}
  E -->|false| J[Existing Mia AI]
  E -->|true| F[routeMmiRequest]
  F --> G{Supported task and confidence?}
  G -->|yes| H[Deterministic answer]
  H --> I[Safety filter + provenance]
  I --> K[Return reply + mmi metadata]
  G -->|no| J
  J --> L[requireAiCredit]
  L --> M[Lovable / Vercel / Gemini]
  M --> K
```

Deterministic answers do not call `requireAiCredit`. The rate limit still runs first. If the router cannot answer, the request follows the existing AI path exactly.

## 3. Components

| Component | File | Responsibility |
|---|---|---|
| Central router | `src/lib/mmi/router.server.ts` | Classify task; intercept only supported tasks |
| Retrieval | `src/lib/mmi/retrieval.server.ts` | Score accepted recipes; safety filter; format answers |
| Food safety | `src/lib/mmi/food-safety.ts` | Deterministic USDA FSIS temperature/storage answers |
| Mia API | `src/routes/api/mia.ts` | Auth, context, rate limit, router, AI fallback, SSE |
| Client API | `src/lib/ai-api.ts` | Preserve `mmi` metadata in streamed and JSON responses |
| Mia provider | `src/components/mia-provider.tsx` | Quota display; skip local decrement for deterministic answers |
| Registry | `src/lib/mmi/registry.ts` | Model/task registry; production approval stays closed |
| Manifest | `data/mmi/manifest.json` | Evidence counts for admin dashboard |
| Shadow hook | `src/lib/mmi/shadow.server.ts` | Optional, disabled comparison hook |

## 4. Task routing table

| Task | Behaviour | Data required |
|---|---|---|
| `recipe.search` | Retrieval | Accepted recipe set |
| `cooking.instructions` | Retrieval | Accepted recipe set |
| `cuisine.identify` | Retrieval | Accepted recipe set |
| `cooking.time` | Retrieval | Accepted recipe set |
| `allergen.check` | Retrieval + stored allergen metadata | Accepted recipe set + preferences |
| `dietary.compatibility` | Retrieval + stored tags | Accepted recipe set + preferences |
| `pantry.prioritise` | Retrieval + pantry bonus | Accepted recipe set + pantry |
| `expiry.recommend` | Retrieval if a recipe matches | Accepted recipe set + pantry |
| `food.safety` | Deterministic USDA FSIS rules | `data/mmi/reference/food-safety.json` |
| `recipe.generate` | Fallback to existing AI | None |
| `nutrition.estimate` | Fallback to existing AI | Sourced nutrition record (none promoted) |
| `ingredient.substitute` | Fallback to existing AI | Curated substitution graph (none promoted) |
| `meal.plan` | Fallback to existing AI | Approved planner (none promoted) |
| `shopping.list` | Fallback to existing AI | None |
| `recipe.scale` | Fallback to existing AI | None |
| `ingredient.identify` | Fallback to existing AI | None |
| `cooking.troubleshoot` | Fallback to existing AI | None |
| `food.product.identify` | Fallback to existing AI | None |
| `food.image.understand` | Fallback to existing AI | None |
| `recipe.image.relevance` | Fallback to existing AI | None |
| `mia.conversation` | Fallback to existing AI | None |

## 5. Retrieval scoring

The retrieval engine uses:

- normalisation, stopword removal, plural stemming and phrase synonyms;
- weighted name, ingredient, cuisine and dietary-tag matches;
- typo tolerance via bounded Levenshtein distance;
- pantry bonuses and user-preference bonuses;
- dietary filters (`vegetarian`, `vegan`, `gluten-free`, `dairy-free`, `high-protein`, `low-carb`);
- maximum total time filters such as “20-minute dinner”;
- a confidence threshold and a deterministic tie-break.

A low score returns `null`; it does not return the nearest recipe.

## 6. Safety model

```mermaid
flowchart TD
  A[Candidate recipe] --> B{evaluateRecipeAllergens}
  B -->|safe| C[Allow recommendation]
  B -->|unsafe| D[Exclude from recommendation]
  D --> E{Any safe alternative?}
  E -->|yes| F[Return safe alternative]
  E -->|no| G[Refuse and explain]
  C --> H[Attach provenance + warnings]
```

- Allergy and intolerance matching is delegated to the existing `evaluateRecipeAllergens` helper.
- Recipe allergen metadata is treated as incomplete; the answer says it is not a guarantee.
- Generated recipes are marked “not human-verified”.
- No unsafe recipe is returned as a recommendation. The response status is `blocked`.

## 7. Food safety

`answerFoodSafety` uses the existing USDA FSIS reference table:

- poultry 74 °C;
- ground meat 71 °C;
- whole cuts 63 °C;
- fish 63 °C;
- egg dishes 71 °C;
- leftovers 74 °C;
- fridge at or below 4 °C;
- freezer at or below −18 °C;
- room temperature limit 2 hours, or 1 hour above 32 °C.

If no rule matches, the router falls back to Mia. It does not invent a temperature.

## 8. API contract

Deterministic response:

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

Fallback responses are the existing Mia response shape plus optional `mmi` metadata is absent. This keeps existing clients compatible.

## 9. Kill switches

| Variable | Effect |
|---|---|
| `MMI_RETRIEVAL_ENABLED=false` | Disables the entire deterministic router; all Mia requests use the existing AI path |
| `MMI_SHADOW_ENABLED=true` | Enables optional shadow comparison; still disabled by default |
| `MMI_SHADOW_ENDPOINT` | Shadow receiver URL; no content is logged locally |

## 10. Non-goals

- No new database.
- No Convex.
- No replacement of Lovable AI.
- No production promotion of the experimental adapter.
- No fake nutrition, substitution or meal-plan data.
