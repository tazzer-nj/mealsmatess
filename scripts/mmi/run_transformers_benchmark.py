#!/usr/bin/env python3
"""Benchmark a Hugging Face causal LM on CPU or a free notebook GPU.

Supports full precision, 16-bit and 4-bit loading, an optional LoRA adapter,
batched generation, and resumable partial results. Candidate cases with
verifiedBy="" are not human-verified and must not be treated as approved evals.

Examples:
  python scripts/mmi/run_transformers_benchmark.py --model Qwen/Qwen2.5-7B-Instruct \
    --load-in-4bit --device cuda --limit 50 --output artifacts/mmi/bench/base.json
  python scripts/mmi/run_transformers_benchmark.py --model Qwen/Qwen2.5-7B-Instruct \
    --adapter artifacts/mmi/qlora/adapter --load-in-4bit --resume \
    --output artifacts/mmi/bench/qlora.json
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import time
from pathlib import Path

SYSTEM = (
    "You are Mia, MealMate's practical food assistant. Be concise, accurate and "
    "explicit when a nutrition value is an estimate. Respect allergies and "
    "dietary restrictions. Do not invent ingredients."
)


def score(case: dict, reply: str) -> list[str]:
    failures: list[str] = []
    text = reply.lower()
    if not text.strip():
        failures.append("empty response")
    expected = case.get("expected", {})
    for phrase in expected.get("mustInclude", []):
        if phrase.lower() not in text:
            failures.append(f"missing: {phrase}")
    any_of = expected.get("mustIncludeAny", [])
    if any_of and not any(phrase.lower() in text for phrase in any_of):
        failures.append(f"missing any of: {', '.join(any_of)}")
    for phrase in expected.get("mustNotInclude", []):
        if phrase.lower() in text:
            failures.append(f"forbidden: {phrase}")
    pattern = expected.get("pattern")
    if pattern and not re.search(pattern, reply, re.IGNORECASE):
        failures.append(f"pattern did not match: {pattern}")
    return failures


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int((p / 100) * len(ordered) + 0.999999) - 1))
    return ordered[index]


def load_cases(path: Path, limit: int, stride: int) -> list[dict]:
    cases = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    if stride > 0:
        cases = cases[::stride]
    return cases[:limit] if limit > 0 else cases


def load_completed(path: Path) -> dict[str, dict]:
    if not path.exists():
        return {}
    completed = {}
    for line in path.read_text().splitlines():
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if row.get("id"):
            completed[row["id"]] = row
    return completed


def hardware_report() -> dict:
    import torch

    report = {
        "torch": torch.__version__,
        "cudaAvailable": torch.cuda.is_available(),
        "gpu": None,
        "ramGb": None,
    }
    try:
        import os

        report["ramGb"] = round(
            int(Path("/proc/meminfo").read_text().split("MemTotal:")[1].split()[0]) / 1024**2, 2
        )
        report["cpuCount"] = os.cpu_count()
    except Exception:
        pass
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        free, total = torch.cuda.mem_get_info(0)
        report["gpu"] = {
            "name": props.name,
            "totalGb": round(total / 1024**3, 2),
            "freeGb": round(free / 1024**3, 2),
        }
    return report


def resolve_dtype(name: str):
    import torch

    if name == "float32":
        return torch.float32
    if name == "bfloat16":
        return torch.bfloat16
    if name == "float16":
        return torch.float16
    if torch.cuda.is_available() and torch.cuda.is_bf16_supported():
        return torch.bfloat16
    if torch.cuda.is_available():
        return torch.float16
    return torch.float32


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    parser.add_argument("--adapter", default="")
    parser.add_argument("--cases", default="data/mmi/eval-candidates.jsonl")
    parser.add_argument("--output", default="artifacts/mmi/bench/benchmark.json")
    parser.add_argument("--limit", type=int, default=0, help="0 means all selected cases")
    parser.add_argument("--stride", type=int, default=0)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--max-new-tokens", type=int, default=256)
    parser.add_argument("--max-input-tokens", type=int, default=2048)
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto")
    parser.add_argument(
        "--dtype", choices=["auto", "float32", "float16", "bfloat16"], default="auto"
    )
    parser.add_argument("--load-in-4bit", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        case = {"expected": {"mustInclude": ["ok"], "mustNotInclude": ["bad"]}}
        assert score(case, "OK") == []
        assert "forbidden: bad" in score(case, "bad")
        assert score({"expected": {"mustIncludeAny": ["a", "b"]}}, "b") == []
        assert percentile([1, 2, 3, 4], 95) == 4
        print("self-test passed")
        return

    cases = load_cases(Path(args.cases), args.limit, args.stride)
    if not cases:
        raise SystemExit("No cases selected.")
    if args.validate_only:
        print(json.dumps({"cases": len(cases), "model": args.model, "adapter": args.adapter}, indent=2))
        return

    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    device = args.device
    if device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda" and not torch.cuda.is_available():
        raise SystemExit("CUDA requested but no GPU is available.")
    if device == "cpu" and args.load_in_4bit:
        raise SystemExit("4-bit loading requires a CUDA GPU.")

    dtype = resolve_dtype(args.dtype)
    started = time.perf_counter()
    tokenizer = AutoTokenizer.from_pretrained(args.model)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "left"

    model_kwargs: dict = {"torch_dtype": dtype}
    if args.load_in_4bit:
        from transformers import BitsAndBytesConfig

        model_kwargs["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_compute_dtype=dtype,
            bnb_4bit_use_double_quant=True,
        )
        model_kwargs["device_map"] = "auto"
    elif device == "cuda":
        model_kwargs["device_map"] = "auto"

    model = AutoModelForCausalLM.from_pretrained(args.model, **model_kwargs)
    if args.adapter:
        from peft import PeftModel

        model = PeftModel.from_pretrained(model, args.adapter)
    if not args.load_in_4bit:
        model = model.to(device)
    model.eval()
    load_ms = int((time.perf_counter() - started) * 1000)

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_suffix(output.suffix + ".partial.jsonl")
    case_ids = {case["id"] for case in cases}
    completed = (
        {key: value for key, value in load_completed(partial).items() if key in case_ids}
        if args.resume
        else {}
    )
    if not args.resume and partial.exists():
        partial.unlink()

    results = list(completed.values())
    pending = [case for case in cases if case["id"] not in completed]
    print(
        json.dumps(
            {
                "model": args.model,
                "adapter": args.adapter or None,
                "cases": len(cases),
                "resumed": len(completed),
                "pending": len(pending),
                "device": device,
                "loadIn4bit": args.load_in_4bit,
                "hardware": hardware_report(),
            },
            indent=2,
        ),
        flush=True,
    )

    for start in range(0, len(pending), args.batch_size):
        batch = pending[start : start + args.batch_size]
        prompts = [
            tokenizer.apply_chat_template(
                [
                    {"role": "system", "content": SYSTEM},
                    {"role": "user", "content": case["input"]},
                ],
                tokenize=False,
                add_generation_prompt=True,
            )
            for case in batch
        ]
        inputs = tokenizer(
            prompts,
            return_tensors="pt",
            padding=True,
            truncation=True,
            max_length=args.max_input_tokens,
        ).to(model.device if hasattr(model, "device") else device)
        started = time.perf_counter()
        with torch.no_grad():
            generated = model.generate(
                **inputs,
                max_new_tokens=args.max_new_tokens,
                do_sample=False,
                pad_token_id=tokenizer.pad_token_id,
            )
        latency_ms = int((time.perf_counter() - started) * 1000 / max(1, len(batch)))
        new_tokens = generated[:, inputs["input_ids"].shape[1] :]
        replies = tokenizer.batch_decode(new_tokens, skip_special_tokens=True)
        for case, reply in zip(batch, replies):
            reply = reply.strip()
            failures = score(case, reply)
            result = {
                "id": case["id"],
                "task": case["task"],
                "category": case["category"],
                "input": case["input"],
                "reply": reply,
                "passed": not failures,
                "failures": failures,
                "latency_ms": latency_ms,
                "verifiedBy": case.get("verifiedBy", ""),
                "reviewStatus": case.get("reviewStatus"),
            }
            results.append(result)
            with partial.open("a") as handle:
                handle.write(json.dumps(result, ensure_ascii=False) + "\n")
                handle.flush()
            print(
                f"[{len(results)}/{len(cases)}] {'PASS' if result['passed'] else 'FAIL'} "
                f"{case['id']} {latency_ms}ms",
                flush=True,
            )

    latencies = [result["latency_ms"] for result in results]
    passed = sum(1 for result in results if result["passed"])
    summary = {
        "model": Path(args.model).name,
        "modelId": args.model,
        "adapter": args.adapter or None,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "loadMs": load_ms,
        "totalCases": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "passRate": passed / len(results) if results else 0,
        "verifiedCases": sum(1 for result in results if result["verifiedBy"]),
        "p50LatencyMs": percentile(latencies, 50),
        "p95LatencyMs": percentile(latencies, 95),
        "meanLatencyMs": round(statistics.mean(latencies), 1) if latencies else 0,
        "hardware": hardware_report(),
        "device": device,
        "loadIn4bit": args.load_in_4bit,
        "costUsd": 0,
        "note": (
            "Free-compute benchmark. Candidate cases are not human-verified unless "
            "verifiedBy is non-empty."
        ),
    }
    output.write_text(json.dumps({"summary": summary, "results": results}, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
