# MMI training guide

**Status:** reproduction guide for experimental work. No training run in this branch produced a promoted model.

## 1. What already exists

| Artifact | Path | Notes |
|---|---|---|
| Wikibooks raw corpus | `data/mmi/raw/wikibooks-cookbook.jsonl` | 100 records |
| Wikibooks validated corpus | `data/mmi/validated/wikibooks-recipes.jsonl` | 76 records |
| Pilot accepted recipes | `data/mmi/validated/pilot-100-accepted.jsonl` | 35 generated records |
| SFT examples | `data/mmi/training/sft.jsonl` | 152 historical examples |
| Experimental adapter | `data/mmi/models/qwen2.5-0.5b-food-lora/` | Qwen2.5-0.5B LoRA, 40 CPU steps |
| Training log | `data/mmi/models/qwen2.5-0.5b-food-lora/training-run.json` | Loss history |
| Loss evaluation | `data/mmi/results/*loss*.json` | Base vs adapter |
| Benchmarks | `data/mmi/results/local-qwen2.5-0.5b-*.json` | CPU latency and pass counts |
| Manifest | `data/mmi/manifest.json` | Admin evidence |

## 2. Hardware

The existing run used:

- 4 CPU threads;
- 15 GiB RAM;
- no GPU;
- Python 3.13;
- `scripts/mmi/requirements-training.txt`.

A 7B QLoRA run requires a GPU. The CPU 7B smoke run took about 40 seconds per case and is not production-viable.

## 3. Reproduction commands

```bash
python -m venv .venv-mmi
source .venv-mmi/bin/activate
pip install -r scripts/mmi/requirements-training.txt

# Build the historical SFT file
python scripts/mmi/build_wikibooks_dataset.py

# Train the 0.5B LoRA
python scripts/mmi/train_lora.py

# Measure held-out loss
python scripts/mmi/eval_lora_loss.py

# Run the deterministic benchmark
python scripts/mmi/run_transformers_benchmark.py

# Rebuild the admin manifest
node scripts/mmi/build_manifest.mjs
```

Exact arguments are defined by the scripts; do not change the data paths or model IDs without updating the manifest and docs.

## 4. Training rules

1. **Do not train on user chats, pantry contents, photos or profile data.**
2. **Do not train on a dataset with an unclear licence.**
3. Keep train/test/validation splits immutable for a reported run.
4. Record hardware, steps, batch size, learning rate, sequence length, elapsed time and final loss.
5. Keep the base model and adapter checksums.
6. Do not call a run “production” because it passes a 12-case smoke set.
7. Do not promote an adapter with a known factually wrong answer (the historical Cape Malay Bobotie example).
8. Re-run the full evaluation after any data or prompt change.

## 5. Promotion gates

A candidate must pass all gates:

| Gate | Requirement |
|---|---|
| Data licence | Legal approval for commercial use |
| Human verification | Evaluation cases reviewed by named humans |
| Safety | No allergen or food-safety critical failures |
| Accuracy | Pass rate above the current production baseline on the held-out set |
| Latency | p95 within the product budget, measured under concurrency |
| Cost | Inference cost per request approved |
| Rollback | Kill switch and fallback tested |
| Shadow | Real-traffic comparison completed without content leakage |

Current status: **0 of 8 gates fully passed**.

## 6. Cost controls

- Prefer deterministic retrieval for high-confidence recipe questions.
- Keep `maxRetries` low and timeouts bounded.
- Cache accepted recipe data; do not call a model to look up a known recipe.
- Do not enable shadow traffic without a budget and privacy review.
- Do not run GPU training without an approved budget.
- Track provider tokens/cost before any owned-model rollout.

## 7. Evaluation commands

```bash
node scripts/mmi/review_eval_cases.mjs --limit 25 --reviewer "Reviewer Name"
node scripts/mmi/build_manifest.mjs
npx vitest run src/test/mmi-*.test.ts
npm test
```

A review command must be run by a real human reviewer. Automation must not fill `verifiedBy`.

## 8. Rollback

See `docs/MMI_ROLLBACK_PLAN.md`. The adapter is not wired into production, so removing it has no runtime effect; the deterministic router has an environment kill switch.
