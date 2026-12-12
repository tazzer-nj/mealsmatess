# MealMate Intelligence (MMI)

**Status:** Phase 3 in progress. This document is the audit, architecture and delivery plan for replacing MealMate's direct dependence on third-party LLM calls with owned data, evaluation and model infrastructure.

> **Honest status:** a real 0.5B LoRA adapter has been trained on CPU and measured against held-out data, but **no MMI model is promoted**. The evaluation corpus still has 0 human-verified cases. The current Gemini/Lovable/Vercel Gateway path remains the production fallback until a candidate passes the gates in this document. The self-hosted GPU inference path is **prepared, not verified**: no Docker image build, real GPU benchmark, Vercel deployment, Android test or Instagram in-app browser test has been completed here.

## Self-hosted inference status (2026-12-12)

The app now has one server-only endpoint contract in
`src/lib/mmi/local-endpoint.server.ts`:

- non-loopback endpoints must use HTTPS;
- a self-hosted endpoint must name an explicit model id;
- the configured model must appear exactly in `GET {base}/models` before a
  completion is attempted;
- model checks are cached for ten minutes on success and briefly on failure;
- `MMI_LOCAL_UNMETERED` cannot bypass quota on Vercel, in production, or when
  Firebase Admin is configured.

| Tier                         | Runtime                                            | Status                                              |
| ---------------------------- | -------------------------------------------------- | --------------------------------------------------- |
| CPU 0.5B smoke test          | local Python server                                | Tested locally; not a production answer route       |
| CPU 1.5B                     | `deploy/mmi/docker-compose.cpu.yml`                | Prepared; not a production answer route             |
| GPU 7B vLLM                  | `deploy/mmi/docker-compose.production.yml` + Caddy | Production candidate; not approved or deployed here |
| Hosted Gemini/Lovable/Vercel | existing provider chain                            | Production fallback                                 |

See [local-inference.md](./local-inference.md) for the environment contract,
firewall rules, verification commands and rollback. No registry route is marked
`productionReady`.

## Deterministic router and retrieval (2026-12-03)

The TypeScript MMI path now has a central router at `src/lib/mmi/router.server.ts`. It answers only high-confidence accepted-recipe and food-safety questions, applies `evaluateRecipeAllergens`, and falls through to Mia's existing AI provider for unsupported or low-confidence requests. Deterministic answers run before AI credit consumption. See `docs/MMI_ARCHITECTURE.md`, `docs/MMI_API_DOCUMENTATION.md` and `docs/MMI_FINAL_REPORT.md`.

## Parent AI orchestration (2026-12-03)

`src/lib/mmi/parent/` adds the Lovable parent adapter, task classifier, capability selector, orchestrator, response reviewer, fallback manager, telemetry and teacher pipeline. Mia now tries deterministic MMI first, then the parent provider, with review and bounded fallback. The parent path uses the existing hosted provider chain as its fallback and the prepared self-hosted endpoint when configured; no new backend was introduced. Details: `docs/MMI_PARENT_AI_ARCHITECTURE.md`, `docs/MMI_TEACHER_PIPELINE.md`, `docs/MMI_SECURITY_AUDIT.md` and `docs/MMI_PERFORMANCE_REPORT.md`.

---

## Phase 3 progress (2026-12-10, zero-budget CPU experiment)

### Data pipeline

The first owned corpus is a small, attributable Wikibooks Cookbook extract:

| Stage        | File                                          | Records                                  |
| ------------ | --------------------------------------------- | ---------------------------------------- |
| Raw          | `data/mmi/raw/wikibooks-cookbook.jsonl`       | 100                                      |
| Validated    | `data/mmi/validated/wikibooks-recipes.jsonl`  | 76                                       |
| Rejected     | recorded in `data/mmi/training/manifest.json` | 24                                       |
| SFT examples | `data/mmi/training/sft.jsonl`                 | 152 (122 train / 24 test / 6 validation) |

Validation checks for an ingredient section, a procedure section, minimum length and
incompatible source notices. Every record keeps its source URL, revision id, retrieval
date and SHA-256 checksum. The text is **CC BY-SA 4.0**, so the adapter is an
experiment: commercial deployment requires legal review and an attribution strategy.

