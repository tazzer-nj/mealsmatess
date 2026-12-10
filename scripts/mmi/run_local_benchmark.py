#!/usr/bin/env python3
"""Run the candidate MMI evaluation set against a local Qwen2.5 GGUF model.

This is a real local benchmark: it loads the model, generates each answer and
scores deterministic expectations. It does not call a hosted provider and does
not write production data. Candidate cases with verifiedBy="" are still
candidates; the promotion gate must not treat them as human-verified.

Example:
  python scripts/mmi/run_local_benchmark.py \
    --model /tmp/mmi/models/qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf \
    --cases data/mmi/eval-candidates.jsonl \
    --stride 80 --limit 12 \
    --output data/mmi/results/local-qwen2.5-7b-q4-2026-12-10.json
"""

import argparse
import json
import re
import statistics
import time
from pathlib import Path

from llama_cpp import Llama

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
    parser.add_argument("--cases", default="data/mmi/eval-candidates.jsonl")
    parser.add_argument("--output", required=True)
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--stride", type=int, default=0)
    parser.add_argument("--max-tokens", type=int, default=140)
    parser.add_argument("--context", type=int, default=2048)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()

    model_path = Path(args.model)
    if not model_path.exists():
        raise SystemExit(f"Model not found: {model_path}")

    cases = [json.loads(line) for line in Path(args.cases).read_text().splitlines() if line]
    if args.stride > 0:
        cases = cases[:: args.stride]
    cases = cases[: args.limit]
    if not cases:
        raise SystemExit("No cases selected.")

    started = time.perf_counter()
    llm = Llama(
        model_path=str(model_path),
        n_ctx=args.context,
        n_threads=args.threads,
        n_batch=128,
        verbose=False,
    )
    load_ms = int((time.perf_counter() - started) * 1000)

    results = []
    for index, case in enumerate(cases, start=1):
        started = time.perf_counter()
        completion = llm.create_chat_completion(
            messages=[
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": case["input"]},
            ],
            max_tokens=args.max_tokens,
            temperature=0.2,
        )
        latency_ms = int((time.perf_counter() - started) * 1000)
        reply = completion["choices"][0]["message"]["content"]
        usage = completion.get("usage", {})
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
            "completion_tokens": usage.get("completion_tokens"),
            "verifiedBy": case.get("verifiedBy", ""),
            "reviewStatus": case.get("reviewStatus"),
        }
        results.append(result)
        status = "PASS" if result["passed"] else "FAIL"
        print(f"[{index}/{len(cases)}] {status} {case['id']} {latency_ms}ms", flush=True)

    latencies = [result["latency_ms"] for result in results]
    passed = sum(1 for result in results if result["passed"])
    summary = {
        "model": model_path.name,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "loadMs": load_ms,
        "totalCases": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "passRate": passed / len(results),
        "p95LatencyMs": percentile(latencies, 95),
        "meanLatencyMs": round(statistics.mean(latencies), 1),
        "totalCompletionTokens": sum(
            result["completion_tokens"] or 0 for result in results
        ),
        "hardware": "local CPU, no GPU",
        "costUsd": 0,
        "note": (
            "Local CPU benchmark. Candidate cases are not human-verified unless "
            "their verifiedBy field is non-empty."
        ),
    }
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps({"summary": summary, "results": results}, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
