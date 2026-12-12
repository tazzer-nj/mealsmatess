# MMI Kaggle GPU Enablement Report

Date: 2026-12-03
Branch: `feat/mmi-independent-ai`
Kernel: `ttmine/mmi-gpu-diagnostic` (version 3)

## Result

The Kaggle T4 x2 environment passes the pre-flight checks. Qwen2.5-7B fits on one T4 with 4-bit QLoRA. The float16 and bfloat16 matmul smoke tests both passed. No paid resources were started and no training was run.

- Environment verdict: `PASS`
- Single-GPU training ready: `yes`
- Multi-GPU DDP ready: `no`
- Training started: `no`
- Paid resources started: `0`
- Float16 smoke test: `ok`, checksum `-104.011`
- Bfloat16 smoke test: `ok`, checksum `-514.504`

## Hardware

| Item | Value |
| --- | --- |
| GPUs | 2 x Tesla T4 |
| VRAM per GPU | 15,360 MiB (14.56 GiB) total, about 14.46 GiB free |
| Compute capability | 7.5 |
| Driver | 580.178.04 |
| GPU interconnect | PCIe host bridge (`PHB`), no NVLink |
| Peer access | `False` (`peerAccess01: false`) |
| CPU | 4 vCPU |
| RAM | 31 GiB total, about 30 GiB available |
| `/kaggle/working` | 20 GB, about 20 GB free |
| Hugging Face cache | overlay filesystem, 8 TB total, 2.5 TB free |

## Software

| Package | Version |
| --- | --- |
| Python | 3.13.16 |
| PyTorch | 2.11.0+cu130 |
| CUDA | 13.0 |
| cuDNN | 9.27.0 |
| NCCL | 2.28.9 |
| Transformers | 5.20.2 to 5.27.1 depending on install step |
| PEFT | 0.21.2 to 0.22.0 |
| bitsandbytes | 0.51.0 |
| Accelerate | 1.16.0 |
| Datasets | 4.8.5 to 5.2.0 |
| TRL | 1.20.0 |
| SentencePiece | 0.2.3 |

`bitsandbytes` and `trl` were missing from the base image and installed by the diagnostic. The training import smoke test passed after installation.

## Model and memory fit

- Model: `Qwen/Qwen2.5-7B-Instruct`
- Hugging Face revision: `a09a35458c702b33eeacc393d103063234e8bc28`
- Weight download: about 14.19 GB
- Estimated 4-bit QLoRA footprint: 8.11 GB
- Usable VRAM per T4: about 14.4 GB
- Fit result: fits on one T4

The model cache lives on the overlay filesystem, so the 14.19 GB download does not consume the 20 GB `/kaggle/working` disk. A fresh session still downloads the weights again unless the cache is saved as a Kaggle Dataset.

## Dataset and tokenization

`data/mmi/training/sft.jsonl` contains 152 rows and 76 recipe groups.

| Split | Rows |
| --- | --- |
| Train | 122 |
| Validation | 6 |
| Test | 24 |
| Groups spanning splits | 0 |

Tokenization with the Qwen2.5 tokenizer at `max_length=1024`:

| Metric | Value |
| --- | --- |
| Minimum tokens | 74 |
| Median tokens | 223 |
| p95 tokens | 533 |
| Maximum tokens | 683 |
| Rows over 1024 | 0 |
| Rows truncated at 1024 | 0 |
| Prompt prefix mismatches | 0 |
| Assistant tokens fully masked after truncation | 0 |

The chat template is stable and no row loses its assistant target at 1024 tokens.

## Fixes made in this pass

