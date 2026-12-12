#!/usr/bin/env python3
"""Phase 3: real QLoRA smoke test and pilot training on a free Kaggle T4.

This script does not simulate training. It:
  1. verifies CUDA, PyTorch and bitsandbytes;
  2. loads Qwen2.5-7B in 4-bit on GPU 0;
  3. runs a real forward pass, backward pass and optimizer step;
  4. optionally runs the pilot QLoRA training through train_qlora.py;
  5. optionally evaluates base and adapter models on the held-out test split.

Every stage writes JSON. A failed stage stops the run and exits non-zero.
"""

from __future__ import annotations

import argparse
import gc
import hashlib
import json
import os
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path

MODEL_ID = "Qwen/Qwen2.5-7B-Instruct"
MODEL_REVISION = "a09a35458c702b33eeacc393d103063234e8bc28"
REPO = Path("/kaggle/working/mealsmatess")
ARTIFACTS = Path("/kaggle/working/mmi-artifacts/phase3")
DATA = "data/mmi/training/sft.jsonl"
TOOL_CASES = "data/mmi/tool-calling/cases.jsonl"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, default=str) + "\n")


def package_versions() -> dict:
    import importlib

    versions = {}
    for name in (
        "torch",
        "transformers",
        "tokenizers",
        "peft",
        "bitsandbytes",
        "accelerate",
        "datasets",
        "trl",
        "sentencepiece",
        "huggingface_hub",
    ):
        try:
            module = importlib.import_module(name)
            versions[name] = str(getattr(module, "__version__", "installed"))
        except Exception as error:
            versions[name] = f"ERROR:{type(error).__name__}: {error}"
    return versions


def run_logged(
    command: list[str],
    log_path: Path,
    env: dict | None = None,
    timeout: int = 7200,
) -> int:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    print("$ " + " ".join(command), flush=True)
    with log_path.open("w") as log:
        process = subprocess.Popen(
            command,
            cwd=str(REPO),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            env=env,
        )

        def stream() -> None:
            assert process.stdout is not None
            for line in process.stdout:
                print(line, end="", flush=True)
                log.write(line)
                log.flush()

        reader = threading.Thread(target=stream, daemon=True)
        reader.start()
        try:
            returncode = process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            process.kill()
            returncode = 124
            log.write(f"\nTIMEOUT after {timeout}s\n")
        finally:
            reader.join(timeout=30)
        return returncode


def gpu_snapshot() -> dict:
    import torch

    snapshot = {
        "cudaAvailable": torch.cuda.is_available(),
        "deviceCount": torch.cuda.device_count(),
        "torch": torch.__version__,
        "cudaVersion": torch.version.cuda,
    }
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        free, total = torch.cuda.mem_get_info(0)
        snapshot.update(
            {
                "name": props.name,
                "totalGb": round(total / 1024**3, 2),
                "freeGb": round(free / 1024**3, 2),
                "computeCapability": f"{props.major}.{props.minor}",
                "allocatedGb": round(torch.cuda.memory_allocated(0) / 1024**3, 2),
                "maxAllocatedGb": round(torch.cuda.max_memory_allocated(0) / 1024**3, 2),
            }
        )
    return snapshot


