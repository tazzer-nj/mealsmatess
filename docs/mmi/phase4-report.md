# Phase 4 report — model research, training and backtesting

Status: **experimental**. No model is approved.

## Model research

| Model | Licence | Hardware | Status |
|---|---|---|---|
| Qwen2.5-0.5B-Instruct | Apache-2.0 | CPU, 4 threads | evaluating |
| Qwen2.5-0.5B historical LoRA | Apache-2.0 + CC BY-SA training text | CPU | experimental |
| Qwen2.5-0.5B pilot LoRA | Apache-2.0 + original generated data | CPU | experimental |
| Qwen2.5-1.5B-Instruct | Apache-2.0 | CPU possible; 4-8 GB RAM | candidate, not downloaded |
| Phi-3.5-mini | MIT | CPU/small GPU | candidate, not downloaded |
| Gemma 2 9B | Gemma Terms | 24 GB+ GPU | candidate, not downloaded |

Registry: `data/mmi/models/registry.json`. `approved` is empty. The existing provider fallback remains in production.

## Training

- Historical run: 40 steps, 122 examples, final loss 0.9845.
- Pilot run: 30 steps, 31 train examples, final loss 0.4272, 272.1 s on CPU.
- Pilot held-out loss: validation 1.2682 → 0.9313; test 1.3784 → 0.8316.
- Adapter: `data/mmi/models/qwen2.5-0.5b-pilot-lora` (4.2 MB).
- Dataset and run metadata are explicitly marked experimental and not human-verified.

## Backtesting

Same 12 machine-generated cases:

| System | Pass rate | Mean latency |
|---|---:|---:|
| Base Qwen2.5-0.5B | 75% | 9721.5 ms |
| Existing LoRA | 50% | 9137 ms |
| Pilot LoRA | 75% | 7525.7 ms |
| Retrieval-enhanced MMI | **91.7%** | **0.89 ms** |

The pilot LoRA did not improve pass rate. A sampled output invented ingredients and gave a wrong cuisine answer. It is **not promoted**.

## Gate

| Criterion | Status |
|---|---|
| Training reproducible | PASS for the 30-step script and recorded metadata |
| Evaluation held out | PARTIAL: 3 validation and 1 test example, too small for promotion |
| Benchmark reports exist | PASS |
| Candidate outputs inspected | PASS; factual errors found |
| No critical safety regression | PASS for retrieval; generative model not promoted |
| Model registry accurate | PASS, 0 approved |
| Production fallback available | PASS, unchanged |

## Limitations

- 35 training examples are too few.
- No human-verified training data.
- No 1.5B model download or benchmark.
- CPU latency is not production-suitable for interactive generation.
- More training on this dataset is not recommended.