1. The diagnostic called `torch.cuda.nccl.is_available()` without the required tensor argument. That raised a `TypeError` and hid all GPU details. The call now uses `torch.cuda.nccl.version()` and `torch.distributed.is_nccl_available()`.
2. The diagnostic cloned the default branch, which did not contain the MMI training scripts. It now clones `feat/mmi-independent-ai`.
3. `prepare_dataset_batches.py` hashed each row independently, so rows from the same recipe could land in different splits. It now groups by `recordId`, then `source.url`, then the `id` prefix. Existing split values are preserved. The rerun gives 122/6/24 with zero group leakage.
4. `train_qlora.py` now accepts `--dtype {auto,float16,bfloat16}` and `--device-map {auto,none}`. The training record now stores `dtype`, `deviceMap`, `gpuCount` and `gpu`.
5. `requirements-training.txt` now lists the GPU QLoRA dependencies instead of the stale CPU-only set.
6. The Kaggle and Colab notebooks now clone the feature branch that contains the MMI scripts.

## Checks that passed

- Diagnostic verdict `PASS` with no blockers.
- Float16 matmul smoke test passed with checksum `-104.011`.
- Bfloat16 matmul smoke test passed with checksum `-514.504`.
- `train_qlora.py --validate-only`: 122 train rows, 6 eval rows, LoRA r=16, alpha=32, max length 1024, batch size 1, gradient accumulation 8.
- `trainingImports`: PyTorch, Transformers, PEFT, Datasets, TRL and bitsandbytes imports succeeded.
- `check_environment.py`: pre-flight fit passed at 8.11 GB of 14.4 GB usable.
- `prepare_dataset_batches.py`: 152 accepted rows, 76 groups, 122/6/24 split, zero groups spanning splits.
- `run_tool_calling_eval.py --self-test`: passed.
- MMI pipeline unit tests: 41 passed.

Version 3 was executed in an interactive Kaggle session. The queued batch version of the same kernel was still waiting in Kaggle's GPU queue when this report was written.

## Remaining risks

1. `torch.cuda.is_bf16_supported()` and the bfloat16 matmul smoke test both pass on the T4, but Turing has no native bfloat16. Use `--dtype float16` for the first training run; it is the safer and faster path on this hardware.
2. `train_qlora.py` still uses `device_map="auto"`. That is a single-process layout, not DDP. The diagnostic reports `multiGpuReady: false`, `peerAccess01: false`, and no direct peer access. The second T4 stays idle. Multi-GPU training needs a `torchrun` launcher, `device_map=None`, and a per-device batch size plan before it can be called ready.
3. Transformers 5.x is newer than the version the MMI scripts were written against. The import test passes, but pin exact versions for a reproducible run.
4. The dataset is a 152-row pilot, not a production training set. It also has no cleared licence, so `promotionEligible` is `false`.
5. A fresh Kaggle session downloads about 14.19 GB of weights. Save the adapter and evaluation output, not the full model, and consider a Kaggle Dataset for the model cache.
6. `bitsandbytes` reports `CUDA_SPEC=None` while `Linear4bit` is present. The 4-bit path has not been exercised with a model load yet, so the first training run must watch for quantization errors.

## Exact next-stage commands

Run these in a Kaggle notebook with `GPU T4 x2` and internet enabled.

```bash
python -m pip install -q -U transformers peft bitsandbytes accelerate datasets trl sentencepiece

python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output /kaggle/working/mmi-artifacts/qlora-pilot \
  --dtype float16 \
  --device-map auto \
  --max-steps 40 \
  --save-steps 10 \
  --resume
```

Evaluate the adapter on the held-out test split:

```bash
python scripts/mmi/eval_lora_loss.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --adapter /kaggle/working/mmi-artifacts/qlora-pilot/adapter \
  --data data/mmi/training/sft.jsonl \
  --split test \
  --max-length 384 \
  --output /kaggle/working/mmi-artifacts/eval/test-loss.json
```

Check tool selection:

```bash
python scripts/mmi/run_tool_calling_eval.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --adapter /kaggle/working/mmi-artifacts/qlora-pilot/adapter \
  --cases data/mmi/tool-calling/cases.jsonl \
  --output /kaggle/working/mmi-artifacts/eval/tool-calling.json \
  --limit 20 \
  --load-in-4bit
```

Do not promote the adapter from this pilot. Promotion needs a cleared licence, human-reviewed evaluation, and a larger dataset.
