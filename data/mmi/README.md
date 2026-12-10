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
