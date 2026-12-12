# Phase 3 QLoRA report — Kaggle T4 pilot

**Date:** 2026-12-12
**Notebook:** https://www.kaggle.com/code/ttmine/mmi-phase-3-training
**Run:** `381798809` (interactive), T4 GPU
**Status:** experimental; **not** promotion eligible

## Run configuration

| Setting                   | Value                                                              |
| ------------------------- | ------------------------------------------------------------------ |
| Base model                | `Qwen/Qwen2.5-7B-Instruct`                                         |
| Base revision             | `a09a35458c702b33eeacc393d103063234e8bc28`                         |
| Adapter                   | `/kaggle/working/mmi-artifacts/qlora-pilot/adapter`                |
| Training data             | `data/mmi/training/sft.jsonl`                                      |
| Data SHA-256              | `0f29ec5903a93efe0fa9c3705dd4742f188bd84a1ff6ab10ea068c9869c911f0` |
| Train / eval rows         | 122 / 6                                                            |
| Steps                     | 40                                                                 |
| Max length                | 1024                                                               |
| Batch / grad accumulation | 1 / 8                                                              |
| Learning rate             | 2e-4                                                               |
| LoRA                      | r=16, alpha=32, dropout=0.05                                       |
| Quantisation              | 4-bit NF4, float16 compute                                         |
| Hardware                  | 1× Tesla T4, 14.56 GB VRAM                                         |
| Elapsed                   | 445.7 s                                                            |

## Training result

| Metric        |   Value |
| ------------- | ------: |
| Train loss    |  1.2905 |
| Eval loss     |  1.6094 |
| Epoch         |    2.52 |
| Train runtime | 420.8 s |
| Eval runtime  |   2.9 s |

## Held-out test loss

24 test examples, 4-bit base model vs the same base with the adapter:

| Model                    |   Mean loss | Perplexity |
| ------------------------ | ----------: | ---------: |
| Base Qwen2.5-7B-Instruct |      2.4334 |    11.3978 |
| Base + Phase 3 adapter   |  **1.3895** |  **4.013** |
| Delta                    | **-1.0439** |          — |

The adapter reduces held-out loss by about 43%. This is evidence that the adapter learned the training distribution. It is **not** evidence of factual accuracy, cooking safety, or production quality. The test set is 24 machine-checked examples, and no human has verified the training or test data.

## Tool-calling evaluation

The first run stopped after three cases. The model returned a shopping-list argument as a list of objects:

```json
{ "ingredients": [{ "name": "flour" }, { "item": "salt" }, { "name": "eggs" }] }
```

`compare_contains()` assumed every list item was a string and called `" ".join(got)`, which raised:

```text
TypeError: sequence item 0: expected str instance, dict found
```

The evaluator now flattens nested dicts and lists to text before comparing. It also catches per-case failures, records them as failed results, continues the run, and still writes the final summary. The fixed evaluator was rerun on the same T4 session for both models.

| Metric             |         Base |    Adapter |
| ------------------ | -----------: | ---------: |
| Exact pass         |   6/10 (60%) | 5/10 (50%) |
| JSON valid         | 10/10 (100%) | 8/10 (80%) |
| Capability correct |   9/10 (90%) | 8/10 (80%) |
| Arguments correct  |   6/10 (60%) | 5/10 (50%) |
| Runtime errors     |            0 |          0 |

The adapter improved held-out loss but **did not improve tool-calling**. It is one case worse on exact match and two cases worse on JSON validity. The base model is the better tool router. The adapter is not approved for tool routing or production use.

## Integration changes

- Added the run to `src/lib/mmi/registry.ts` and `data/mmi/models/registry.json` as `qwen2.5-7b-food-qlora`, status `evaluating`.
- Added the machine-readable run record at `data/mmi/results/phase3-kaggle-7b-qlora.json`.
- No production route was changed. No model was approved. No inference endpoint was configured.
- The existing provider chain remains the production fallback.

## Remaining work

1. Keep the base model for tool routing until an adapter beats it on the full corpus.
2. Add a real, authenticated inference endpoint for any candidate model.
3. Run the 1,100-case candidate corpus against base and adapter.
4. Complete CC BY-SA licence review.
5. Complete human review of training and evaluation data.
6. Measure latency and concurrency on the target GPU before any promotion decision.
7. Expand and clean the SFT data before retraining; the current adapter overfits the small distribution.

## Artifacts

- `/kaggle/working/mmi-artifacts/phase3/phase3-training.json`
- `/kaggle/working/mmi-artifacts/phase3/phase3-comparison.json`
- `/kaggle/working/mmi-artifacts/phase3/phase3-manifest.json`
- `/kaggle/working/mmi-artifacts/phase3/phase3-smoke.json`
- `/kaggle/working/mmi-artifacts/phase3/phase3-training.log`
- `/kaggle/working/mmi-artifacts/qlora-pilot/adapter`

The adapter is not committed to Git. It is 776 MB-class output and belongs in model storage, not the application repository.
