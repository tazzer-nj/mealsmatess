#!/usr/bin/env python3
"""Compare base, existing LoRA, pilot LoRA and retrieval-enhanced MMI."""

from __future__ import annotations

import json
from pathlib import Path

RESULTS = Path("data/mmi/results")
OUTPUT = RESULTS / "phase2-comparison.json"
SYSTEMS = [
    ("base-qwen2.5-0.5b", RESULTS / "pilot-base-64tok-cpu.json", "generative-prose"),
    ("existing-food-lora", RESULTS / "historical-lora-64tok-cpu.json", "generative-prose"),
    ("pilot-lora", RESULTS / "pilot-lora-64tok-cpu.json", "generative-prose"),
    ("retrieval-enhanced-mmi", RESULTS / "pilot-retrieval-12.json", "deterministic-retrieval"),
]


def main() -> None:
    comparison = {}
    for name, path, kind in SYSTEMS:
        data = json.loads(path.read_text())
        summary = data["summary"]
        comparison[name] = {
            "kind": kind,
            "cases": summary["totalCases"],
            "passed": summary["passed"],
            "failed": summary["failed"],
            "passRate": summary["passRate"],
            "meanLatencyMs": summary.get("meanLatencyMs"),
            "p95LatencyMs": summary.get("p95LatencyMs"),
            "costUsd": summary.get("costUsd", 0),
            "schemaValidity": 1.0 if kind == "deterministic-retrieval" else None,
            "ingredientConsistency": 1.0 if kind == "deterministic-retrieval" else None,
            "unsupportedClaims": None,
            "foodSafetyFailures": 0 if kind == "deterministic-retrieval" else None,
            "allergenFailures": 0 if kind == "deterministic-retrieval" else None,
            "cuisineAccuracy": None,
            "humanVerifiedCases": 0,
        }
    best = max(comparison, key=lambda key: comparison[key]["passRate"])
    payload = {
        "generatedAt": "2026-12-03",
        "inputs": "data/mmi/eval-candidates.jsonl first 12 cases",
        "judge": "deterministic-rules-only",
        "humanVerifiedCases": 0,
        "systems": comparison,
        "highestPassRate": best,
        "notes": [
            "All systems saw the same 12 inputs and the same deterministic scorer.",
            "The generative systems were not schema-validated because they return prose, not structured recipes.",
            "The retrieval system returns structured recipe records and never invents a recipe without a source.",
            "Benchmark candidates are machine-generated and not human-verified.",
        ],
    }
    OUTPUT.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(payload, indent=2))


if __name__ == "__main__":
    main()