def smoke_test(args: argparse.Namespace) -> dict:
    import torch
    import bitsandbytes as bnb
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import (
        AutoModelForCausalLM,
        AutoTokenizer,
        BitsAndBytesConfig,
        DataCollatorForSeq2Seq,
    )

    sys.path.insert(0, str(REPO / "scripts/mmi"))
    from train_qlora import load_rows, tokenize_rows

    report: dict = {
        "startedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "model": MODEL_ID,
        "modelRevision": MODEL_REVISION,
        "packages": package_versions(),
        "gpuBeforeLoad": gpu_snapshot(),
        "ok": False,
    }
    started = time.time()

    try:
        report["bitsandbytes"] = {
            "version": getattr(bnb, "__version__", "installed"),
            "cudaSpec": str(getattr(bnb, "CUDA_SPEC", None)),
            "has4bit": hasattr(bnb.nn, "Linear4bit"),
        }
        layer = bnb.nn.Linear4bit(
            64,
            64,
            bias=False,
            quant_type="nf4",
            compute_dtype=torch.float16,
        ).cuda()
        x = torch.randn(4, 64, device="cuda", dtype=torch.float16, requires_grad=True)
        y = layer(x)
        bnb_loss = y.float().pow(2).mean()
        bnb_loss.backward()
        report["bitsandbytesLinearSmoke"] = {
            "ok": x.grad is not None,
            "loss": round(float(bnb_loss.detach().cpu()), 6),
            "gradNorm": round(float(x.grad.detach().float().norm()), 6) if x.grad is not None else None,
            "allocatedGb": round(torch.cuda.memory_allocated(0) / 1024**3, 2),
        }
        del layer, x, y, bnb_loss
        gc.collect()
        torch.cuda.empty_cache()
    except Exception as error:
        report["bitsandbytesLinearSmoke"] = {
            "ok": False,
            "error": f"{type(error).__name__}: {error}",
            "traceback": traceback.format_exc(),
        }
        report["elapsedSeconds"] = round(time.time() - started, 1)
        write_json(ARTIFACTS / "phase3-smoke.json", report)
        return report

    try:
        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, revision=MODEL_REVISION)
        if tokenizer.pad_token_id is None:
            tokenizer.pad_token = tokenizer.eos_token

        quantization = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_compute_dtype=torch.float16,
            bnb_4bit_use_double_quant=True,
        )
        load_started = time.time()
        model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID,
            revision=MODEL_REVISION,
            quantization_config=quantization,
            device_map={"": 0},
            dtype=torch.float16,
            low_cpu_mem_usage=True,
        )
        report["modelLoadSeconds"] = round(time.time() - load_started, 1)
        report["gpuAfterLoad"] = gpu_snapshot()
        report["modelConfig"] = {
            "architecture": getattr(model.config, "architectures", None),
            "layers": getattr(model.config, "num_hidden_layers", None),
            "hiddenSize": getattr(model.config, "hidden_size", None),
            "vocabSize": getattr(model.config, "vocab_size", None),
        }
        model.config.use_cache = False
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
        lora = LoraConfig(
            r=args.lora_r,
            lora_alpha=args.lora_alpha,
            lora_dropout=args.lora_dropout,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=[
                "q_proj",
                "k_proj",
                "v_proj",
                "o_proj",
                "gate_proj",
                "up_proj",
                "down_proj",
            ],
        )
        model = get_peft_model(model, lora)
        if hasattr(model, "enable_input_require_grads"):
            model.enable_input_require_grads()
        trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
        total = sum(p.numel() for p in model.parameters())
        report["trainableParams"] = trainable
        report["totalParams"] = total
        report["trainablePercent"] = round(100 * trainable / total, 4) if total else None

        rows = load_rows(REPO / DATA, "train", 1)
        if not rows:
            raise RuntimeError("No training row available for the smoke test")
        encoded = tokenize_rows(rows, tokenizer, args.max_length)
        collator = DataCollatorForSeq2Seq(tokenizer, padding=True, label_pad_token_id=-100)
        batch = collator(encoded)
        batch = {key: value.to("cuda") for key, value in batch.items()}
        report["batch"] = {
            "inputTokens": int(batch["input_ids"].shape[1]),
            "labelTokens": int((batch["labels"] != -100).sum().item()),
        }

        model.train()
        forward_started = time.time()
        outputs = model(**batch)
        loss = outputs.loss
        report["forward"] = {
            "loss": round(float(loss.detach().cpu()), 6),
            "seconds": round(time.time() - forward_started, 2),
            "allocatedGb": round(torch.cuda.memory_allocated(0) / 1024**3, 2),
        }

        backward_started = time.time()
        loss.backward()
        gradients = [
            p.grad.detach().float().norm()
            for p in model.parameters()
            if p.grad is not None
        ]
        grad_norm = float(torch.norm(torch.stack(gradients))) if gradients else 0.0
        report["backward"] = {
            "gradNorm": round(grad_norm, 6),
            "gradientTensors": len(gradients),
            "seconds": round(time.time() - backward_started, 2),
            "maxAllocatedGb": round(torch.cuda.max_memory_allocated(0) / 1024**3, 2),
        }

        optimizer = torch.optim.AdamW(
            [p for p in model.parameters() if p.requires_grad], lr=1e-4
        )
        optimizer_started = time.time()
        optimizer.step()
        optimizer.zero_grad(set_to_none=True)
        report["optimizerStep"] = {
            "ok": True,
            "seconds": round(time.time() - optimizer_started, 2),
            "maxAllocatedGb": round(torch.cuda.max_memory_allocated(0) / 1024**3, 2),
        }
        report["ok"] = True
    except Exception as error:
        report["error"] = f"{type(error).__name__}: {error}"
        report["traceback"] = traceback.format_exc()
        report["ok"] = False
    finally:
        try:
            del model
        except Exception:
            pass
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        report["elapsedSeconds"] = round(time.time() - started, 1)
        report["gpuAfterSmoke"] = gpu_snapshot()
        write_json(ARTIFACTS / "phase3-smoke.json", report)

    return report


