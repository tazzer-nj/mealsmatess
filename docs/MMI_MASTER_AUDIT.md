# MealMate MMI master audit

**Audit date:** 2026-12-03  
**Branch:** `feat/production-readiness`  
**Scope:** MealMate consumer app, Mia, MMI data/models, Lovable AI integration, Firebase/Firestore, RevenueCat/Whop, Vercel, mobile browser and Instagram in-app browser.  
**Production URL:** https://mealsmates.site

> This audit separates what is verified in the repository from what is blocked by infrastructure or approvals. No model, dataset or capability is marked production-approved unless there is evidence.

---

## 1. Executive summary

The application has a working Mia AI path through the Lovable AI Gateway, a working Firebase/Firestore data layer, existing RevenueCat/Whop entitlement code and a real experimental MMI corpus/model pipeline. The most serious production issue is not missing UI: it is **Firestore read-quota exhaustion**, which degrades authentication-adjacent reads, Mia preflight and any page that depends on Firestore.

This branch adds a deterministic MMI router and retrieval/safety layer that answers only high-confidence recipe and food-safety questions, and falls through to the existing Mia provider for everything else. It does **not** replace Lovable AI or the existing recipe-generation functions.

The owned MMI model is still **not promoted**. The evaluation corpus has **0 human-verified cases**, the experimental adapter is CPU-only and the production gate remains closed.

---

## 2. What was inspected

| Area | Evidence |
|---|---|
| App routes and shell | `src/routes/`, `src/components/`, `src/router.tsx` |
| Authentication and onboarding | `src/lib/firebase*`, `src/server/authenticated-api.ts`, onboarding routes/components |
| Premium and subscriptions | `src/lib/premium*`, RevenueCat/Whop integration code, `src/routes/api/billing.status.ts` |
| Mia chat | `src/routes/api/mia.ts`, `src/components/mia-*`, `src/lib/mia/*` |
| Recipe generation and images | `src/lib/ai.functions.ts`, `src/lib/recipe-images.server.ts` |
| Camera and pantry | `src/components/camera*`, pantry routes/components |
| MMI code | `src/lib/mmi/*`, `scripts/mmi/*`, `data/mmi/*` |
| Model registry | `src/lib/mmi/registry.ts`, `data/mmi/manifest.json` |
| Tests | `src/test/*`, full Vitest suite |
| Build | `npm run build` |
| Deployment | `vercel.json`, environment names only; no secret values read |

---

## 3. Critical findings

### P0 — Production Firestore quota is exhausted

**Symptom:** live app requests that touch Firestore fail or stall; Mia can sit in a loading state; health can report degraded.  
**Root cause:** the project has exhausted its Firestore read quota. The adapter also historically performed collection scans; query pushdown has been added in this branch, but the deployed production build does not include all fixes.  
**Evidence:** production health/API behaviour, `src/server/firebase-admin.ts`, `src/routes/api/public/health.ts`.  
**Fix in branch:** bounded Firestore queries, 60-second health cache, degraded health response, bounded Mia preflight, graceful context failure.  
**Remaining:** restore or raise the quota, deploy the query fixes, and verify the health endpoint against production. This is an infrastructure/billing action, not a code-only fix.

### P0 — Deterministic retrieval previously over-matched and could answer unsafe recipe questions

**Symptom:** a query containing stopwords such as “what”, “can” or “the” could match a recipe; allergy context was not used; an egg-allergic user could receive an egg-containing recipe as a recommendation.  
**Root cause:** the old retrieval bridge used raw token overlap with a minimum token length of 3, no stopword list, no confidence threshold, no allergen filtering and no provenance/safety metadata.  
**Fix in branch:** `src/lib/mmi/retrieval.server.ts` now uses stopwords, stemming, synonyms, typo tolerance, phrase scoring, confidence thresholds, dietary filters, pantry bonuses, provenance and `evaluateRecipeAllergens`. Unsafe recommendations are blocked.
**Tests:** `src/test/mmi-retrieval.test.ts`, `src/test/mmi-router.test.ts`, `src/test/ai-api-routes.test.ts`.

