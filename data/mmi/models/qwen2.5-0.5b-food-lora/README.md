# Qwen2.5-0.5B food LoRA (experimental)

This is a small, real CPU-trained LoRA adapter for the MealMate Intelligence (MMI)
zero-budget experiment. It is **not a production model** and must not receive live
traffic.

## Base model

- `Qwen/Qwen2.5-0.5B-Instruct` (Apache-2.0).
- LoRA r=8, alpha=16, dropout=0.05, q/k/v/o projections.
- 1,081,344 trainable parameters (0.22% of the base model).

## Training

- Data: 122 examples from 61 Wikibooks Cookbook recipes (CC BY-SA 4.0).
- 40 optimizer steps, batch 1, gradient accumulation 2, 384-token maximum.
- 4 CPU threads, no GPU, 432 seconds, final training loss 0.9845.
- Adapter SHA-256: `f338a9b1eebfeb01145df9676b5fa42fb31e137abf870d287f0f4c600e5624ec`.
- Full run log: `training-run.json`.

## Measured evaluation

| Metric | Base | Adapter |
|---|---:|---:|
| Held-out test loss (24 examples) | 2.1737 | 1.9196 |
| Held-out perplexity | 8.79 | 6.82 |
| 12-case smoke, 140 tokens | 12/12 | 12/12 |
| 12-case smoke, 48 tokens | 12/12 | 11/12 |

The 48-token adapter failure is truncation, not a factual improvement. The evaluation
cases are machine-generated candidates and are **not human-verified**.

## Intended use

Research only: reproduce the local training/evaluation pipeline, compare CPU model
sizes, and prepare the promotion gate. Do not use for allergy, nutrition, medical or
food-safety decisions.

## Limitations

- CC BY-SA training text creates attribution/share-alike obligations; legal review is
  required before commercial distribution.
- No human-verified evaluation, safety review, hosted baseline or production load test.
- Small base model; it can hallucinate ingredients and quantities.
- Training data is English Wikibooks text and is not representative of all MealMate
  cuisines or South African food composition data.

## Reproduce

```bash
python scripts/mmi/build_wikibooks_dataset.py
python scripts/mmi/train_lora.py \
  --model /path/to/Qwen2.5-0.5B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output data/mmi/models/qwen2.5-0.5b-food-lora \
  --max-steps 40 --max-length 384 --grad-accum 2
python scripts/mmi/eval_lora_loss.py \
  --model /path/to/Qwen2.5-0.5B-Instruct \
  --adapter data/mmi/models/qwen2.5-0.5b-food-lora \
  --output data/mmi/results/loss-qwen2.5-0.5b-food-lora-test.json
```