### Real CPU LoRA training

`scripts/mmi/train_lora.py` trained a LoRA adapter on Qwen2.5-0.5B-Instruct:

- 122 training examples, 40 optimizer steps, 384-token maximum length;
- LoRA r=8 on q/k/v/o projections, 1,081,344 trainable parameters (0.22%);
- 432 seconds on 4 CPU threads, no GPU, final training loss **0.9845**;
- adapter: `data/mmi/models/qwen2.5-0.5b-food-lora/` (about 4 MB);
- log: `training-run.json` next to the adapter.

Held-out test loss (`scripts/mmi/eval_lora_loss.py`, 24 test examples):

| Model                      |  Mean loss | Perplexity |
| -------------------------- | ---------: | ---------: |
| Base Qwen2.5-0.5B-Instruct |     2.1737 |       8.79 |
| Base + food LoRA           | **1.9196** |   **6.82** |

This is a real **11.7% relative loss reduction** on the held-out SFT split. It does not
prove better factual accuracy or safety.

### Quality and latency benchmark

The same 12-case candidate smoke set was run with `scripts/mmi/run_transformers_benchmark.py`:

| Run                                        |  Pass | Mean latency | p95 latency |
| ------------------------------------------ | ----: | -----------: | ----------: |
| Qwen2.5-7B Q4_K_M, 140 tokens (historical) | 12/12 |       40.1 s |      52.7 s |
| Qwen2.5-0.5B base, 140 tokens              | 12/12 |       15.8 s |      24.3 s |
| 0.5B + LoRA, 140 tokens                    | 12/12 |       17.5 s |      23.4 s |
| 0.5B base, 48 tokens                       | 12/12 |    **7.0 s** |   **7.7 s** |
| 0.5B + LoRA, 48 tokens                     | 11/12 |        7.2 s |       8.3 s |

The 48-token cap is a latency experiment, not a production setting. The adapter run
failed one substitution case because the answer was truncated before it named a
substitute. At 140 tokens the adapter and base both pass all 12 candidate cases.

### What this proves and what it does not

Proven:

- the zero-budget pipeline can fetch, validate, split, train, save and evaluate a real
  adapter on CPU;
- a 0.5B model is about 2.5x faster than the 7B GGUF baseline;
- the adapter reduces held-out SFT loss.

Not proven:

- human-verified accuracy, safety or food-safety correctness;
- a hosted Mia baseline comparison;
- production latency under concurrency;
- a licence-compatible commercial training corpus;
- any reason to route production traffic to MMI.

The admin tab (`src/components/admin/mmi-tab.tsx`) reads
`data/mmi/manifest.json`, which is generated by `scripts/mmi/build_manifest.mjs` from
the real result files. Approval stays at **0 models / 0 production routes**.

### Opt-in shadow hook

`src/lib/mmi/shadow.server.ts` posts a copy of Mia's request to
`MMI_SHADOW_ENDPOINT` after the production reply has been produced. It is disabled
unless `MMI_SHADOW_ENABLED=true`, uses a short timeout, never blocks the user and logs
only status, latency and response size (never conversation content). No shadow endpoint
was available for this run, so no shadow comparison is claimed.

---

## Phase 2 progress (2026-12-10)

### Firestore query and quota fix

The Firestore adapter (`src/server/firebase-admin.ts`) previously fetched an entire collection and filtered, sorted and limited in memory. A `.limit(200)` recipe catalog read could therefore read every recipe document.

The adapter now pushes compatible filters, ordering, offsets, limits and exact counts into Firestore:

- equality, inequality, range and `in` filters are native where Firestore supports them;
- `orderBy`, `offset` and `limit` are native for fully native queries;
- exact count queries use Firestore's `count()` aggregation;
- substring filters (`ilike`/`like`) cannot be native, so they use a bounded 2,000-row scan instead of an unbounded collection read;
- if a native query fails (for example a missing composite index), the adapter falls back to a bounded scan and logs the failure;
- all scoped filters are still applied in memory after the query, preserving user ownership checks;
- new generated recipes store a normalised `name_key`, so duplicate and exact-name lookups use a native equality query before any bounded fuzzy scan. Run `node scripts/mmi/backfill_recipe_name_keys.mjs --dry-run` once against production, then without `--dry-run`, to index existing recipes.

