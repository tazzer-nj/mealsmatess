# MMI final execution report

**Date:** 2026-12-03  
**Branch:** `feat/production-readiness`  
**Production URL:** https://mealsmates.site  
**Commit:** feature branch commit on `feat/production-readiness` (see `git log -1`)

---

## 1. Problems discovered

### Critical

1. Production Firestore read quota is exhausted. Pages and Mia preflight that depend on Firestore can stall or fail.
2. The previous MMI retrieval bridge used raw token overlap with no stopwords, confidence threshold or allergen filter. A query containing “what”, “can” or “the” could match a recipe.
3. An egg-allergic user could receive an egg-containing recipe as a recommendation because saved allergies were not applied to retrieval.
4. Unsupported questions (nutrition, freezing, reheating, wine, substitution) could be intercepted with a generic recipe list instead of falling through to Mia.
5. Deterministic retrieval answers still consumed an AI credit, and the client decremented local free quota for them.

### High

6. The evaluation corpus has 1,000 machine-generated cases and **0 human-verified cases**; no owned model is approved.
7. The historical adapter is trained on CC BY-SA 4.0 text; commercial use needs legal review.
8. No GPU is available; the 7B CPU benchmark p95 is 52.7 s, far above the product budget.
9. Instagram in-app browser and Android camera behaviour were not re-proven in this environment.
10. Production does not run the latest query/health fixes.

### Medium

11. Retrieval had no provenance display, no dietary/time filters and no typo tolerance.
12. The streaming client parser discarded `mmi` metadata, so the UI could not distinguish deterministic answers.
13. Generated recipe records are not human-verified and must not be presented as verified content.

---

## 2. Root causes

| Problem | Root cause |
|---|---|
| Firestore failures | Project read quota exhausted; historical collection scans; fixes not deployed |
| Over-matching | Token overlap without stopwords, thresholds, synonyms or typo handling |
| Unsafe recommendation | Retrieval did not call `evaluateRecipeAllergens` or filter unsafe recipes |
| Generic recipe answer for unrelated questions | No central task router; retrieval ran for every message |
| Credit consumption | MMI shortcut ran after `requireAiCredit`; client lacked response metadata |
| No model promotion | 0 human-verified cases, licence unresolved, no GPU, no hosted baseline |
| Mobile/Instagram gaps | No real device or Instagram in-app browser in this environment |

---

## 3. Files changed

| File | Change |
|---|---|
| `src/lib/mmi/retrieval.server.ts` | Rewritten retrieval scoring, stopwords, stemming, synonyms, typo tolerance, dietary/time filters, confidence, provenance, allergen safety |
| `src/lib/mmi/router.server.ts` | New central MMI router; only supported tasks intercept; unsupported tasks fall through |
| `src/lib/mmi/food-safety.ts` | New deterministic USDA FSIS temperature/storage answers |
| `src/routes/api/mia.ts` | Router before AI credit; deterministic response with `mmi` metadata; AI fallback preserved |
| `src/lib/ai-api.ts` | Preserve `mmi` metadata in SSE responses |
| `src/components/mia-provider.tsx` | Do not decrement local free quota for deterministic answers |
| `src/test/mmi-retrieval.test.ts` | Expanded retrieval, filter, unsupported-intent and allergy tests |
| `src/test/mmi-router.test.ts` | New router, food-safety and blocked-recommendation tests |
| `src/test/ai-api-routes.test.ts` | Deterministic no-credit and AI fall-through tests |
| `docs/mmi/architecture.md` | Added deterministic router status |
| `docs/MMI_*.md` | Required audit, architecture, governance, training, evaluation, API, Mia integration, readiness, rollback and final report |

No RevenueCat, Whop, Firebase, Lovable AI or existing recipe-generation code was removed. No Convex or new backend was added. No secret was committed.

---

## 4. Fixes implemented

### Deterministic router

- 20 MMI task families plus a food-safety route.
- Only recipe retrieval, allergen/dietary checks, pantry/expiry retrieval and food safety intercept.
- Nutrition, substitution, meal planning, generation, scaling, image/product, shopping list and general chat fall through to Mia’s existing AI.
- `MMI_RETRIEVAL_ENABLED=false` is an immediate kill switch.

### Retrieval quality

- Stopwords prevent “what/can/the” matches.
- Plural stemming and phrase synonyms support natural phrasing.
- Bounded Levenshtein typo tolerance supports “boboti” and “chiken”.
- Dietary filters: vegetarian, vegan, gluten-free, dairy-free, high-protein, low-carb.
- Maximum time filter supports “20-minute dinner”.
- Pantry and preference bonuses improve ordering.
- Confidence threshold returns no match instead of the nearest recipe.

