# MMI zero-cost GPU runbook

**Status:** free-compute development only. No paid GPU, hosting or subscription is approved or used.

**Primary environment:** Kaggle Notebooks.  
**Fallback:** Google Colab free tier.  
**Production serving:** must stay independent of both. Kaggle and Colab are temporary training environments.

---

## 1. What this adds

| File | Purpose |
| --- | --- |
| `scripts/mmi/zero_cost/check_environment.py` | Reports GPU name, VRAM, RAM, disk and library versions; estimates whether a model fits. |
| `scripts/mmi/zero_cost/prepare_dataset_batches.py` | Validates, deduplicates and deterministically shards SFT data. |
| `scripts/mmi/train_qlora.py` | Real 4-bit QLoRA training with checkpoints, JSONL loss log and resume. |
| `scripts/mmi/run_transformers_benchmark.py` | CPU/GPU benchmark with 4-bit loading, LoRA adapter, batching and resumable results. |
| `scripts/mmi/run_tool_calling_eval.py` | Capability/tool-selection evaluation with JSON validity and argument scoring. |
| `data/mmi/tool-calling/cases.jsonl` | 30 tool-selection cases across 14 capability families. |
| `notebooks/mmi_kaggle_zero_cost.ipynb` | Kaggle workflow. |
| `notebooks/mmi_colab_zero_cost.ipynb` | Colab workflow with optional Drive persistence. |
| `scripts/mmi/zero_cost/build_notebooks.py` | Regenerates both notebooks. |

The scripts do not install packages, start instances, open billing flows or read credentials. The notebooks only install Python packages into the free runtime.

---

## 2. First action: inspect the actual GPU

Run this before loading a model:

```bash
python scripts/mmi/zero_cost/check_environment.py \
  --model qwen2.5-7b --seq-length 1024 --batch-size 1 \
  --output artifacts/mmi/environment.json
```

The report includes:

- GPU name, total VRAM, free VRAM and compute capability.
- CPU count, total/available RAM and free disk.
- Installed `torch`, `transformers`, `peft`, `bitsandbytes`, `accelerate`, `datasets` and `trl`.
- A rough QLoRA fit estimate for the selected model.

The fit estimate is a pre-flight guard, not a guarantee. Confirm with one training step and watch VRAM.

### Approximate 4-bit QLoRA fit

| Model | Params | 16 GB T4/P100 | 24 GB L4 | 40 GB A100 |
| --- | ---: | --- | --- | --- |
| Qwen2.5-0.5B | 0.49B | Yes | Yes | Yes |
| Qwen2.5-1.5B | 1.54B | Yes | Yes | Yes |
| Qwen2.5-7B | 7.62B | Tight but usually feasible with batch 1, seq 1024, gradient checkpointing | Comfortable | Comfortable |
| Qwen2.5-14B | 14.7B | Not recommended | Tight | Feasible |
| Gemma 2 9B | 9B | Tight | Yes | Yes |
| Llama 3.1 8B | 8B | Tight | Yes | Yes |

If the report says the model does not fit, reduce `--max-length`, use a smaller model, or stop. Do not click a paid upgrade.

---

## 3. Kaggle workflow

1. Create a free Kaggle Notebook.
2. Set **Accelerator** to a free GPU option if one is available. Availability changes; do not assume a specific GPU.
3. Set **Internet** on if the notebook needs to clone the repository and download the model.
4. Upload `notebooks/mmi_kaggle_zero_cost.ipynb` or open it from the repository.
5. Run the environment-check cell and keep the JSON output.
6. Run the dataset, benchmark, tool-calling and QLoRA cells in order.
7. Use **Save Version** to persist `/kaggle/working`, then download `mmi-artifacts.zip` if needed.

Kaggle working directories are temporary between sessions. `/kaggle/working` persists only through a saved version or a downloaded artifact. Do not rely on `/kaggle/temp`.

---

## 4. Colab fallback

1. Open `notebooks/mmi_colab_zero_cost.ipynb` in Colab.
2. Choose a free GPU runtime. Do not choose a paid compute unit.
3. Mount Google Drive only if you want artifacts to survive a disconnect.
4. Run the environment check.
5. Run the same stages.

If Drive is not mounted, change the artifact paths to `/content/mmi-artifacts` and download the folder before the runtime ends.

---

## 5. Dataset batching

```bash
python scripts/mmi/zero_cost/prepare_dataset_batches.py \
  --input data/mmi/training/sft.jsonl \
  --output-dir artifacts/mmi/dataset-batches \
  --shard-size 500 --val-fraction 0.05 --test-fraction 0.05
```

The split is deterministic. Rerunning after a disconnect produces the same shards. Training checkpoints, not dataset shards, carry resume state.

The current repository has 152 SFT examples. That is a pilot, not the 100,000-example target. Do not describe a run on 152 examples as a production dataset.