Tests: `src/test/firestore-query-pushdown.test.ts` and the existing `src/test/firebase-admin.test.ts` cover native pushdown, counts, bounds and adapter compatibility.

### Evaluation corpus

`data/mmi/eval-candidates.jsonl` contains **1,000 distinct candidate cases** across recipe generation, substitution, food safety, nutrition, app help, pantry planning and South African food.

**These are not human-verified.** Every case has `verifiedBy: ""` and `reviewStatus: "pending-human-review"`. The promotion gate therefore counts **0 verified cases**. A human must run:

```bash
node scripts/mmi/review_eval_cases.mjs --limit 25 --reviewer "Reviewer Name"
```

Only that review writes `verifiedBy`, `verifiedAt` and `reviewStatus: "human-verified"`.

### Local Qwen2.5-7B inference

A real local CPU benchmark was run with `Qwen2.5-7B-Instruct Q4_K_M` (4.4 GB GGUF, 4 CPU threads, 15 GB RAM, no GPU):

- model load: ~3.7 s;
- 12 candidate cases across the corpus: **12/12 passed** the deterministic expectation checks;
- p95 latency: **52.7 s**;
- mean latency: **40.1 s**;
- completion throughput: about 2.5 tokens/s.

This is a real working model, but it is **not production-ready**: latency is far above the 8 s gate, CPU-only capacity is insufficient, and the cases are not human-verified. A 0.5B CPU LoRA experiment was completed later (Phase 3 above); 7B QLoRA still needs a GPU and an approved budget.

Artifacts:

- `scripts/mmi/local_qwen_smoke.py` — one-prompt smoke test.
- `scripts/mmi/run_local_benchmark.py` — local evaluation runner.
- `data/mmi/results/local-qwen2.5-7b-q4-smoke-3.json` — 12-case result.

### Hosted baseline

`scripts/mmi/run_hosted_benchmark.mjs` is ready to compare the same cases against the current hosted Mia endpoint. It requires a short-lived Firebase ID token and a deployed endpoint.

The hosted baseline has **not** been run: no provider key is configured locally, the production Firestore quota is exhausted, and the query fix has not been deployed. No hosted benchmark numbers are claimed.

### Remaining Phase 2 blockers

1. Deploy the Firestore query fix (requires deployment authorisation).
2. Restore or raise Firestore quota; finish removing remaining unbounded reads (notably admin favorite aggregation).
3. Have a human review the 1,000 candidate cases.
4. Run the hosted baseline with a valid test token.
5. Approve a GPU budget before 7B/14B QLoRA training or production evaluation; the 0.5B CPU experiment is complete.

---

## 1. Current AI dependency audit

### 1.1 Provider dependencies

| Dependency                    | Used for                                     | Where                             | Notes                                                                                                |
| ----------------------------- | -------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `@google/genai`               | Gemini text, vision, image and TTS           | `src/lib/ai-engine.server.ts`     | Selected when `GEMINI_API_KEY` is set and no gateway key is present.                                 |
| `ai` SDK + `createGateway`    | Vercel AI Gateway text, image and speech     | `src/lib/ai-engine.server.ts`     | Used when `AI_GATEWAY_API_KEY`, `VERCEL_OIDC_TOKEN` or `VERCEL=1`.                                   |
| Lovable AI Gateway            | OpenAI-compatible chat, image and speech     | `src/lib/ai-engine.server.ts`     | Direct `fetch` to `https://ai.gateway.lovable.dev/v1`; takes priority when `LOVABLE_API_KEY` is set. |
| Unsplash / Pexels / Openverse | Recipe photo search                          | `src/lib/recipe-images.server.ts` | Not an LLM, but an external AI-adjacent dependency and a cost/latency source.                        |
| Firebase Auth / Firestore     | Identity, credits, profiles, pantry, recipes | `src/server/firebase-admin.ts`    | Not AI, but every AI request currently performs Firestore reads first.                               |

No direct OpenAI, Anthropic, Mistral, Groq or local inference SDK is used today.

