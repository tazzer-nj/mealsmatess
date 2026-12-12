# MMI phases 4–10 — implementation report

Status labels: **Implemented**, **Tested**, **Verified**, **Partial**, **Blocked**, **Not run**.

## Phase 4 — recipe knowledge engine

- Added PostgreSQL full-text retrieval over recipe name, description and ingredients in
  `src/server/neon-mmi.server.ts`.
- Retained lexical `ILIKE` retrieval as a fallback when full-text returns fewer than 20 rows.
- Added dietary-filter retrieval (`dairy-free`, `vegetarian`, `vegan`, `gluten-free`,
  `high-protein`, `low-carb`) and time-only retrieval.
- Added the matching GIN index in `db/neon/mmi-search.sql` and applied it to the configured
  Neon database (`recipes_mmi_fts_idx`).
- Verified live queries: bobotie, chicken/rice/tomatoes, 20-minute dinner, vegetarian South
  African meal, no-dairy, high-protein lunch.
- Semantic embeddings and pgvector are **not implemented**. No embedding provider, model
  runtime or pgvector extension was available at R0. Lexical + PostgreSQL FTS remains the
  production path; this is recorded as a limitation, not a completed capability.

## Phase 5 — model training and development

- Built a 1,064-document corpus from free/open recipes, the MMI FAQ bank and the USDA FSIS
  reference, then generated 884 document SFT examples (740 train / 76 validation / 68 test).
- Trained a 20-step Qwen2.5-0.5B LoRA on CPU: held-out loss 1.8072 -> 1.4036, perplexity
  6.09 -> 4.07.
- Generation samples still hallucinated (Bobotie labelled Japanese) and CPU latency was
  2.7–23.5s. The adapter is registered as evaluating, not approved. Production inference
  remains deterministic retrieval plus the existing provider fallback.
- Full details: `docs/mmi/document-training-report.md`.

## Phase 6 — Lovable AI provider

- `LOVABLE_API_KEY` is read server-side only in `src/lib/ai-engine.server.ts`.
- Provider adapter, streaming, timeout, retry, rate-limit and fallback handling already exist
  and are covered by tests.
- No key was exposed to the frontend, committed, logged or returned in an API response.

## Phase 7 — Mia integration

- `/api/mia` routes authenticated Mia messages through the deterministic MMI router first,
  then Neon retrieval, then the existing AI provider fallback.
- Preferences, allergies, dietary restrictions, pantry and current recipe context are passed
  to MMI; deterministic answers do not consume an AI credit.
- Live browser check: “How should I store avocados?” returned the specific avocado-storage
  answer from the MMI FAQ bank.

## Phase 8 — evaluation suite

- Built `data/mmi/evaluation/suite-v1.jsonl` with exactly **1,100** machine-generated cases:
  retrieval 150, generation 150, ingredient 100, nutrition 100, safety 150, substitution 100,
  meal planning 100, pantry 75, cooking 75, adversarial 100.
- Manifest: `data/mmi/evaluation/suite-v1-manifest.json` with SHA-256 checksum.
- Every case is marked `pending-human-review`, `machine-generated`, with empty
  `verifiedBy`/`verifiedAt`.
- The suite has **not** been run against a model or converted into human-verified cases.

## Phase 9 — automated testing

- Full Vitest run: **104 files, 622 tests passed**.
- ESLint: **0 errors, 27 warnings** (existing React hook dependency warnings).
- TypeScript: `tsc --noEmit` passed.
- Production build: `npm run build` passed.
- Production preview route audit: 22 routes returned HTTP 200 with no page errors, console
  errors, failed requests or horizontal overflow at 390×844.
- Not run: real Android device/emulator, Instagram in-app browser on a physical phone,
  camera permission prompts, and Vercel preview/production deployment.

## Phase 10 — model registry and promotion

- The registry and promotion gate require 1,000 human-verified cases, zero critical safety
  failures, acceptable pass rate, latency and cost.
- `approved` remains empty; no candidate was promoted.
- The new documents LoRA is registered as evaluating with its loss, latency and hallucination
  evidence. The pilot LoRA and 7B QLoRA remain experimental.
- A Neon `mmi_documents` table with full-text search now supplies free-source FAQ and
  food-safety context to the existing provider; it does not replace the provider.

## Risks and limitations

- PostgreSQL FTS is lexical; it does not understand semantic paraphrase the way an embedding
  index would.
- 0 of 1,100 evaluation cases are human-verified.
- The recipe catalog contains generated and imported records that are not human-verified.
- Camera/Instagram/Android behaviour needs a physical-device pass.
- No deployment was performed.
