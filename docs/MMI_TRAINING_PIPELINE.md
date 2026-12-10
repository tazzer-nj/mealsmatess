# MMI training pipeline

**Status:** reproducible experimental CPU pipeline. No new training run was executed in this environment; the existing 0.5B adapter remains experimental and unpromoted.

## 1. Existing assets

| Asset | Location |
|---|---|
| Raw Wikibooks corpus | `data/mmi/raw/wikibooks-cookbook.jsonl` |
| Validated corpus | `data/mmi/validated/wikibooks-recipes.jsonl` |
| Pilot accepted recipes | `data/mmi/validated/pilot-100-accepted.jsonl` |
| SFT examples | `data/mmi/training/sft.jsonl` |
| Adapter | `data/mmi/models/qwen2.5-0.5b-food-lora/` |
| Training log | adapter `training-run.json` |
| Loss evaluation | `data/mmi/results/*loss*.json` |
| Benchmarks | `data/mmi/results/local-qwen2.5-0.5b-*.json` |
| Manifest | `data/mmi/manifest.json` |

## 2. Pipeline stages

1. **Acquire** a licensed source.
2. **Normalise** into a structured recipe schema.
3. **Validate** required fields, quantities, units, steps, allergens and provenance.
4. **Deduplicate** by content checksum and name.
5. **Split** train / validation / held-out test without leakage.
6. **Export SFT** chat examples.
7. **Train** LoRA on the base model.
8. **Checkpoint** every configured number of optimizer steps.
9. **Evaluate** held-out loss and task-level benchmarks.
10. **Compare** against the base model and the previous candidate.
11. **Register** as experimental, evaluated or rejected.
12. **Promote** only after human review, safety, latency, cost and approval gates.

## 3. Reproduce

```bash
python -m venv .venv-mmi
source .venv-mmi/bin/activate
pip install -r scripts/mmi/requirements-training.txt

python scripts/mmi/build_wikibooks_dataset.py
python scripts/mmi/train_lora.py \
  --model /path/to/qwen2.5-0.5b-instruct \
  --data data/mmi/training/sft.jsonl \
  --output data/mmi/models/qwen2.5-0.5b-food-lora \
  --max-steps 40 \
  --checkpoint-every 20
python scripts/mmi/eval_lora_loss.py
python scripts/mmi/run_transformers_benchmark.py
node scripts/mmi/build_manifest.mjs
```

### Resume

```bash
python scripts/mmi/train_lora.py \
  --model /path/to/qwen2.5-0.5b-instruct \
  --data data/mmi/training/sft.jsonl \
  --output data/mmi/models/qwen2.5-0.5b-food-lora-resumed \
  --max-steps 60 \
  --checkpoint-every 20 \
  --resume-from-checkpoint data/mmi/models/qwen2.5-0.5b-food-lora/checkpoint-20
```

The checkpoint contains the adapter, tokenizer and `training-state.json` (step and loss history). The current resume path restores the adapter and step/history; it does **not** restore optimizer momentum. Document that limitation in every resumed run.

## 4. Hardware

Existing run: 4 CPU threads, 15 GiB RAM, no GPU. A 7B run is not practical on this host. GPU training requires an approved budget and a separate environment.

## 5. Data rules

- Never train on user chats, pantry data, photos or allergy profiles.
- Never train on unvalidated parent output.
- Never train on data with unclear commercial rights.
- Keep the CC BY-SA 4.0 licence review open until legal approval.
- Keep held-out test data out of training and validation.

## 6. Current counts

- Candidate evaluation cases: **1,100** (100 adversarial).
- Human-verified evaluation cases: **0**.
- Approved models: **0**.
- Production routes: **0**.
- Training export eligible examples: **0** until human approval.

## 7. Promotion gate

A model is not promoted without:

- 1,000 human-verified cases;
- zero critical safety failures;
- passing regression and integration tests;
- p95 latency within budget;
- cost per request within budget;
- licence approval;
- reproducible checkpoint and evaluation report;
- explicit human approval.

See `docs/MMI_MODEL_REGISTRY.md` and `docs/MMI_PRODUCTION_READINESS.md`.