### 1.2 AI call sites

| Feature                 | Entry point                                                          | Engine call                                               | Output                     | Timeout      |
| ----------------------- | -------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------- | ------------ |
| Recipe generation       | `src/lib/ai.functions.ts` `generateRecipe`, `surpriseMe`             | `generateAiObject`                                        | Strict recipe JSON         | 30 s         |
| Kitchen scan            | `src/lib/ai.functions.ts` `scanKitchen`, `scanOnboardingIngredients` | `generateAiObject` with image                             | Ingredient JSON            | default 30 s |
| Dish scan               | `src/lib/ai.functions.ts` `scanDish`                                 | `generateAiObject` with image                             | Dish + nutrition estimates | default 30 s |
| Food Q&A                | `src/lib/ai.functions.ts` `askFoodQuestion`                          | `generateAiText`                                          | Plain answer               | default 30 s |
| Mia chat                | `src/routes/api/mia.ts`                                              | `streamAiText` / `generateAiText`                         | SSE text                   | 35 s         |
| Nutrition coach         | `src/lib/coach.functions.ts`                                         | `generateAiText`                                          | Coach answer               | default 30 s |
| Meal planner            | `src/lib/planner.functions.ts`                                       | `generateAiObject`                                        | Plan JSON                  | default 30 s |
| Plan + shop             | `src/lib/planner.functions.ts`                                       | `generateAiObject`                                        | Plan + ingredients JSON    | default 30 s |
| Substitutions           | `src/lib/planner.functions.ts`                                       | `generateAiObject`                                        | Three substitutes JSON     | default 30 s |
| Video recipe import     | `src/lib/import-recipe.functions.ts`                                 | `generateAiObject`                                        | Recipe JSON                | default 30 s |
| Recipe image relevance  | `src/lib/recipe-images.server.ts` `aiScore`                          | `generateAiObject` with images                            | Scores                     | 30 s         |
| Recipe image generation | `src/lib/recipe-images.server.ts`                                    | `generateAiImage`                                         | Image bytes                | 90 s         |
| Visual explainer        | `src/lib/visual.functions.ts`                                        | `generateAiObject`, `generateAiImage`, `generateAiSpeech` | Scenes + media             | 30/90/45 s   |
| AI diagnostics          | `src/lib/ai-diagnostics.functions.ts`                                | all engine calls                                          | Admin test result          | varies       |

### 1.3 Recipe and recommendation infrastructure

- Recipes live in Firestore `recipes`; the catalog is cached in `src/lib/recipe-catalog.ts` and `src/lib/recipe-catalog.functions.ts`.
- Generated recipes are inserted through `toDbRecipe` and images are created asynchronously by `ensureCreatedRecipeImage`.
- Recommendations are rule-based today: `buildPersonalisationProfile` in `src/lib/personalisation.ts` derives categories, budget tier, pantry focus and difficulty from onboarding answers. There is no trained recommender.
- Nutrition values in generated recipes are model estimates. `scanDish` also returns model estimates. Neither is a food-composition database.
- Feedback exists (`recipe_ratings`, `feedback_reports`, favorites, recently viewed, meal plans), but is not converted into a training/evaluation pipeline.
- Ingredient substitution is model-generated; there is no curated substitution graph.

### 1.4 Failure and cost points found

1. **Firestore adapter scans whole collections in memory.** `src/server/firebase-admin.ts` applies filters after fetching rows. A recipe search can read thousands of documents, which contributes to quota exhaustion and slow AI preflight.
2. **AI preflight is on the critical path.** `/api/mia` reads credits, profile and pantry before calling the model. When Firestore is slow or over quota, the user sees an endless “Mia is thinking…” state. We added bounded timeouts in this branch; the root cause still needs a query/index fix.
3. **No model registry, evaluation set or promotion gate.** Model changes are code changes, not controlled releases.
4. **No token/cost accounting.** `trackEvent` records latency and success, not provider tokens or cost.
5. **No owned food-composition dataset.** Nutrition is an LLM estimate, which is not acceptable as a production source of truth.
6. **Provider lock-in.** Prompts, JSON schemas and image/vision calls are tied to the current gateway. There is no adapter contract for self-hosted models.
7. **Vision and image generation are expensive** and have long timeouts; they need a queue and deterministic fallbacks.
8. **No shadow traffic.** There is no way to compare a candidate model against the current provider on real requests.