---

## 6. Parent-model benchmark

Smoke test:

```bash
python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 10 --max-new-tokens 128 \
  --output artifacts/mmi/bench/base-smoke.json
```

Full candidate run:

```bash
python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 0 --max-new-tokens 256 --resume \
  --output artifacts/mmi/bench/base-full.json
```

Results are written to `output` and appended to `output.partial.jsonl`. Re-run with `--resume` after a disconnect. The summary records pass rate, p50/p95 latency, verification counts and hardware.

The 1,100 cases are **candidates**. They are not human-verified unless `verifiedBy` is non-empty. A high machine pass rate is not a promotion decision.

---

## 7. Tool-calling evaluation

```bash
python scripts/mmi/run_tool_calling_eval.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 30 --resume \
  --output artifacts/mmi/tool-calling/base.json
```

The model must return one JSON object with `capability`, `arguments` and `confidence`. The evaluator scores JSON validity, capability accuracy, argument accuracy and exact match. It does not execute tools and does not prove safety.

---

## 8. QLoRA feasibility and training

Validate first:

```bash
python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output artifacts/mmi/qlora/qwen2.5-7b-pilot \
  --max-length 1024 --batch-size 1 --grad-accum 8 \
  --max-steps 40 --save-steps 10 --validate-only
```

Real training:

```bash
python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output artifacts/mmi/qlora/qwen2.5-7b-pilot \
  --max-length 1024 --batch-size 1 --grad-accum 8 \
  --max-steps 40 --save-steps 10 --save-total-limit 2 --resume
```

The script writes:

- `checkpoint-*/` adapter checkpoints.
- `adapter/` final adapter.
- `training-log.jsonl` loss records.
- `training-run.json` configuration, hardware, metrics, licence flags and `promotionEligible: false`.

If the notebook disconnects, rerun the setup cells and use `--resume`. The script finds the latest checkpoint. Do not start a second training run in a new directory and call it a continuation.

---

## 9. Evaluate the adapter

```bash
python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --adapter artifacts/mmi/qlora/qwen2.5-7b-pilot/adapter \
  --load-in-4bit --device cuda --limit 50 --max-new-tokens 256 --resume \
  --output artifacts/mmi/bench/qlora-50.json
```

Compare against the same 50 cases from the base run. A model is not promoted unless:

- the training log and `training-run.json` exist;
- the adapter beats the base model on the held-out set;
- tool-calling JSON validity and capability accuracy are acceptable;
- human review covers the safety-critical cases;
- the data licence is cleared for the intended use.

---

## 10. Artifact layout

```text
artifacts/mmi/
  environment.json
  dataset-batches/
    manifest.json
    train-00000.jsonl
    validation-00000.jsonl
    test-00000.jsonl
  bench/
    base-smoke.json
    base-full.json
    qlora-50.json
  tool-calling/
    base.json
  qlora/
    qwen2.5-7b-pilot/
      checkpoint-10/
      checkpoint-20/
      adapter/
      training-log.jsonl
      training-run.json
```

Keep the environment report with the benchmark and training reports. Without it, the evidence is incomplete.

---

## 11. Free-tier limits and safety

- Free tiers change without notice. Check the current limit in the provider UI.
- Kaggle and Colab can disconnect or throttle. Save often and resume from checkpoints.
- Do not enter payment details, upgrade prompts or billing flows.
- Do not put API keys, Hugging Face tokens or account passwords in a notebook cell.
- If a model is gated, use the provider's normal access request flow. Do not paste a token into the repository.
- Do not use Kaggle or Colab as the production MMI serving endpoint.

---

## 12. Troubleshooting

| Symptom | Action |
| --- | --- |
| `CUDA out of memory` | Reduce `--max-length`, keep `--batch-size 1`, ensure gradient checkpointing, or use a smaller model. |
| `bitsandbytes` import fails | Reinstall only `bitsandbytes` in the notebook; do not reinstall torch unless the provider image is broken. |
| Model download fails | Check internet is enabled and the model is not gated. Do not paste a token into the notebook. |
| Notebook disconnected | Rerun setup, then rerun the command with `--resume`. |
| `checkpoint-*` not found | Training did not reach `--save-steps`. Lower `--save-steps`. |
| Benchmark partial file has a broken last line | The loader ignores invalid JSONL lines; rerun with `--resume`. |
| Tool JSON invalid | Record the failure. Do not add a parser that hides it. The model must learn the format. |

---

## 13. What is not claimed

This runbook does not claim that:

- a model has been trained;
- an adapter is better than the baseline;
- a model is production-approved;
- the 100,000-example dataset exists;
- the data licence is cleared;
- free compute is suitable for production serving.

Those claims require the logs, evaluation reports and human review described above.