### P0 — Unsupported questions could be intercepted with a generic recipe list

**Symptom:** nutrition, freezing, reheating, wine pairing and substitution questions could be answered with a recipe list instead of the AI provider or an honest fallback.  
**Root cause:** no central task router; the retrieval bridge ran for every message and returned the nearest recipe.  
**Fix in branch:** `src/lib/mmi/router.server.ts` classifies 20 MMI task families plus a food-safety route. Only supported deterministic/retrieval tasks intercept. Nutrition, substitution, meal planning, recipe generation, image, product, scaling and general conversation fall through to Mia’s existing AI provider. Food safety uses the sourced USDA FSIS reference table.
**Tests:** router fallback tests and API fall-through tests.

### P1 — Deterministic answers consumed AI credits and decremented local free quota

**Symptom:** retrieval answers were cheap but still called `requireAiCredit`; the client also decremented its local free quota because it did not know the response was deterministic.  
**Root cause:** the MMI shortcut ran after credit consumption, and the streaming parser discarded `mmi` metadata.  
**Fix in branch:** the router runs before `requireAiCredit`; deterministic responses include `mmi.engine/task`; `src/lib/ai-api.ts` preserves `mmi` in streamed responses; `src/components/mia-provider.tsx` skips local quota decrement for deterministic answers.
**Tests:** `src/test/ai-api-routes.test.ts` asserts no credit and no provider call for a high-confidence retrieval request.

### P1 — No human-verified evaluation data

**Symptom:** the promotion dashboard reports 0 approved models and 0 production routes.  
**Root cause:** `data/mmi/eval-candidates.jsonl` now has 1,100 machine-generated cases (100 adversarial; the original audit counted 1,000) with `verifiedBy: ""` and `reviewStatus: "pending-human-review"`. No human review has been completed.  
**Fix in branch:** none claimed. The review script exists (`scripts/mmi/review_eval_cases.mjs`), but running it requires a named human reviewer.  
**Remaining:** human review, adjudication and a signed evaluation report.

### P1 — No approved commercial training corpus

**Symptom:** the historical adapter is trained on Wikibooks Cookbook text under CC BY-SA 4.0.  
**Root cause:** no legal review or licence-compatible commercial corpus has been approved.  
**Fix in branch:** none claimed; governance documents now state the restriction explicitly.  
**Remaining:** legal review, licence decision and an approved corpus.

### P1 — No GPU for production-grade training

**Symptom:** the 7B experiment is CPU-only and far above the latency gate.  
**Evidence:** p95 52.7 s for the 7B Q4_K_M CPU run; the 0.5B CPU experiment is faster but still experimental.  
**Fix in branch:** none; this is a budget/hardware blocker.  
**Remaining:** GPU budget approval or a hosted inference decision.

### P2 — Mobile/Instagram in-app browser compatibility was not re-proven in this session

**Symptom:** previous work identified Instagram in-app browser crashes and external-browser redirect problems.  
**Status:** the repository contains mobile viewport handling and the Capacitor Android shell, but this audit did not have a real Android device/emulator or Instagram in-app browser. Chromium-only tests cannot prove those fixes.  
**Remaining:** device-lab verification, external browser intent checks and redirect-loop tests.

---

## 4. MMI inventory

| Asset | Current state |
|---|---|
| Raw Wikibooks corpus | 100 records |
| Validated Wikibooks corpus | 76 records, machine-checked |
| Pilot accepted structured recipes | 35 records (`data/mmi/validated/pilot-100-accepted.jsonl`) |
| Evaluation candidates | 1,100, **0 human-verified** |
| Experimental adapter | Qwen2.5-0.5B food LoRA, 40 CPU steps, 4.2 MB |
| Held-out loss | base 2.1737 → LoRA 1.9196 (11.7% relative reduction) |
| 0.5B 48-token CPU benchmark | 12/12 pass, p95 7.7 s (latency experiment only) |
| Model registry | 13 candidate/experimental entries, **0 approved** |
| Production routes | **0** |
| Shadow mode | opt-in, disabled by default |
| Deterministic retrieval | enabled by default, 35 accepted recipes, safety-filtered |