---

## 2. Target architecture

```mermaid
flowchart TD
  A[Web / Android clients] --> B[MMI Gateway]
  B --> C[Task router]
  C --> D[Deterministic engines]
  C --> E[Retrieval layer]
  C --> F[Self-hosted generative models]
  C --> G[Self-hosted vision / speech]
  C --> H[Temporary external fallback]
  D --> I[(Food knowledge DB)]
  E --> J[(Vector index)]
  F --> K[(Model registry / checkpoints)]
  G --> K
  I --> L[Dataset + provenance store]
  J --> L
  K --> M[Evaluation + benchmark service]
  M --> N[Promotion / rollback control]
  N --> B
```

### 2.1 Task routing policy

The router must choose the cheapest reliable engine, not the biggest model.

| Task                    | First choice                                 | Fallback                 | Why                              |
| ----------------------- | -------------------------------------------- | ------------------------ | -------------------------------- |
| Nutrition estimate      | Sourced food-composition lookup              | none                     | Numbers must be traceable.       |
| Pantry expiry priority  | Deterministic scheduler                      | none                     | This is an optimisation problem. |
| Ingredient substitution | Curated substitution graph                   | 7B model                 | Safety and consistency.          |
| Recommendation          | Rules + embeddings                           | none                     | Explainable and cheap.           |
| Food Q&A / cooking help | RAG + 7B model                               | 3.8B model, external API | Grounded answers.                |
| Recipe generation       | 14B model + schema validation                | 7B model, external API   | Quality-sensitive.               |
| Meal plan               | Deterministic constraint solver + 14B writer | external API             | Constraints must be exact.       |
| Pantry/dish vision      | 7B vision model                              | external API             | Open-weight vision candidate.    |
| Image relevance         | 7B vision model                              | metadata ranking         | Avoid wrong food photos.         |
| Image generation        | FLUX.1-schnell                               | SDXL, external API       | Open image candidate.            |
| Speech-to-text          | Whisper large-v3-turbo                       | browser speech           | Local audio handling.            |
| Text-to-speech          | Kokoro-82M                                   | browser/Capacitor TTS    | Lightweight hands-free mode.     |

The code registry is in `src/lib/mmi/registry.ts`. All routes are currently `productionReady: false`.

### 2.2 MMI Gateway contract

Every AI feature should call one internal interface:

```ts
type MmiRequest = {
  task: MmiTask;
  input: unknown;
  userId?: string;
  requestId: string;
  mode: "primary" | "shadow" | "fallback";
};

type MmiResponse<T> = {
  output: T;
  modelId: string;
  modelVersion: string;
  latencyMs: number;
  costUsd: number;
  safety: { passed: boolean; reasons: string[] };
};
```

Adapters implement the contract for:

- deterministic engines;
- retrieval + reranking;
- self-hosted vLLM/TGI models;
- vision models;
- speech models;
- the current external gateway (temporary fallback).

### 2.3 Dataset and provenance

Every record uses `MmiDatasetRecord` from `src/lib/mmi/dataset.ts`:

- source name, HTTPS URL, retrieval date and SHA-256 checksum;
- approved licence;
- provenance (`public-data`, `human`, `ai-generated`);
- validation state (`unverified`, `machine-checked`, `human-verified`, `rejected`).

Training and evaluation may only use records that pass `canUseForTraining`. Unverified AI output is never training data.

Recommended sources to evaluate for licensing:

| Source                                | Use                                | Licence to verify                                        |
| ------------------------------------- | ---------------------------------- | -------------------------------------------------------- |
| USDA FoodData Central                 | Nutrition, ingredient properties   | Public domain (US government work); verify per dataset.  |
| Open Food Facts                       | Packaged food, barcodes, allergens | ODbL; attribution and share-alike obligations.           |
| Open Recipes / RecipeNLG              | Recipe structure                   | Check each upstream licence; many are research-only.     |
| South African food composition tables | Local nutrition                    | Check publisher terms; may require a commercial licence. |
| MealMate ratings and feedback         | Preference and quality signals     | User consent and privacy review required.                |
| Internal recipe catalogue             | Retrieval and style examples       | MealMate-owned; check third-party recipe provenance.     |

