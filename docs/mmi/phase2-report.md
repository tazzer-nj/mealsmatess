# Phase 2 report — food intelligence foundation

Status: **implemented and tested in development**. Human verification: **0**.

## 2.1 Audit

Verified before changing code:

- Qwen2.5-0.5B base model, historical food LoRA and pilot LoRA artifacts exist.
- Training and benchmark reports exist and were re-run where needed.
- The five deterministic reviewers exist and write an append-only ledger.
- The 100-recipe pilot and its manifest/checksums exist.
- The existing TypeScript MMI registry, evaluation gates, dataset helpers and shadow-mode client exist in `src/lib/mmi/`.
- No approved model and no production MMI route existed.
- Retrieval, a central router and a 100+ case deterministic suite were missing.

## 2.2 Retrieval

`scripts/mmi/pipeline/retrieval.py`

- SQLite FTS5 index at `data/mmi/retrieval/recipes.sqlite`.
- Only `ACCEPTED` records are indexed. Quarantined and human-review records are excluded.
- Supports name, ingredients, cuisine, meal category, dietary tags, allergen exclusion, cooking time, difficulty, pantry ingredients and budget when reliable data exists.
- Uses indexed `recipe_ingredients` lookups and FTS5, not a full collection scan per search.
- Pagination with `limit` and `offset`; hard cap 50.
- Returns recipe ID, name, ingredients, instructions, cuisine, dietary tags, review status, provenance, licence and source URL.

Tested: 35 accepted recipes indexed; Bobotie, Chakalaka, chicken and pantry queries work; quarantined injection is excluded; filters and pagination pass.

## 2.3 Router

`scripts/mmi/pipeline/router.py`

| Task | Route |
|---|---|
| Recipe search | Retrieval |
| Recipe generation | Retrieval candidates; no approved generator |
| Ingredient substitution | Source-backed substitution strings |
| Pantry cooking | Ingredient matching + retrieval |
| Nutrition | Calculated data only; otherwise unavailable |
| Allergens | Deterministic metadata checks |
| Food safety | USDA FSIS reference table |
| General cooking questions | Retrieval snippets |
| Arithmetic | Safe AST calculation |

The router does **not** invoke an LLM. When no approved generator exists it returns `unavailable` or `retrieval_only` instead of inventing a recipe.

## 2.4 Reviewers

The five passes remain deterministic and store every reviewer result and issue:

1. Structure
2. Culinary consistency
3. Food safety
4. Nutrition, allergens and dietary restrictions
5. Provenance, licence and duplicate detection

The Phase 3 500-record run wrote **2,500** reviewer rows (5 × 500). Severe safety issues quarantine a record.

## 2.5 Evaluation suite

- `data/mmi/evaluation/phase2-cases.jsonl`: **143** machine-curated deterministic cases.
- Categories include South African and international search, pantry, dietary, allergens, food safety, substitution, nutrition, generation, cuisine and Mia-style questions.
- `data/mmi/evaluation/phase2-results.json`: **143/143 passed**, 0 safety failures, mean 0.65 ms, p95 1.38 ms.
- The evaluator is deterministic code only; no LLM judge.
- These cases are **not human-verified**.

## 2.6 Three-system benchmark

Same 12 inputs and same deterministic scorer:

| System | Passed | Pass rate | Mean latency | p95 latency |
|---|---:|---:|---:|---:|
| Base Qwen2.5-0.5B | 9/12 | 75% | 9721.5 ms | 10143 ms |
| Existing experimental LoRA | 6/12 | 50% | 9137 ms | 10470 ms |
| Pilot LoRA | 9/12 | 75% | 7525.7 ms | 10210 ms |
| Retrieval-enhanced MMI | **11/12** | **91.7%** | **0.89 ms** | **1.14 ms** |

Outputs: `data/mmi/results/phase2-comparison.json`. The benchmark cases are machine-generated and not human-verified. Generative systems return prose and were not schema-validated; retrieval returns structured records.

## Architecture

```text
User request
    │
    ▼
MmiRouter.classify
    │
    ├── search / pantry ──────► SQLite FTS5 retrieval ──► accepted recipe records
    ├── substitution ─────────► source-backed substitutions
    ├── nutrition ────────────► calculated data or unavailable
    ├── allergens ────────────► deterministic metadata check
    ├── food safety ──────────► USDA FSIS reference
    ├── arithmetic ───────────► safe AST
    ├── generation ───────────► retrieval candidates / unavailable
    └── general food.qa ──────► retrieval snippets
```

## Gate

| Criterion | Status |
|---|---|
| Retrieval works | PASS |
| Quarantined excluded | PASS |
| Review results stored | PASS |
| Evaluation tests pass | PASS, 143/143 |
| Base/adapter comparisons reproducible | PASS, scripts and JSON outputs committed |
| No critical regression | PASS for Python pipeline; app tests to be re-run |
| Existing app tests still pass | PASS, 510/510 after integration |

## Limitations

- Only 35 accepted recipes are retrievable.
- No approved generator; generation is deliberately retrieval-only.
- Benchmark and evaluation cases are machine-curated, not human-verified.
- No production integration enabled by default.