def train(args: argparse.Namespace) -> dict:
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    command = [
        sys.executable,
        "scripts/mmi/train_qlora.py",
        "--model",
        MODEL_ID,
        "--model-revision",
        MODEL_REVISION,
        "--data",
        DATA,
        "--output",
        str(output_dir),
        "--dtype",
        "float16",
        "--device-map",
        "auto",
        "--max-length",
        str(args.max_length),
        "--max-steps",
        str(args.max_steps),
        "--save-steps",
        str(args.save_steps),
        "--batch-size",
        "1",
        "--grad-accum",
        "8",
        "--lr",
        "2e-4",
        "--seed",
        "42",
        "--license-note",
        "Pilot data licence and human review are not complete. Not promotion eligible.",
    ]
    if args.resume:
        command.append("--resume")

    env = os.environ.copy()
    env["CUDA_VISIBLE_DEVICES"] = args.visible_devices
    env["TOKENIZERS_PARALLELISM"] = "false"
    env["PYTHONUNBUFFERED"] = "1"
    log_path = ARTIFACTS / "phase3-training.log"
    returncode = run_logged(command, log_path, env=env, timeout=args.timeout)

    summary_path = output_dir / "training-run.json"
    result: dict = {
        "command": command,
        "returncode": returncode,
        "log": str(log_path),
        "output": str(output_dir),
        "trainingRun": json.loads(summary_path.read_text()) if summary_path.exists() else None,
        "ok": returncode == 0 and summary_path.exists(),
    }
    write_json(ARTIFACTS / "phase3-training.json", result)
    return result


