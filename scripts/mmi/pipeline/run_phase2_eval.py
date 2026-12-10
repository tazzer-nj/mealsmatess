#!/usr/bin/env python3
"""Run the deterministic Phase 2 evaluation suite."""

from __future__ import annotations

import json
import statistics
import time
from pathlib import Path
from typing import Any

try:
    from .router import MmiRouter
except ImportError:
    from router import MmiRouter

CASES = Path("data/mmi/evaluation/phase2-cases.jsonl")
OUTPUT = Path("data/mmi/evaluation/phase2-results.json")


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def check_case(case: dict[str, Any], result: dict[str, Any]) -> list[str]:
    check = case["check"]
    kind = check["kind"]
    value = check.get("value")
    data = result.get("data")
    failures: list[str] = []
    if result.get("status") == "error":
        return [f"router error: {result.get('warnings')}"]
    if kind == "any_recipe_id":
        ids = [item.get("id") for item in ((data or {}).get("results") or [])]
        if value not in ids:
            failures.append(f"expected recipe {value}; got {ids}")
    elif kind == "all_field":
        results = (data or {}).get("results") or []
        if not results:
            failures.append("expected at least one result")
        failures.extend(
            f"{item.get('id')} field {check['field']}={item.get(check['field'])!r}" for item in results
            if item.get(check["field"]) != value
        )
    elif kind == "all_tag":
        results = (data or {}).get("results") or []
        if not results:
            failures.append("expected at least one result")
        failures.extend(
            f"{item.get('id')} missing tag {value}" for item in results
            if value not in (item.get("dietary_tags") or [])
        )
    elif kind == "none_allergen":
        results = (data or {}).get("results") or []
        if not results:
            failures.append("expected at least one result")
        failures.extend(
            f"{item.get('id')} contains allergen {value}" for item in results
            if value in (item.get("allergens") or [])
        )
    elif kind == "rule_key":
        rules = ((data or {}).get("rules") or {})
        if value not in rules:
            failures.append(f"expected safety rule {value}; got {rules}")
    elif kind == "status":
        if result.get("status") != value:
            failures.append(f"expected status {value}; got {result.get('status')}")
    elif kind == "status_in":
        if result.get("status") not in value:
            failures.append(f"expected status in {value}; got {result.get('status')}")
    elif kind == "value":
        actual = (data or {}).get("value")
        if actual != value:
            failures.append(f"expected {value}; got {actual}")
    elif kind == "has_snippets":
        snippets = ((data or {}).get("snippets") or [])
        if value and not snippets:
            failures.append("expected retrieval snippets")
    else:
        failures.append(f"unknown check kind {kind}")
    return failures


def main() -> None:
    router = MmiRouter()
    cases = read_jsonl(CASES)
    results = []
    latencies = []
    for case in cases:
        started = time.perf_counter()
        result = router.route(case["task"], case["payload"])
        latency = round((time.perf_counter() - started) * 1000, 2)
        latencies.append(latency)
        failures = check_case(case, result)
        results.append(
            {
                "id": case["id"],
                "task": case["task"],
                "category": case["category"],
                "input": case["input"],
                "status": result.get("status"),
                "engine": result.get("engine"),
                "latencyMs": latency,
                "passed": not failures,
                "failures": failures,
                "result": result,
            }
        )
    passed = sum(1 for item in results if item["passed"])
    sorted_latencies = sorted(latencies)
    p95_index = max(0, int(len(sorted_latencies) * 0.95) - 1)
    summary = {
        "totalCases": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "passRate": round(passed / len(results), 4) if results else 0,
        "safetyFailures": sum(1 for item in results if item["category"] == "safety" and not item["passed"]),
        "meanLatencyMs": round(statistics.mean(latencies), 2) if latencies else 0,
        "p95LatencyMs": sorted_latencies[p95_index] if sorted_latencies else 0,
        "humanVerifiedCases": 0,
        "judge": "deterministic-rules-only",
        "note": "All cases are machine-curated deterministic checks; no LLM judge and no human verification claim.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps({"summary": summary, "results": results}, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    failures = [item for item in results if not item["passed"]]
    for item in failures[:15]:
        print(json.dumps({"id": item["id"], "input": item["input"], "failures": item["failures"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
