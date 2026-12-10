#!/usr/bin/env python3
"""Benchmark retrieval-enhanced MMI on the same 12 candidate inputs."""

from __future__ import annotations

import json
import re
import statistics
import time
from pathlib import Path
from typing import Any

try:
    from .router import MmiRouter
except ImportError:
    from router import MmiRouter

CASES = Path("data/mmi/eval-candidates.jsonl")
OUTPUT = Path("data/mmi/results/pilot-retrieval-12.json")


def score(case: dict[str, Any], reply: str) -> list[str]:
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


def main() -> None:
    cases = [json.loads(line) for line in CASES.read_text().splitlines() if line][:12]
    router = MmiRouter()
    results = []
    latencies = []
    for case in cases:
        started = time.perf_counter()
        result = router.answer(case["input"])
        latency = round((time.perf_counter() - started) * 1000, 2)
        latencies.append(latency)
        reply = json.dumps(result.get("data"), ensure_ascii=False)
        failures = score(case, reply)
        results.append(
            {
                "id": case["id"],
                "task": case["task"],
                "input": case["input"],
                "reply": reply,
                "status": result.get("status"),
                "engine": result.get("engine"),
                "passed": not failures,
                "failures": failures,
                "latency_ms": latency,
            }
        )
        print(f"{'PASS' if not failures else 'FAIL'} {case['id']} {latency}ms", flush=True)
    passed = sum(1 for result in results if result["passed"])
    summary = {
        "model": "retrieval-enhanced-mmi",
        "adapter": None,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalCases": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "passRate": passed / len(results) if results else 0,
        "meanLatencyMs": round(statistics.mean(latencies), 2) if latencies else 0,
        "p95LatencyMs": sorted(latencies)[max(0, int(len(latencies) * 0.95) - 1)] if latencies else 0,
        "hardware": "local CPU, SQLite FTS5",
        "costUsd": 0,
        "note": "Deterministic retrieval only. No approved generator and no LLM judge.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps({"summary": summary, "results": results}, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
