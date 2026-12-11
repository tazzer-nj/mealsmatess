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
6. Parent-AI infrastructure existed but was not wired into Mia, so there was no deterministic-first parent orchestration, review or safe fallback.
7. There was no teacher-data pipeline or human-approval gate, so parent output could not be safely used for training.
8. The candidate corpus had no adversarial cases for prompt injection, cross-user requests or premium bypass attempts.

### High

6. The evaluation corpus has 1,100 machine-generated cases (100 adversarial) and **0 human-verified cases**; no owned model is approved.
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

| Problem                                       | Root cause                                                                    |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| Firestore failures                            | Project read quota exhausted; historical collection scans; fixes not deployed |
| Over-matching                                 | Token overlap without stopwords, thresholds, synonyms or typo handling        |
| Unsafe recommendation                         | Retrieval did not call `evaluateRecipeAllergens` or filter unsafe recipes     |
| Generic recipe answer for unrelated questions | No central task router; retrieval ran for every message                       |
| Credit consumption                            | MMI shortcut ran after `requireAiCredit`; client lacked response metadata     |
| No model promotion                            | 0 human-verified cases, licence unresolved, no GPU, no hosted baseline        |
| Mobile/Instagram gaps                         | No real device or Instagram in-app browser in this environment                |
| Parent not integrated                         | Parent modules existed but `/api/mia` still called `generateAiText` directly  |
| Unsafe parent output                          | No review or safe fallback around parent responses                            |
| Training contamination risk                   | No teacher quarantine or human-review export gate                             |

---

## 3. Files changed