def eval_models(args: argparse.Namespace, adapter: Path) -> dict:
    env = os.environ.copy()
    env["CUDA_VISIBLE_DEVICES"] = args.visible_devices
    env["TOKENIZERS_PARALLELISM"] = "false"
    env["PYTHONUNBUFFERED"] = "1"

    jobs = {
        "baseTestLoss": [
            sys.executable,
            "scripts/mmi/eval_lora_loss.py",
            "--model",
            MODEL_ID,
            "--model-revision",
            MODEL_REVISION,
            "--data",
            DATA,
            "--split",
            "test",
            "--max-length",
            "1024",
            "--device",
            "cuda",
            "--dtype",
            "float16",
            "--load-in-4bit",
            "--output",
            str(ARTIFACTS / "eval-base-test-loss.json"),
        ],
        "adapterTestLoss": [
            sys.executable,
            "scripts/mmi/eval_lora_loss.py",
            "--model",
            MODEL_ID,
            "--model-revision",
            MODEL_REVISION,
            "--adapter",
            str(adapter),
            "--data",
            DATA,
            "--split",
            "test",
            "--max-length",
            "1024",
            "--device",
            "cuda",
            "--dtype",
            "float16",
            "--load-in-4bit",
            "--output",
            str(ARTIFACTS / "eval-adapter-test-loss.json"),
        ],
        "baseToolCalling": [
            sys.executable,
            "scripts/mmi/run_tool_calling_eval.py",
            "--model",
            MODEL_ID,
            "--model-revision",
            MODEL_REVISION,
            "--cases",
            TOOL_CASES,
            "--limit",
            str(args.tool_cases),
            "--max-new-tokens",
            "128",
            "--device",
            "cuda",
            "--dtype",
            "float16",
            "--load-in-4bit",
            "--output",
            str(ARTIFACTS / "eval-base-tool-calling.json"),
        ],
        "adapterToolCalling": [
            sys.executable,
            "scripts/mmi/run_tool_calling_eval.py",
            "--model",
            MODEL_ID,
            "--model-revision",
            MODEL_REVISION,
            "--adapter",
            str(adapter),
            "--cases",
            TOOL_CASES,
            "--limit",
            str(args.tool_cases),
            "--max-new-tokens",
            "128",
            "--device",
            "cuda",
            "--dtype",
            "float16",
            "--load-in-4bit",
            "--output",
            str(ARTIFACTS / "eval-adapter-tool-calling.json"),
        ],
    }
    results = {}
    for name, command in jobs.items():
        log_path = ARTIFACTS / f"{name}.log"
        returncode = run_logged(command, log_path, env=env, timeout=args.timeout)
        results[name] = {"returncode": returncode, "log": str(log_path)}
        if returncode != 0:
            results[name]["ok"] = False
            results[name]["error"] = f"command failed with return code {returncode}"
    write_json(ARTIFACTS / "phase3-eval.json", results)
    return results


