# MMI evaluation data

## Candidate corpus

`eval-candidates.jsonl` contains 1,000 distinct candidate cases. They are **not human-verified**:

- `verifiedBy` is empty;
- `reviewStatus` is `pending-human-review`;
- `provenance` is `machine-generated`;
- the MMI promotion gate counts them as 0 verified cases.

Regenerate:

```bash
node scripts/mmi/generate_eval_candidates.mjs
```

Review as a human, in batches:

```bash
node scripts/mmi/review_eval_cases.mjs --limit 25 --reviewer "Your Name"
```

The review tool only writes `human-verified` when the reviewer types `y` for a case. Do not bulk-approve without reading the question and expectation.

## Local benchmark

```bash
python scripts/mmi/run_local_benchmark.py \
  --model /path/to/qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf \
  --cases data/mmi/eval-candidates.jsonl \
  --stride 80 --limit 12 \
  --output data/mmi/results/local-qwen2.5-7b-q4.json
```

Results in `results/` are real runs. The committed CPU run is a 12-case smoke benchmark, not a production benchmark.

## Raw, validated and training data

```bash
python scripts/mmi/fetch_wikibooks_recipes.py --limit 100
python scripts/mmi/build_wikibooks_dataset.py
node scripts/mmi/build_manifest.mjs
```

| Stage | Path | Contents |
|---|---|---|
| Raw | `raw/wikibooks-cookbook.jsonl` | Wikibooks extract + source URL, revision and checksum |
| Validated | `validated/wikibooks-recipes.jsonl` | Parsed ingredients/steps, split, machine-checked |
| Training | `training/sft.jsonl` | Chat-format SFT examples with source and split |
| Training manifest | `training/manifest.json` | Counts, splits, rejections and licence |
| Admin manifest | `manifest.json` | Readiness snapshot used by the admin tab |

The corpus is small and **not human-verified**. Its text is CC BY-SA 4.0; the adapter is
an experiment, not a commercially cleared model.

## CPU LoRA experiment

```bash
python scripts/mmi/train_lora.py \
  --model /path/to/Qwen2.5-0.5B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output data/mmi/models/qwen2.5-0.5b-food-lora \
  --max-steps 40 --max-length 384 --grad-accum 2
```

Measured on 24 held-out test examples: base loss 2.1737 / perplexity 8.79, adapter loss
1.9196 / perplexity 6.82. At 140 generated tokens both base and adapter pass 12/12
candidate smoke cases; at 48 tokens the base passes 12/12 with p95 7.7s, while the
adapter passes 11/12 because one answer is truncated.

## Hosted baseline

```bash
MMI_BENCHMARK_TOKEN="<firebase-id-token>" \
node scripts/mmi/run_hosted_benchmark.mjs --limit 20 --stride 50 \
  --output data/mmi/results/hosted-baseline.json
```

Never commit a token. The hosted baseline must not be reported as complete until the endpoint, provider keys and Firestore quota are working.

## Firestore recipe index

Run the name-key backfill once so exact duplicate lookups stop falling back to a bounded fuzzy scan:

```bash
FIREBASE_SERVICE_ACCOUNT_JSON=... node scripts/mmi/backfill_recipe_name_keys.mjs --dry-run
FIREBASE_SERVICE_ACCOUNT_JSON=... node scripts/mmi/backfill_recipe_name_keys.mjs
```

## Data rules

- Do not add a case as `human-verified` without a real reviewer and date.
- Do not train on `ai-generated` records unless they are human-verified.
- Keep source, licence and checksum for dataset records.
- Nutrition must come from a sourced composition database, not an LLM.
