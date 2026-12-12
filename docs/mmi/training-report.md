# Experimental pilot LoRA training report

**Date:** 2026-12-03
**Status:** experimental, not production-approved
**Cost:** R0, local CPU only

## Data

- Source: `data/mmi/validated/pilot-100-accepted.jsonl`
- Records/examples: 35 accepted original generated recipes
- Split: 31 train / 3 validation / 1 test
- Human verification: **0**
- Training eligibility: **false**
- Licence: original generated content; machine-reviewed only

The SFT file is `data/mmi/training/pilot-100-sft.jsonl`. It is explicitly marked `experimental_only: true`, `training_eligible: false` and `human_verified: false`.

## Run

| Setting | Value |
|---|---|
| Base model | `Qwen/Qwen2.5-0.5B-Instruct` |
| Adapter | `data/mmi/models/qwen2.5-0.5b-pilot-lora` |
| LoRA | r=8, alpha=16, dropout=0.05, q/k/v/o projections |
| Steps | 30 |
| Max length | 384 |
| Batch / grad accumulation | 1 / 2 |
| Learning rate | 2e-4 |
| Hardware | 4 CPU threads, no GPU |
| Elapsed | 272.1 s |
| Final training loss | 0.4272 |
| Adapter size | 4.2 MB |

## Held-out loss

| Split | Examples | Base loss | LoRA loss | Base perplexity | LoRA perplexity |
|---|---:|---:|---:|---:|---:|
| Validation | 3 | 1.2682 | 0.9313 | 3.5546 | 2.5377 |
| Test | 1 | 1.3784 | 0.8316 | 3.9686 | 2.2970 |

The loss falls, but the held-out sets are tiny. Loss alone is not evidence of useful cooking knowledge.

## Benchmark

12 non-human-verified candidates, 64 generated tokens, CPU:

| Metric | Base | Pilot LoRA |
|---|---:|---:|
| Passed | 9/12 | 9/12 |
| Pass rate | 75% | 75% |
| Mean latency | 9721.5 ms | 7525.7 ms |
| p95 latency | 10143 ms | 10210 ms |

Both models fail the same three candidates: missing expected Bobotie ingredients, and two wrong cuisine answers. A sample LoRA output for Cape Malay Bobotie invented ingredients and misattributed the cuisine to Indonesia. The adapter did **not** improve benchmark pass rate.

## Decision

- Do **not** promote this adapter.
- Do **not** replace the production fallback.
- Do **not** describe this run as human-verified or production-ready.
- The next useful step is human-verified data and a retrieval/evaluation design, not more steps on 35 machine-reviewed recipes.

Artifacts:

- `data/mmi/models/qwen2.5-0.5b-pilot-lora/training-run.json`
- `data/mmi/results/loss-pilot-base-validation.json`
- `data/mmi/results/loss-pilot-lora-validation.json`
- `data/mmi/results/loss-pilot-base-test.json`
- `data/mmi/results/loss-pilot-lora-test.json`
- `data/mmi/results/pilot-base-64tok-cpu.json`
- `data/mmi/results/pilot-lora-64tok-cpu.json`

## Later GPU run

The Phase 3 Kaggle T4 QLoRA run is separate from this CPU pilot. It used Qwen2.5-7B-Instruct, 40 steps and 122 train rows. Test loss fell from 2.4334 to 1.3895. It is still experimental and not promotion eligible. See `docs/mmi/phase3-qlora-report.md` and `data/mmi/results/phase3-kaggle-7b-qlora.json`.
