#!/usr/bin/env python3
"""Kaggle GPU diagnostic for MMI. Does not train or promote a model."""

from __future__ import annotations

import json
import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path

MODEL_ID = "Qwen/Qwen2.5-7B-Instruct"
REPO_URL = "https://github.com/tazzer-nj/mealsmatess.git"
REPO_BRANCH = "feat/mmi-independent-ai"
WORK = Path("/kaggle/working")
REPO = WORK / "mealsmatess"
OUT = WORK / "mmi-diagnostics"
OUT.mkdir(parents=True, exist_ok=True)


def run(command: str, timeout: int = 900) -> dict:
    started = time.time()
    try:
        completed = subprocess.run(
            command,
            shell=True,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return {
            "command": command,
            "returncode": completed.returncode,
            "stdout": completed.stdout[-12000:],
            "stderr": completed.stderr[-4000:],
            "seconds": round(time.time() - started, 1),
        }
    except Exception as error:
        return {
            "command": command,
            "returncode": None,
            "stdout": "",
            "stderr": f"{type(error).__name__}: {error}",
            "seconds": round(time.time() - started, 1),
        }


def package_version(name: str) -> str | None:
    try:
        module = __import__(name)
        return str(getattr(module, "__version__", "installed"))
    except Exception as error:
        return f"ERROR:{type(error).__name__}"


def main() -> None:
    report: dict = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "model": MODEL_ID,
        "paidResourcesStarted": 0,
        "trainingStarted": False,
    }

    report["system"] = {
        "platform": platform.platform(),
        "python": sys.version.split()[0],
        "cpuCount": os.cpu_count(),
        "cwd": str(Path.cwd()),
        "hostname": platform.node(),
    }
    report["disk"] = run("df -h /kaggle/working /root/.cache 2>&1")
    report["memory"] = run("free -h 2>&1")
    report["nvidiaSmi"] = run("nvidia-smi -L 2>&1; nvidia-smi --query-gpu=index,name,memory.total,memory.free,driver_version,compute_cap --format=csv,noheader,nounits 2>&1")
    report["nvidiaTopology"] = run("nvidia-smi topo -m 2>&1")
    report["env"] = {
        key: os.environ.get(key)
        for key in ("CUDA_VISIBLE_DEVICES", "HF_HOME", "TRANSFORMERS_CACHE", "PYTORCH_CUDA_ALLOC_CONF")
        if os.environ.get(key)
    }

    report["packagesBeforeInstall"] = {
        name: package_version(name)
        for name in ("torch", "transformers", "peft", "bitsandbytes", "accelerate", "datasets", "trl", "sentencepiece", "huggingface_hub")
    }
    report["pipInstall"] = run(
        "python -m pip install -q -U transformers peft bitsandbytes accelerate datasets trl sentencepiece",
        timeout=1200,
    )
    report["packagesAfterInstall"] = {
        name: package_version(name)
        for name in ("torch", "transformers", "peft", "bitsandbytes", "accelerate", "datasets", "trl", "sentencepiece", "huggingface_hub")
    }

    try:
        import torch

        torch_info: dict = {
            "version": torch.__version__,
            "cudaAvailable": torch.cuda.is_available(),
            "cudaVersion": torch.version.cuda,
            "cudnnVersion": torch.backends.cudnn.version() if torch.backends.cudnn.is_available() else None,
            "ncclVersion": str(torch.cuda.nccl.version()) if torch.cuda.is_available() else None,
            "bf16Supported": bool(torch.cuda.is_bf16_supported()) if torch.cuda.is_available() else False,
            "deviceCount": torch.cuda.device_count() if torch.cuda.is_available() else 0,
            "devices": [],
            "distributedAvailable": torch.distributed.is_available(),
            "ncclAvailable": torch.distributed.is_nccl_available() if torch.distributed.is_available() else False,
            "archList": torch.cuda.get_arch_list() if torch.cuda.is_available() else [],
        }
        if torch.cuda.is_available():
            for index in range(torch.cuda.device_count()):
                props = torch.cuda.get_device_properties(index)
                free, total = torch.cuda.mem_get_info(index)
                device = {
                    "index": index,
                    "name": props.name,
                    "totalGb": round(total / 1024**3, 2),
                    "freeGb": round(free / 1024**3, 2),
                    "computeCapability": f"{props.major}.{props.minor}",
                    "multiProcessorCount": props.multi_processor_count,
                }
                try:
                    device["peerAccessTo0"] = bool(torch.cuda.can_device_access_peer(index, 0))
                except Exception as error:
                    device["peerAccessTo0"] = f"ERROR:{type(error).__name__}"
                torch_info["devices"].append(device)
            if torch.cuda.device_count() >= 2:
                try:
                    torch_info["peerAccess01"] = bool(torch.cuda.can_device_access_peer(0, 1))
                except Exception as error:
                    torch_info["peerAccess01"] = f"ERROR:{type(error).__name__}"
        report["torch"] = torch_info
    except Exception as error:
        report["torch"] = {"error": f"{type(error).__name__}: {error}"}

    numerics: dict = {}
    try:
        import torch

        if torch.cuda.is_available():
            for dtype_name in ("float16", "bfloat16"):
                try:
                    dtype = getattr(torch, dtype_name)
                    left = torch.randn(128, 128, device="cuda", dtype=dtype)
                    result = left @ left
                    torch.cuda.synchronize()
                    numerics[dtype_name] = {
                        "ok": True,
                        "checksum": round(float(result.float().sum().item()), 3),
                    }
                except Exception as error:
                    numerics[dtype_name] = {
                        "ok": False,
                        "error": f"{type(error).__name__}: {error}",
                    }
    except Exception as error:
        numerics["error"] = f"{type(error).__name__}: {error}"
    report["numericsSmoke"] = numerics

    try:
        import bitsandbytes as bnb

        report["bitsandbytes"] = {
            "version": getattr(bnb, "__version__", "installed"),
            "cudaSpec": str(getattr(bnb, "CUDA_SPEC", None)),
            "has4bit": hasattr(bnb.nn, "Linear4bit"),
        }
    except Exception as error:
        report["bitsandbytes"] = {"error": f"{type(error).__name__}: {error}"}

    report["accelerateEnv"] = run("accelerate env 2>&1 || true")
    report["distributedEnv"] = run("env | grep -E '^(RANK|LOCAL_RANK|WORLD_SIZE|MASTER_ADDR|MASTER_PORT)=' || true")
    report["repoClone"] = run(
        f"rm -rf {REPO} && git clone --depth 1 --branch {REPO_BRANCH} {REPO_URL} {REPO} 2>&1",
        timeout=300,
    )
    if REPO.exists():
        os.chdir(REPO)
        report["repoCommit"] = run("git log -1 --oneline 2>&1")
        report["requirements"] = run("cat scripts/mmi/requirements-training.txt 2>&1")
        report["trainerStaticChecks"] = run(
            "grep -nE 'device_map|torchrun|accelerate|local_rank|ddp|distributed|per_device_train_batch_size|gradient_accumulation|dtype' scripts/mmi/train_qlora.py 2>&1"
        )
        report["trainingImports"] = run(
            "python - <<'PY'\n"
            "import torch\n"
            "from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, DataCollatorForSeq2Seq, Trainer, TrainingArguments\n"
            "from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training\n"
            "from datasets import Dataset\n"
            "print({'torch': torch.__version__, 'imports': 'ok'})\n"
            "PY"
        )
        report["validateOnly"] = run(
            "python scripts/mmi/train_qlora.py --model Qwen/Qwen2.5-7B-Instruct --data data/mmi/training/sft.jsonl --output /kaggle/working/mmi-diagnostics/qlora-validate --validate-only 2>&1"
        )
        report["checkEnvironment"] = run(
            "python scripts/mmi/zero_cost/check_environment.py --model qwen2.5-7b --seq-length 1024 --batch-size 1 --output /kaggle/working/mmi-diagnostics/environment.json 2>&1"
        )

    model_info: dict = {}
    try:
        from huggingface_hub import HfApi

        info = HfApi().model_info(MODEL_ID, files_metadata=True)
        siblings = []
        total_bytes = 0
        for sibling in info.siblings or []:
            size = sibling.size or 0
            if sibling.rfilename.endswith((".safetensors", ".bin")):
                total_bytes += size
            siblings.append({"name": sibling.rfilename, "size": size})
        model_info["downloadWeightsGb"] = round(total_bytes / 1024**3, 2)
        model_info["files"] = sorted(siblings, key=lambda item: item["size"], reverse=True)[:12]
        model_info["sha"] = info.sha
    except Exception as error:
        model_info["error"] = f"{type(error).__name__}: {error}"

    try:
        from transformers import AutoConfig, AutoTokenizer

        config = AutoConfig.from_pretrained(MODEL_ID)
        model_info["config"] = {
            "architectures": config.architectures,
            "hiddenSize": config.hidden_size,
            "layers": config.num_hidden_layers,
            "attentionHeads": config.num_attention_heads,
            "keyValueHeads": getattr(config, "num_key_value_heads", None),
            "intermediateSize": config.intermediate_size,
            "vocabSize": config.vocab_size,
            "maxPositionEmbeddings": config.max_position_embeddings,
            "torchDtype": str(getattr(config, "torch_dtype", None)),
            "tieWordEmbeddings": getattr(config, "tie_word_embeddings", None),
        }
        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        if tokenizer.pad_token_id is None:
            tokenizer.pad_token = tokenizer.eos_token
        sample_messages = [
            {"role": "system", "content": "You are Mia."},
            {"role": "user", "content": "How do I store cooked rice?"},
            {"role": "assistant", "content": "Cool it within two hours and refrigerate at 5 C or below."},
        ]
        prompt_text = tokenizer.apply_chat_template(sample_messages[:-1], tokenize=False, add_generation_prompt=True)
        full_text = tokenizer.apply_chat_template(sample_messages, tokenize=False, add_generation_prompt=False)
        model_info["chatTemplate"] = {
            "promptText": prompt_text[-300:],
            "fullText": full_text[-300:],
            "promptIsPrefix": full_text.startswith(prompt_text),
        }

        if (REPO / "data/mmi/training/sft.jsonl").exists():
            rows = [json.loads(line) for line in (REPO / "data/mmi/training/sft.jsonl").read_text().splitlines() if line.strip()]
            lengths = []
            prompt_mismatch = 0
            truncated = 0
            assistant_masked_after_truncation = 0
            for row in rows:
                messages = row["messages"]
                prompt_ids = tokenizer(
                    tokenizer.apply_chat_template(messages[:-1], tokenize=False, add_generation_prompt=True),
                    add_special_tokens=False,
                )["input_ids"]
                encoded = tokenizer(
                    tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=False),
                    add_special_tokens=False,
                    truncation=True,
                    max_length=1024,
                )["input_ids"]
                lengths.append(len(encoded))
                if not encoded[: len(prompt_ids)] == prompt_ids:
                    prompt_mismatch += 1
                if len(encoded) >= 1024:
                    truncated += 1
                if len(prompt_ids) >= len(encoded):
                    assistant_masked_after_truncation += 1
            ordered = sorted(lengths)
            model_info["tokenization"] = {
                "rows": len(rows),
                "min": ordered[0],
                "p50": ordered[len(ordered) // 2],
                "p95": ordered[int(len(ordered) * 0.95) - 1],
                "max": ordered[-1],
                "over1024": sum(1 for value in lengths if value > 1024),
                "truncatedAt1024": truncated,
                "promptPrefixMismatch": prompt_mismatch,
                "assistantMaskedAfterTruncation": assistant_masked_after_truncation,
            }
    except Exception as error:
        model_info["tokenizerError"] = f"{type(error).__name__}: {error}"

    report["model"] = model_info

    dataset: dict = {}
    if (REPO / "data/mmi/training/sft.jsonl").exists():
        import collections

        rows = [json.loads(line) for line in (REPO / "data/mmi/training/sft.jsonl").read_text().splitlines() if line.strip()]
        groups = collections.defaultdict(set)
        for row in rows:
            groups[str(row.get("recordId") or row.get("source") or row["id"])].add(row.get("split"))
        dataset["rows"] = len(rows)
        dataset["splits"] = dict(collections.Counter(row.get("split") for row in rows))
        dataset["groups"] = len(groups)
        dataset["groupsSpanningSplits"] = sum(1 for value in groups.values() if len(value) > 1)
        report["dataset"] = dataset
        report["batchingAudit"] = run(
            "rm -rf /kaggle/working/mmi-diagnostics/batches && "
            "python scripts/mmi/zero_cost/prepare_dataset_batches.py --input data/mmi/training/sft.jsonl --output-dir /kaggle/working/mmi-diagnostics/batches --shard-size 500 2>&1"
        )
        try:
            manifest = json.loads((OUT / "batches/manifest.json").read_text())
            shard_groups = collections.defaultdict(set)
            for shard in manifest["shards"]:
                for line in Path(shard["path"]).read_text().splitlines():
                    if line.strip():
                        row = json.loads(line)
                        shard_groups[str(row.get("recordId") or row.get("source") or row["id"])].add(shard["split"])
            dataset["batchCounts"] = manifest["counts"]
            dataset["batchGroupsSpanningSplits"] = sum(1 for value in shard_groups.values() if len(value) > 1)
        except Exception as error:
            dataset["batchAuditError"] = f"{type(error).__name__}: {error}"

    params_b = 7.62
    weights_gb = round(params_b * 0.55, 2)
    lora_gb = 2.2
    activation_gb = round(1 * 1024 * params_b * 0.00022, 2)
    total_gb = round(weights_gb + lora_gb + activation_gb, 2)
    report["fitEstimate"] = {
        "paramsB": params_b,
        "weights4bitGb": weights_gb,
        "loraOptimizerBuffersGb": lora_gb,
        "activationGbSeq1024Batch1Checkpointed": activation_gb,
        "estimatedTotalGb": total_gb,
        "perT4UsableGb": 14.4,
        "fitsOneT4": total_gb <= 14.4,
        "fitsTwoT4": total_gb <= 28.8,
    }

    blockers = []
    warnings = []
    torch_report = report.get("torch", {})
    if not torch_report.get("cudaAvailable"):
        blockers.append("CUDA is not available")
    if torch_report.get("deviceCount", 0) < 1:
        blockers.append("No CUDA device detected")
    if "error" in report.get("bitsandbytes", {}):
        blockers.append("bitsandbytes failed to import")
    if not report.get("bitsandbytes", {}).get("has4bit"):
        blockers.append("bitsandbytes does not expose 4-bit linear layers")
    numerics = report.get("numericsSmoke", {})
    if numerics.get("float16", {}).get("ok") is not True:
        blockers.append("float16 GPU matmul smoke test failed")
    if numerics.get("bfloat16", {}).get("ok") is not True:
        warnings.append("bfloat16 GPU matmul smoke test failed; force float16 training")
    if report.get("trainingImports", {}).get("returncode") != 0:
        blockers.append("Training dependency imports failed")
    if report.get("validateOnly", {}).get("returncode") != 0:
        blockers.append("train_qlora.py --validate-only failed")
    if report.get("checkEnvironment", {}).get("returncode") != 0:
        blockers.append("check_environment.py failed")
    if report.get("batchingAudit", {}).get("returncode") != 0:
        blockers.append("prepare_dataset_batches.py failed")
    tokenization = report.get("model", {}).get("tokenization", {})
    if tokenization.get("assistantMaskedAfterTruncation", 0) > 0:
        blockers.append("Truncation can remove all assistant tokens for some rows")
    if tokenization.get("promptPrefixMismatch", 0) > 0:
        blockers.append("Chat prompt is not a prefix of the full training text")
    if dataset.get("groupsSpanningSplits", 0) > 0:
        blockers.append("Existing dataset splits leak recipe groups")
    if dataset.get("batchGroupsSpanningSplits", 0) > 0:
        blockers.append("prepare_dataset_batches.py re-splits and leaks recipe groups")
    if not report.get("trainerStaticChecks", {}).get("stdout", "").strip():
        blockers.append("Could not inspect train_qlora.py static training configuration")
    if "device_map=\"auto\"" in report.get("trainerStaticChecks", {}).get("stdout", ""):
        warnings.append("train_qlora.py uses device_map='auto'; this is not a DDP configuration")
    if torch_report.get("deviceCount", 0) >= 2 and not torch_report.get("peerAccess01"):
        warnings.append("No direct peer access between the two T4s; NCCL will traverse PCIe host bridge")
    if torch_report.get("bf16Supported") is False:
        warnings.append("T4 does not support bfloat16; training must use float16")
    if report.get("model", {}).get("downloadWeightsGb", 0) > 0:
        warnings.append(
            f"Qwen2.5-7B weights download is about {report['model']['downloadWeightsGb']} GB; "
            "first load needs a long download and a persistent cache"
        )
    if str(report.get("packagesAfterInstall", {}).get("transformers", "")).startswith("5."):
        warnings.append("transformers 5.x is newer than the version the MMI code was written against; pin it for reproducibility")
    requirements_stdout = report.get("requirements", {}).get("stdout", "")
    if not all(name in requirements_stdout for name in ("bitsandbytes", "accelerate", "datasets", "trl")):
        warnings.append("requirements-training.txt omits GPU training dependencies")
    report["warnings"] = warnings
    report["blockers"] = blockers
    report["verdict"] = "PASS" if not blockers else "BLOCKED"
    report["trainingReady"] = not blockers
    report["multiGpuReady"] = not blockers and "torchrun" in report.get("trainerStaticChecks", {}).get("stdout", "")

    (OUT / "diagnostic.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({
        "verdict": report["verdict"],
        "trainingReady": report["trainingReady"],
        "multiGpuReady": report["multiGpuReady"],
        "blockers": blockers,
        "warnings": warnings,
        "numericsSmoke": report.get("numericsSmoke"),
        "torch": report.get("torch"),
        "bitsandbytes": report.get("bitsandbytes"),
        "model": report.get("model"),
        "dataset": report.get("dataset"),
        "fitEstimate": report.get("fitEstimate"),
        "output": str(OUT / "diagnostic.json"),
    }, indent=2))


if __name__ == "__main__":
    main()