The 35 accepted pilot recipes are generated from deterministic templates. They are **not** traditional family recipes and are **not** human-verified. Every response that uses them includes a provenance warning.

---

## 5. Architecture and data flow

```mermaid
flowchart TD
  A[Web / Android / Instagram browser] --> B[Authenticated Mia API]
  B --> C[MMI central router]
  C -->|high-confidence recipe / allergen / food safety| D[Deterministic answer]
  D --> E[Safety filter + provenance]
  E --> B
  C -->|unsupported / low confidence| F[Existing Mia AI path]
  F --> G[Lovable AI Gateway / Vercel AI Gateway / Gemini]
  G --> B
```

Detailed design: `docs/MMI_ARCHITECTURE.md`.

---

## 6. Files changed in this MMI delivery

| File | Change |
|---|---|
| `src/lib/mmi/retrieval.server.ts` | Rewritten scoring, stopwords, synonyms, typo tolerance, filters, confidence, allergen safety, provenance |
| `src/lib/mmi/router.server.ts` | New central MMI router; only supported tasks intercept |
| `src/lib/mmi/food-safety.ts` | New sourced USDA FSIS deterministic safety answers |
| `src/routes/api/mia.ts` | Router before AI credit; deterministic responses; fallback preserved |
| `src/lib/ai-api.ts` | Preserve `mmi` metadata in streamed responses |
| `src/components/mia-provider.tsx` | Do not decrement local free quota for deterministic answers |
| `src/test/mmi-retrieval.test.ts` | Expanded retrieval, safety and unsupported-intent tests |
| `src/test/mmi-router.test.ts` | New router and food-safety tests |
| `src/test/ai-api-routes.test.ts` | Deterministic no-credit and fall-through tests |
| `docs/MMI_*.md` | Required audit, architecture, governance, training, evaluation, API, integration, readiness, rollback and final report |

No RevenueCat, Whop, Firebase or existing AI provider code was removed. No Convex or new backend service was introduced. No secret was added to source.

---

## 7. Risks and mitigation

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Generated recipe content is wrong | Medium | High | Provenance warning; no owned-model promotion; human review gate |
| Allergen metadata is incomplete | Medium | Critical | Conservative `evaluateRecipeAllergens`; refuse unsafe recommendations; metadata disclaimer |
| Firestore quota remains exhausted | High | High | Bounded reads; degraded health; quota restoration and deploy required |
| Deterministic router over-matches | Low | Medium | Stopwords, confidence threshold, tests, `MMI_RETRIEVAL_ENABLED=false` kill switch |
| Deterministic router under-matches | Medium | Low | Falls through to existing AI provider |
| Instagram browser still crashes | Unknown | High | Not proven in this environment; device-lab test required |
| Model licence violation | Medium | High | CC BY-SA legal review; no commercial deployment |
| Free-tier abuse through deterministic route | Medium | Medium | Existing auth and rate limit still apply; deterministic route is bounded to 35 recipes |

---

## 8. Verification commands

```bash
npx tsc --noEmit
npx eslint src/lib/mmi src/routes/api/mia.ts src/lib/ai-api.ts src/components/mia-provider.tsx
npx prettier --check src/lib/mmi src/routes/api/mia.ts src/lib/ai-api.ts src/components/mia-provider.tsx
npx vitest run src/test/mmi-retrieval.test.ts src/test/mmi-router.test.ts src/test/ai-api-routes.test.ts
npm test
npm run build
```

The final results are recorded in `docs/MMI_FINAL_REPORT.md`.

---

## 9. Decisions

1. **Do not promote the owned model.** Evidence is insufficient and the corpus is not commercially cleared.
2. **Keep Lovable AI as the production fallback.** It is already integrated and must not be replaced by fake deterministic responses.
3. **Allow deterministic retrieval only for tasks with accepted data and a safety check.** Everything else falls through.
4. **Do not claim Instagram/Android fixes without device evidence.** This environment has no real device or Instagram browser.
5. **Do not deploy.** Deployment requires explicit authorisation, a Vercel token, and a working Firestore quota.