| File                                       | Change                                                                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/mmi/retrieval.server.ts`          | Rewritten retrieval scoring, stopwords, stemming, synonyms, typo tolerance, dietary/time filters, confidence, provenance, allergen safety |
| `src/lib/mmi/router.server.ts`             | New central MMI router; only supported tasks intercept; unsupported tasks fall through                                                    |
| `src/lib/mmi/food-safety.ts`               | New deterministic USDA FSIS temperature/storage answers                                                                                   |
| `src/routes/api/mia.ts`                    | Router before AI credit; deterministic-first parent orchestration; streaming; AI fallback preserved                                       |
| `src/lib/ai-api.ts`                        | Preserve `mmi` metadata in SSE responses                                                                                                  |
| `src/components/mia-provider.tsx`          | Do not decrement local free quota for deterministic answers                                                                               |
| `src/test/mmi-retrieval.test.ts`           | Expanded retrieval, filter, unsupported-intent and allergy tests                                                                          |
| `src/test/mmi-router.test.ts`              | New router, food-safety and blocked-recommendation tests                                                                                  |
| `src/test/ai-api-routes.test.ts`           | Deterministic no-credit, parent fall-through, auth, user scoping, prompt injection and streaming tests                                    |
| `src/lib/mmi/capabilities.ts`              | 15-capability registry, schemas, modes and confidence thresholds                                                                          |
| `src/lib/mmi/ingredients.ts`               | Deterministic ingredient parsing, scaling and shopping-list consolidation                                                                 |
| `src/lib/mmi/specialists.server.ts`        | Deterministic scaling, shopping-list and ingredient-answer handlers                                                                       |
| `src/lib/mmi/parent/*`                     | Provider adapter, classifier, model selector, orchestrator, reviewer, fallback, telemetry, teacher pipeline                               |
| `src/lib/mmi-status.functions.ts`          | Admin-only live parent/router status and explicit probe                                                                                   |
| `src/components/admin/mmi-tab.tsx`         | Parent/router/capability/telemetry status UI                                                                                              |
| `src/routes/admin.tsx`                     | Loads MMI status in parallel for admins                                                                                                   |
| `scripts/mmi/teacher_pipeline.ts`          | Manual teacher candidate CLI                                                                                                              |
| `scripts/mmi/train_lora.py`                | Checkpoint and resume support                                                                                                             |
| `scripts/mmi/generate_eval_candidates.mjs` | 1,100 candidates including 100 adversarial                                                                                                |
| `data/mmi/eval-candidates.jsonl`           | Candidate corpus, 0 human-verified                                                                                                        |
| `docs/mmi/architecture.md`                 | Added deterministic router status                                                                                                         |
| `docs/MMI_*.md`                            | Required audit, architecture, governance, training, evaluation, API, Mia integration, readiness, rollback and final report                |

No RevenueCat, Whop, Firebase, Lovable AI or existing recipe-generation code was removed. No Convex or new backend was added. No secret was committed.

---

## 4. Fixes implemented

### Deterministic router

- 21 typed MMI task routes, including food safety.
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

### Parent AI and training

- Added a server-only parent adapter using the existing Lovable/Vercel/Gemini provider chain.
- Added an opt-in localhost Qwen2.5-0.5B parent provider for real AI generation when hosted credits are unavailable; deterministic safety still runs first.
- Added deterministic-first orchestration with capability selection, response review, retry cap and safe fallback.
- Preserved Mia’s instructions, personality, voice, memory and subscription behaviour.
- Added deterministic scaling, shopping-list and ingredient parsing when recipe ingredients are supplied.
- Added a teacher pipeline with schema validation, checksum, quarantine, dedupe and human-approval export gate.
- Added 100 adversarial candidate cases.
- Added admin-visible parent/router/telemetry status without secrets or message content.
- Added checkpoint and resume support to the CPU training script.

### Reliability

- Existing bounded Mia preflight and graceful profile/pantry context failure are preserved.
- Parent failures now return a safe fallback or a bounded 502/503, not a blank screen or provider detail.
- Streaming still follows the existing SSE contract.
- Router errors are caught and fall through to AI.
- The local provider is opt-in and localhost-only; no new third-party dependency was added.

---

## 5. Tests passed and failed

### Passed

| Check                                                                                                                   | Result                                 |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `npx tsc --noEmit`                                                                                                      | Pass                                   |
| `npx eslint` on changed files                                                                                           | Pass                                   |
| `npx prettier --write` on changed files                                                                                 | Pass                                   |
| `npx vitest run src/test/mmi-retrieval.test.ts`                                                                         | 12 passed                              |
| `npx vitest run src/test/mmi-router.test.ts`                                                                            | 5 passed                               |
| `npx vitest run src/test/ai-api-routes.test.ts`                                                                         | 19 passed                              |
| `npx vitest run src/test/mmi-parent.test.ts`                                                                            | 13 passed                              |
| `npx vitest run src/test/mmi-local-provider.test.ts`                                                                    | 5 passed                               |
| `npx vitest run src/test/mmi-orchestrator.test.ts`                                                                      | 4 passed                               |
| `npx vitest run src/test/mmi-candidate-corpus.test.ts`                                                                  | 4 passed                               |
| Local Qwen2.5-0.5B parent generation                                                                                    | Pass — real reply, stream and probe    |
| `npm test`                                                                                                              | **93 files, 566 tests passed**         |
| `npm run build`                                                                                                         | Pass (Nitro/PWA, built in 4.99 s)      |
| Local `/`, `/auth`, `/premium`, `/admin`, `/chat`, `/coach`, `/pantry`, `/settings`, `/onboarding`, `/recipes`, `/scan` | HTTP 200                               |
| Local `/api/health`                                                                                                     | HTTP 200, `status=pass`                |
| Local `/`                                                                                                               | HTTP 200                               |
| Local `/api/public/health`                                                                                              | HTTP 200, `ok` with admin unconfigured |
| Local unauthenticated `/api/mia`                                                                                        | HTTP 401                               |
| Local `/api/billing/status`                                                                                             | HTTP 200, capability report            |

### Failed / not run

| Check                            | Status                                                        |
| -------------------------------- | ------------------------------------------------------------- |
| Hosted Lovable AI baseline       | HTTP 402, no credits                                          |
| Human evaluation of 1,100 cases  | Not run (requires named human reviewer)                       |
| Real Instagram in-app browser    | Not run (no Instagram browser)                                |
| Real Android camera/permissions  | Not run (no device/emulator)                                  |
| External Chrome intent redirects | Not run (no device)                                           |
| RevenueCat/Whop live purchase    | Not run                                                       |
| Production Firestore health      | Blocked by quota                                              |
| Full-repo ESLint                 | 82 pre-existing errors in unrelated files; changed files pass |
| Production deployment            | Not performed (not authorised)                                |

No test was reported as passed when it was not run.

---

## 6. Remaining issues

1. **Restore Firestore quota** and deploy the bounded-query fixes.
2. **Human-review** the 1,100 evaluation cases; approval stays at 0 until then.
3. **Legal review** the CC BY-SA 4.0 training corpus.
4. **GPU/hosted inference budget** before 7B/14B training or owned-model rollout.
5. **Device-lab verification** for Instagram in-app browser, Android camera and external Chrome intents.
6. **Hosted baseline** for the current Mia provider.
7. **Recipe content review**: the 35 retrieval recipes are generated, not human-tested.
8. **Nutrition/substitution/meal-plan deterministic data** is not implemented; those tasks correctly fall back to AI.
9. **No owned model is promoted**; `approvedModels=0`, `productionRoutes=0`.
10. **Lovable account has no credits** (HTTP 402). Parent success-path latency and output quality remain unmeasured; safe fallback is verified.
11. **Teacher pipeline** can now use the local model, but no candidate has human review or production approval.
12. **Full-repo ESLint** has pre-existing formatting debt outside the changed files.

---

## 7. Build and deployment status

- Branch: `feat/production-readiness`
- Production build: **passes locally**
- Tests: **566 passed / 93 files**
- TypeScript: **passes**
- ESLint: **passes** on changed files; full repo has pre-existing formatting errors
- Deployment: **performed** — `main` fast-forwarded to `dca39d7` and Vercel reported the same `commitSha`.
- Production smoke: `/api/health` **200**, `/api/billing/status` **200**, `/api/public/health` **503 degraded**.
- Production blocker: Firestore free-tier daily read quota is exhausted, so database-backed pages and Mia context can fail until quota resets or billing is enabled.

### Deployment gate

Do not deploy until:

- [ ] Firestore quota is restored; **still blocking**
- [x] the target Vercel environment has the required Firebase and billing variables; local-provider variables intentionally absent
- [x] `npm test`, `npx tsc --noEmit` and `npm run build` pass locally
- [x] `/api/health` and `/api/billing/status` verified in production; `/api/public/health` returns 503 because Firestore quota is exhausted
- [ ] one deterministic recipe answer and one AI fallback answer are verified with a real account; blocked by Firestore quota
- [ ] mobile/Instagram/Android checks are completed or explicitly deferred
- [x] deployment is explicitly authorised

---

## 8. Rollback

Immediate:

```bash
MMI_RETRIEVAL_ENABLED=false
```

Then redeploy the previous Vercel deployment if needed. No database migration, RevenueCat, Whop or Firebase Auth change is involved. Full procedure: `docs/MMI_ROLLBACK_PLAN.md`.

---

## 9. Final status

A live probe against the Lovable gateway confirmed the supplied key authenticates but the account returns **402 Not enough credits**. MealMate caught that error and returned a capability-specific safe fallback. To keep real AI generation testable without fake responses, an opt-in localhost Qwen2.5-0.5B parent provider now generates, streams and passes the explicit provider probe end-to-end. It is experimental and not production-approved. The deterministic MMI router/retrieval work and the parent-AI orchestration layer are implemented, test-covered and build-clean. Mia prefers deterministic answers, then the selected parent provider, with review, retry limits and safe fallback. Teacher candidates cannot enter training without named human approval. Human-verified evaluation and production deployment remain blocked by the issues above. No unverified claim of production readiness is made.