### 2.4 Evaluation and promotion

Implemented in `src/lib/mmi/evaluation.ts` and `src/lib/mmi/benchmark.ts`.

A candidate cannot be promoted unless:

- at least **1,000 human-verified evaluation cases** exist;
- pass rate is at least **95%**;
- there are **zero safety failures**;
- p95 latency is at most **8 s**;
- cost per request is at most **$0.02**;
- it does not regress accuracy by more than **1 point**;
- it does not increase latency or cost by more than **20%** versus the baseline.

The gate returns reasons and never promotes automatically. Rollback is a registry version switch.

### 2.5 Shadow and canary rollout

1. **Shadow:** send a copy of real requests to the candidate, do not show the result. Compare with the current provider.
2. **Internal canary:** 1-5% of staff/admin traffic.
3. **Small production canary:** 1-5% of users with feature flag.
4. **Gradual increase:** 10%, 25%, 50%, 100%.
5. **Rollback:** flip the registry pointer; keep the previous checkpoint warm.

---

## 3. Infrastructure requirements and cost estimates

All figures are planning estimates, not quotes. Verify current provider pricing before purchase.

### 3.1 Development and evaluation

| Item                       | Minimum                       | Recommended   | Estimated cost |
| -------------------------- | ----------------------------- | ------------- | -------------- |
| GPU for 7B inference/QLoRA | 1× RTX 4090 24 GB             | 1× L40S 48 GB | $0.40-1.50/hr  |
| GPU for 14B evaluation     | 1× A100 40 GB                 | 1× A100 80 GB | $1.50-3.00/hr  |
| Vector database            | pgvector on existing Postgres | Qdrant 2-node | $0-150/month   |
| Object storage             | S3/R2 100 GB                  | 1 TB + CDN    | $5-100/month   |
| Experiment tracking        | MLflow self-hosted            | Managed       | $0-100/month   |

### 3.2 Fine-tuning runs

| Run               | Hardware      | Time per run    | Estimated cost per run |
| ----------------- | ------------- | --------------- | ---------------------- |
| 7B QLoRA          | A100 40 GB    | 4-12 GPU-hours  | $10-40                 |
| 14B QLoRA         | A100 80 GB    | 8-24 GPU-hours  | $25-80                 |
| 7B full fine-tune | 4× A100 80 GB | 20-40 GPU-hours | $150-400               |
| Vision 7B QLoRA   | A100 80 GB    | 12-30 GPU-hours | $40-100                |

These are not monthly costs. Budget 2-6 training runs per model iteration plus evaluation time.

### 3.3 Production inference

| Deployment         | Hardware          | Capacity assumption    | Estimated monthly cost |
| ------------------ | ----------------- | ---------------------- | ---------------------- |
| Single small model | 1× L4 24 GB, 24/7 | 7B 4-bit, low traffic  | $300-600               |
| HA small model     | 2× L40S 48 GB     | 7B/8B, failover        | $1,200-2,400           |
| Quality tier       | 2× A100 40 GB     | 14B, higher throughput | $2,000-4,000           |
| Vision + text      | 2× L40S + 1× A10G | text + vision          | $2,000-3,500           |
| Speech             | CPU or 1× L4      | Whisper/Kokoro         | $100-500               |

Add 20-30% for load balancer, observability, storage, backups and idle capacity. A realistic first self-hosted production budget is **$1,500-3,000/month**, not zero. Serverless GPU can reduce idle cost but increases cold-start latency.

### 3.4 Cost comparison to measure, not assume

Before committing, measure:

- current cost per 1,000 Mia messages;
- current cost per generated recipe;
- current cost per recipe image;
- current cost per vision scan;
- self-hosted cost per 1,000 requests at 30%, 60% and peak load;
- GPU utilisation and queue wait.

Do not claim self-hosting is cheaper until these numbers exist.

---

## 4. Roadmap and measurable milestones