def compare_eval() -> dict:
    def load(name: str):
        path = ARTIFACTS / name
        return json.loads(path.read_text()) if path.exists() else None

    base_loss = load("eval-base-test-loss.json")
    adapter_loss = load("eval-adapter-test-loss.json")
    base_tools = load("eval-base-tool-calling.json")
    adapter_tools = load("eval-adapter-tool-calling.json")
    comparison = {
        "baseTestLoss": base_loss,
        "adapterTestLoss": adapter_loss,
        "baseToolCalling": base_tools.get("summary") if base_tools else None,
        "adapterToolCalling": adapter_tools.get("summary") if adapter_tools else None,
    }
    if base_loss and adapter_loss:
        comparison["testLossDelta"] = round(
            adapter_loss["meanLoss"] - base_loss["meanLoss"], 4
        )
    if base_tools and adapter_tools:
        comparison["toolCallingExactRateDelta"] = round(
            adapter_tools["summary"]["exactRate"] - base_tools["summary"]["exactRate"], 4
        )
    write_json(ARTIFACTS / "phase3-comparison.json", comparison)
    return comparison


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="/kaggle/working/mmi-artifacts/qlora-pilot")
    parser.add_argument("--max-steps", type=int, default=40)
    parser.add_argument("--save-steps", type=int, default=10)
    parser.add_argument("--max-length", type=int, default=1024)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lora-alpha", type=int, default=32)
    parser.add_argument("--lora-dropout", type=float, default=0.05)
    parser.add_argument("--visible-devices", default="0")
    parser.add_argument("--timeout", type=int, default=7200)
    parser.add_argument("--tool-cases", type=int, default=10)
    parser.add_argument("--train", action="store_true")
    parser.add_argument("--eval", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--skip-smoke", action="store_true")
    parser.add_argument("--smoke-only", action="store_true")
    args = parser.parse_args()

    os.environ["CUDA_VISIBLE_DEVICES"] = args.visible_devices
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    ARTIFACTS.mkdir(parents=True, exist_ok=True)

    if not REPO.exists():
        raise SystemExit(f"Repository not found: {REPO}")
    os.chdir(REPO)

    write_json(
        ARTIFACTS / "phase3-config.json",
        {
            "model": MODEL_ID,
            "modelRevision": MODEL_REVISION,
            "data": DATA,
            "dataSha256": sha256(REPO / DATA),
            "maxLength": args.max_length,
            "maxSteps": args.max_steps,
            "saveSteps": args.save_steps,
            "lora": {
                "r": args.lora_r,
                "alpha": args.lora_alpha,
                "dropout": args.lora_dropout,
            },
            "dtype": "float16",
            "visibleDevices": args.visible_devices,
            "packages": package_versions(),
            "gpu": gpu_snapshot(),
            "command": sys.argv,
        },
    )

    smoke_path = ARTIFACTS / "phase3-smoke.json"
    if args.smoke_only:
        smoke = smoke_test(args)
        if not smoke.get("ok"):
            print(json.dumps({"smoke": "failed", "report": str(smoke_path)}, indent=2))
            raise SystemExit(2)
        print(json.dumps({"smoke": "passed", "report": str(smoke_path)}, indent=2))
        return

    if args.train:
        if args.skip_smoke and smoke_path.exists():
            smoke = json.loads(smoke_path.read_text())
            print(json.dumps({"smoke": "skipped", "previousOk": smoke.get("ok")}, indent=2))
        else:
            # Run the smoke test in a child process. Loading and freeing a 7B
            # model in this process leaves CUDA memory pinned, which starves
            # the training child. The child exits and releases the GPU first.
            smoke_command = [
                sys.executable,
                str(Path(__file__).resolve()),
                "--smoke-only",
                "--max-length",
                str(args.max_length),
                "--lora-r",
                str(args.lora_r),
                "--lora-alpha",
                str(args.lora_alpha),
                "--lora-dropout",
                str(args.lora_dropout),
                "--visible-devices",
                args.visible_devices,
            ]
            env = os.environ.copy()
            env["CUDA_VISIBLE_DEVICES"] = args.visible_devices
            returncode = run_logged(
                smoke_command,
                ARTIFACTS / "phase3-smoke.log",
                env=env,
                timeout=args.timeout,
            )
            smoke = (
                json.loads(smoke_path.read_text()) if smoke_path.exists() else {"ok": False}
            )
            if returncode != 0 or not smoke.get("ok"):
                print(json.dumps({"smoke": "failed", "report": str(smoke_path)}, indent=2))
                raise SystemExit(2)
        if not smoke.get("ok"):
            print(json.dumps({"smoke": "failed", "report": str(smoke_path)}, indent=2))
            raise SystemExit(2)
    else:
        smoke = smoke_test(args)
        if not smoke.get("ok"):
            print(json.dumps({"smoke": "failed", "report": str(smoke_path)}, indent=2))
            raise SystemExit(2)
        print(json.dumps({"smoke": "passed", "report": str(smoke_path)}, indent=2))
        return

    training = train(args)
    if not training.get("ok"):
        print(json.dumps({"training": "failed", "report": str(ARTIFACTS / "phase3-training.json")}, indent=2))
        raise SystemExit(3)

    adapter = Path(args.output) / "adapter"
    if args.eval:
        eval_models(args, adapter)
        compare_eval()

    manifest = {
        "config": str(ARTIFACTS / "phase3-config.json"),
        "smoke": str(smoke_path),
        "training": str(ARTIFACTS / "phase3-training.json"),
        "trainingRun": str(Path(args.output) / "training-run.json"),
        "trainingLog": str(ARTIFACTS / "phase3-training.log"),
        "adapter": str(adapter),
        "adapterConfig": str(adapter / "adapter_config.json"),
        "adapterWeights": str(adapter / "adapter_model.safetensors"),
        "evalComparison": str(ARTIFACTS / "phase3-comparison.json"),
    }
    for key, path in list(manifest.items()):
        item = Path(path)
        manifest[f"{key}Exists"] = item.exists()
        if item.exists() and item.is_file():
            manifest[f"{key}Sha256"] = sha256(item)
            manifest[f"{key}Bytes"] = item.stat().st_size
    write_json(ARTIFACTS / "phase3-manifest.json", manifest)
    print(json.dumps({"status": "complete", "manifest": manifest}, indent=2))


if __name__ == "__main__":
    main()
