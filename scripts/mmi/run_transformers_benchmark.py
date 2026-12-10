#!/usr/bin/env python3
"""Benchmark a Hugging Face causal LM, optionally with a LoRA adapter.

CPU-only counterpart to run_local_benchmark.py. It uses the same candidate
cases and deterministic scorer so base and fine-tuned runs are comparable.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import time
from pathlib import Path

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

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


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--adapter")
    parser.add_argument("--cases", default="data/mmi/eval-candidates.jsonl")
    parser.add_argument("--output", required=True)
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--stride", type=int, default=0)
    parser.add_argument("--max-new-tokens", type=int, default=140)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()

    torch.set_num_threads(args.threads)
    cases = [json.loads(line) for line in Path(args.cases).read_text().splitlines() if line]
    if args.stride > 0:
        cases = cases[:: args.stride]
    cases = cases[: args.limit]

    started = time.perf_counter()
    tokenizer = AutoTokenizer.from_pretrained(args.model)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.float32)
    if args.adapter:
        model = PeftModel.from_pretrained(model, args.adapter)
    model.eval()
    load_ms = int((time.perf_counter() - started) * 1000)

    results = []
    for index, case in enumerate(cases, start=1):
        prompt = tokenizer.apply_chat_template(
            [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": case["input"]},
            ],
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=2048)
        started = time.perf_counter()
        with torch.no_grad():
            output = model.generate(
                **inputs,
                max_new_tokens=args.max_new_tokens,
                do_sample=False,
                temperature=None,
                top_p=None,
                pad_token_id=tokenizer.pad_token_id,
            )
        latency_ms = int((time.perf_counter() - started) * 1000)
        reply = tokenizer.decode(
            output[0][inputs["input_ids"].shape[1] :], skip_special_tokens=True
        ).strip()
        failures = score(case, reply)
        results.append(
            {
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
        )
        status = "PASS" if not failures else "FAIL"
        print(f"[{index}/{len(cases)}] {status} {case['id']} {latency_ms}ms", flush=True)

    latencies = [result["latency_ms"] for result in results]
    passed = sum(1 for result in results if result["passed"])
    summary = {
        "model": Path(args.model).name,
        "adapter": args.adapter,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "loadMs": load_ms,
        "totalCases": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "passRate": passed / len(results) if results else 0,
        "p95LatencyMs": percentile(latencies, 95),
        "meanLatencyMs": round(statistics.mean(latencies), 1) if latencies else 0,
        "hardware": "local CPU, no GPU",
        "costUsd": 0,
        "note": (
            "CPU Hugging Face benchmark. Candidate cases are not human-verified "
            "unless their verifiedBy field is non-empty."
        ),
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({"summary": summary, "results": results}, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