### Safety

- `evaluateRecipeAllergens` is applied to every candidate.
- Unsafe recipes are excluded from recommendations.
- If no safe alternative exists, the response is `blocked` and explains why.
- Ingredient questions for a conflicting recipe include an explicit warning.
- Allergen answers use stored metadata and state that it is not a guarantee.
- Generated recipes are labelled “not human-verified”.
- Food-safety answers use the existing USDA FSIS table and cite the source.

### Credits and client behaviour

- Router runs before `requireAiCredit`.
- Deterministic answers return no `quota` and do not consume AI credit.
- SSE parser preserves `mmi`.
- Client skips local free-quota decrement for deterministic answers.
- Rate limiting still runs first.

### Reliability

- Existing bounded Mia preflight and graceful profile/pantry context failure are preserved.
- Router errors are caught and fall through to AI.
- No new network dependency was added.

---

## 5. Tests passed and failed

### Passed

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx eslint` on changed files | Pass |
| `npx prettier --write` on changed files | Pass |
| `npx vitest run src/test/mmi-retrieval.test.ts` | 12 passed |
| `npx vitest run src/test/mmi-router.test.ts` | 5 passed |
| `npx vitest run src/test/ai-api-routes.test.ts` | 15 passed |
| `npm test` | **90 files, 535 tests passed** |
| `npm run build` | Pass (Nitro/PWA, built in 4.35 s) |
| Local `/` | HTTP 200 |
| Local `/api/public/health` | HTTP 200, `ok` with admin unconfigured |
| Local unauthenticated `/api/mia` | HTTP 401 |
| Local `/api/billing/status` | HTTP 200, capability report |

### Failed / not run

| Check | Status |
|---|---|
| Hosted Lovable AI baseline | Not run (no live token/deployment) |
| Human evaluation of 1,000 cases | Not run (requires named human reviewer) |
| Real Instagram in-app browser | Not run (no Instagram browser) |
| Real Android camera/permissions | Not run (no device/emulator) |
| External Chrome intent redirects | Not run (no device) |
| RevenueCat/Whop live purchase | Not run |
| Production Firestore health | Blocked by quota |
| Production deployment | Not performed (not authorised) |

No test was reported as passed when it was not run.

---

## 6. Remaining issues

1. **Restore Firestore quota** and deploy the bounded-query fixes.
2. **Human-review** the 1,000 evaluation cases; approval stays at 0 until then.
3. **Legal review** the CC BY-SA 4.0 training corpus.
4. **GPU/hosted inference budget** before 7B/14B training or owned-model rollout.
5. **Device-lab verification** for Instagram in-app browser, Android camera and external Chrome intents.
6. **Hosted baseline** for the current Mia provider.
7. **Recipe content review**: the 35 retrieval recipes are generated, not human-tested.
8. **Nutrition/substitution/meal-plan deterministic data** is not implemented; those tasks correctly fall back to AI.
9. **No owned model is promoted**; `approvedModels=0`, `productionRoutes=0`.

---

## 7. Build and deployment status

- Branch: `feat/production-readiness`
- Production build: **passes locally**
- Tests: **535 passed / 90 files**
- TypeScript: **passes**
- ESLint: **passes** on changed files
- Deployment: **not performed**
- Reason: no explicit deployment authorisation, no Vercel token in this environment, and production Firestore quota is exhausted.

### Deployment gate

Do not deploy until:

- [ ] Firestore quota is restored;
- [ ] the target Vercel environment has the required variables (names only);
- [ ] `npm test`, `npx tsc --noEmit` and `npm run build` pass in the deployment environment;
- [ ] `/api/public/health` and `/api/billing/status` are verified;
- [ ] one deterministic recipe answer and one AI fallback answer are verified with a real account;
- [ ] mobile/Instagram/Android checks are completed or explicitly deferred;
- [ ] deployment is explicitly authorised.

---

## 8. Rollback

Immediate:

```bash
MMI_RETRIEVAL_ENABLED=false
```

Then redeploy the previous Vercel deployment if needed. No database migration, RevenueCat, Whop or Firebase Auth change is involved. Full procedure: `docs/MMI_ROLLBACK_PLAN.md`.

---

## 9. Final status

The deterministic MMI router/retrieval work is implemented, test-covered and build-clean. It improves cost and safety for accepted recipe and food-safety questions while preserving the existing Lovable AI fallback. The owned MMI model, human-verified evaluation and production deployment remain blocked by the issues above. No unverified claim of production readiness is made.
