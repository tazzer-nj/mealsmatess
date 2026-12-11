#!/usr/bin/env python3
"""Inspect a free notebook GPU before loading a model.

This script never installs packages, starts instances or opens a billing flow.
It reports the actual GPU, VRAM, RAM, disk and installed ML libraries, then
prints a rough fit estimate. The estimate is a pre-flight check, not a promise:
always confirm with a short smoke run before a long training job.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

# Rough 4-bit QLoRA budgets. Weights are the dominant term; activations depend
# on sequence length and batch size and are deliberately rounded up.
MODEL_PROFILES = {
    "qwen2.5-0.5b": {"params_b": 0.49, "qlora_overhead_gb": 0.8},
    "qwen2.5-1.5b": {"params_b": 1.54, "qlora_overhead_gb": 1.0},
    "qwen2.5-3b": {"params_b": 3.09, "qlora_overhead_gb": 1.4},
    "qwen2.5-7b": {"params_b": 7.62, "qlora_overhead_gb": 2.2},
    "qwen2.5-14b": {"params_b": 14.7, "qlora_overhead_gb": 3.2},
    "gemma-2-9b": {"params_b": 9.0, "qlora_overhead_gb": 2.6},
    "llama-3.1-8b": {"params_b": 8.0, "qlora_overhead_gb": 2.4},
}


def package_version(name: str) -> str | None:
    if importlib.util.find_spec(name) is None:
        return None
    try:
        module = __import__(name)
        return str(getattr(module, "__version__", "installed"))
    except Exception as error:  # pragma: no cover - environment dependent
        return f"installed (version check failed: {type(error).__name__})"


def read_meminfo() -> dict[str, int]:
    values: dict[str, int] = {}
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            key, raw = line.split(":", 1)
            values[key] = int(raw.strip().split()[0]) * 1024
    except Exception:
        return values
    return values


def nvidia_smi() -> list[dict[str, object]]:
    try:
        completed = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total,memory.free,driver_version",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except Exception:
        return []
    if completed.returncode != 0:
        return []
    gpus = []
    for line in completed.stdout.splitlines():
        parts = [part.strip() for part in line.split(",")]
        if len(parts) < 4:
            continue
        gpus.append(
            {
                "name": parts[0],
                "total_mb": int(float(parts[1])),
                "free_mb": int(float(parts[2])),
                "driver": parts[3],
            }
        )
    return gpus


def torch_info() -> dict[str, object]:
    if importlib.util.find_spec("torch") is None:
        return {"installed": False}
    try:
        import torch

        info: dict[str, object] = {
            "installed": True,
            "version": torch.__version__,
            "cuda_available": bool(torch.cuda.is_available()),
            "cuda_version": torch.version.cuda,
            "device_count": torch.cuda.device_count() if torch.cuda.is_available() else 0,
            "devices": [],
        }
        if torch.cuda.is_available():
            for index in range(torch.cuda.device_count()):
                props = torch.cuda.get_device_properties(index)
                free, total = torch.cuda.mem_get_info(index)
                info["devices"].append(
                    {
                        "index": index,
                        "name": props.name,
                        "total_gb": round(total / 1024**3, 2),
                        "free_gb": round(free / 1024**3, 2),
                        "compute_capability": f"{props.major}.{props.minor}",
                    }
                )
        return info
    except Exception as error:  # pragma: no cover - environment dependent
        return {"installed": True, "error": type(error).__name__}


def fit_estimate(
    profile_name: str,
    vram_gb: float,
    *,
    seq_length: int,
    batch_size: int,
    gradient_checkpointing: bool,
) -> dict[str, object]:
    profile = MODEL_PROFILES[profile_name]
    params_b = float(profile["params_b"])
    weights_gb = params_b * 0.55  # 4-bit weights plus quantisation overhead
    # LoRA weights + 8-bit optimizer + gradients + framework buffers.
    overhead_gb = float(profile["qlora_overhead_gb"])
    # Attention/MLP activations. Checkpointing trades compute for memory.
    activation_gb = batch_size * seq_length * params_b * (0.00022 if gradient_checkpointing else 0.0007)
    total_gb = weights_gb + overhead_gb + activation_gb
    usable_gb = max(0.0, vram_gb * 0.90)
    return {
        "profile": profile_name,
        "params_b": params_b,
        "weights_4bit_gb": round(weights_gb, 2),
        "lora_optimizer_buffers_gb": round(overhead_gb, 2),
        "activation_estimate_gb": round(activation_gb, 2),
        "estimated_total_gb": round(total_gb, 2),
        "usable_vram_gb": round(usable_gb, 2),
        "fits": bool(vram_gb > 0 and total_gb <= usable_gb),
        "seq_length": seq_length,
        "batch_size": batch_size,
        "gradient_checkpointing": gradient_checkpointing,
        "note": "Rough pre-flight estimate. Confirm with one training step.",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", choices=sorted(MODEL_PROFILES), default="qwen2.5-7b")
    parser.add_argument("--seq-length", type=int, default=1024)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--no-gradient-checkpointing", action="store_true")
    parser.add_argument("--output", default="")
    args = parser.parse_args()

    torch = torch_info()
    gpus = nvidia_smi()
    vram_gb = 0.0
    if isinstance(torch, dict) and torch.get("devices"):
        vram_gb = float(torch["devices"][0]["total_gb"])
    elif gpus:
        vram_gb = float(gpus[0]["total_mb"]) / 1024

    meminfo = read_meminfo()
    disk = shutil.disk_usage(Path.cwd())
    report = {
        "generatedAt": __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc
        ).isoformat(),
        "platform": platform.platform(),
        "python": sys.version.split()[0],
        "cpuCount": os.cpu_count(),
        "ramGb": round(meminfo.get("MemTotal", 0) / 1024**3, 2),
        "ramAvailableGb": round(meminfo.get("MemAvailable", 0) / 1024**3, 2),
        "diskFreeGb": round(disk.free / 1024**3, 2),
        "diskTotalGb": round(disk.total / 1024**3, 2),
        "nvidiaSmi": gpus,
        "torch": torch,
        "packages": {
            name: package_version(name)
            for name in (
                "torch",
                "transformers",
                "peft",
                "bitsandbytes",
                "accelerate",
                "datasets",
                "trl",
                "sentencepiece",
            )
        },
        "fit": fit_estimate(
            args.model,
            vram_gb,
            seq_length=args.seq_length,
            batch_size=args.batch_size,
            gradient_checkpointing=not args.no_gradient_checkpointing,
        ),
        "paidResourcesStarted": 0,
    }

    text = json.dumps(report, indent=2)
    print(text)
    if args.output:
        path = Path(args.output)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text + "\n")

    fit = report["fit"]
    if not vram_gb:
        print(
            "\nNo CUDA GPU detected. This environment can validate data and scripts "
            "but cannot run a meaningful QLoRA benchmark.",
            file=sys.stderr,
        )
    elif not fit["fits"]:
        print(
            f"\nWARNING: {args.model} is estimated at {fit['estimated_total_gb']} GB "
            f"but only {fit['usable_vram_gb']} GB is usable. Reduce sequence length, "
            "use a smaller model, or use gradient checkpointing.",
            file=sys.stderr,
        )
    else:
        print(
            f"\nPre-flight fit passed: {args.model} estimated at "
            f"{fit['estimated_total_gb']} GB of {fit['usable_vram_gb']} GB usable.",
            file=sys.stderr,
        )


if __name__ == "__main__":
    main()