### Phase 1 — Audit and architecture (started)

Deliverables:

- this audit and architecture;
- model registry and task router;
- dataset provenance schema;
- evaluation and benchmark gates;
- admin readiness view.

Exit criteria:

- every AI call site is documented;
- no production route is marked ready without evaluation;
- build and tests pass.

### Phase 2 — Dataset and evaluation foundation

Deliverables:

- 1,000 human-verified evaluation cases across recipe generation, substitutions, safety, nutrition, meal planning, Mia Q&A and vision;
- sourced ingredient/nutrition seed dataset with licence records;
- RAG index for recipes and food knowledge;
- baseline benchmark of the current provider.

Exit criteria:

- 1,000 verified cases;
- reproducible benchmark report;
- safety cases reviewed by a human.

### Phase 3 — Specialised models and retrieval

Deliverables:

- Qwen2.5-7B and 14B baselines;
- Qwen2.5-VL-7B vision baseline;
- embedding + reranker evaluation;
- deterministic substitution graph and nutrition lookup;
- shadow-mode router.

Exit criteria:

- candidate meets quality thresholds on the 1,000-case set;
- no safety regression;
- latency and cost within budget.

### Phase 4 — Training and fine-tuning infrastructure

Deliverables:

- reproducible training pipeline;
- QLoRA recipes for 7B/14B;
- versioned checkpoints and dataset snapshots;
- experiment tracking;
- automated regression suite.

Exit criteria:

- a candidate can be trained from a clean checkout;
- every checkpoint has a dataset hash and evaluation report;
- rollback is tested.

### Phase 5 — First self-hosted production model

Deliverables:

- vLLM/TGI deployment;
- canary and rollback;
- observability and cost dashboard;
- incident runbook.

Exit criteria:

- 1-5% canary for at least one week;
- error rate and p95 latency within thresholds;
- rollback exercised in staging.

### Phase 6 — Migration by workload

Order:

1. nutrition estimates (deterministic, no LLM);
2. substitutions (graph first);
3. recommendations (rules + embeddings);
4. food Q&A and cooking help (RAG + 7B);
5. recipe generation (14B);
6. vision and image generation;
7. speech.

External APIs remain optional fallbacks, not the foundation.

### Phase 7 — Continuous improvement

Deliverables:

- consented feedback collection;
- weak-response review queue;
- verified examples promoted into evaluation/training;
- scheduled benchmark runs;
- promotion and rollback audit log.

Exit criteria:

- no uncontrolled self-training;
- every promotion has a benchmark report;
- every rollback is recorded.

---

## 5. Risks and controls

| Risk                                  | Control                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Hallucinated recipes or unsafe advice | Schema validation, allergy checks, human review, safety eval cases.                               |
| Wrong nutrition                       | Use sourced composition data; label estimates; never use an LLM as the nutrition source of truth. |
| Licence violation                     | Source and licence required; block unknown licences; legal review before training.                |
| Privacy                               | Do not train on user data without consent; separate training and production; redact identifiers.  |
| GPU cost overrun                      | Budget alerts, autoscaling caps, canary, cost per request gate.                                   |
| Latency                               | Streaming, caching, queue for images, smaller model for FAQ.                                      |
| Provider outage                       | Keep the current gateway as a temporary fallback.                                                 |
| Model regression                      | 1,000-case gate, benchmark comparison, rollback.                                                  |
| Firestore quota/scan cost             | Fix collection scans with native queries and indexes before scaling AI.                           |

---

## 6. What is implemented in this branch

- `src/lib/mmi/types.ts` — task, model, dataset, evaluation and benchmark types.
- `src/lib/mmi/registry.ts` — open-weight candidate registry and task routing.
- `src/lib/mmi/dataset.ts` — source/licence/checksum and human-verification gates.
- `src/lib/mmi/evaluation.ts` — case scoring, summary and promotion gate.
- `src/lib/mmi/benchmark.ts` — baseline vs candidate regression gate.
- `src/test/mmi-*.test.ts` — tests for routing, provenance and promotion.
- Admin MMI tab — readiness view with honest “not run” status.

No model has been trained, no benchmark result has been invented, and no production route has been switched to MMI.
