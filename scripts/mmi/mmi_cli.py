#!/usr/bin/env python3
"""Local, development-only MMI status CLI.

No public endpoint, no credentials and no destructive operations. It reads the
committed artifacts and returns structured JSON for OpenHands or a developer.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(".")
PHASE3 = ROOT / "data/mmi/datasets/v2-500"
PILOT = ROOT / "data/mmi"
REGISTRY = ROOT / "data/mmi/models/registry.json"


def read_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text()) if path.exists() else default


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def status() -> dict[str, Any]:
    manifest = read_json(PHASE3 / "manifests/phase3-v2-500.json", {})
    registry = read_json(REGISTRY, {})
    evaluation = read_json(ROOT / "data/mmi/evaluation/phase2-results.json", {}).get("summary", {})
    comparison = read_json(ROOT / "data/mmi/results/phase2-comparison.json", {})
    return {
        "dataset": {key: manifest.get(key) for key in ("datasetVersion", "totalRecords", "distinctRecords", "acceptedRecords", "humanReviewRecords", "quarantinedRecords", "humanVerifiedRecords")},
        "models": {"approved": len(registry.get("approved", [])), "total": len(registry.get("models", []))},
        "evaluation": evaluation,
        "bestSystem": comparison.get("highestPassRate"),
        "retrieval": (ROOT / "data/mmi/retrieval/recipes.sqlite").exists(),
    }


def dataset_stats() -> dict[str, Any]:
    return read_json(PHASE3 / "manifests/phase3-v2-500.json", {})


def dataset_validate() -> dict[str, Any]:
    manifest = dataset_stats()
    reviewed = read_jsonl(PHASE3 / "reviews/phase3-v2-500-reviewed.jsonl")
    errors: list[str] = []
    if len(reviewed) != manifest.get("totalRecords"):
        errors.append("reviewed count does not match manifest")
    if manifest.get("humanVerifiedRecords") != 0:
        errors.append("unexpected human verification claim")
    if not (ROOT / "data/mmi/datasets/exports/phase3-v2-500-accepted/checksums.json").exists():
        errors.append("accepted export checksums missing")
    return {"ok": not errors, "errors": errors, "records": len(reviewed)}


def reviewers_status() -> dict[str, Any]:
    rows = read_jsonl(PHASE3 / "reviews/ledger.jsonl")
    counts = Counter(row.get("reviewer_id") for row in rows)
    results = Counter((row.get("reviewer_id"), row.get("result")) for row in rows)
    return {
        "rows": len(rows),
        "byReviewer": dict(counts),
        "results": {f"{reviewer}:{result}": count for (reviewer, result), count in sorted(results.items())},
    }


def models_list() -> dict[str, Any]:
    return read_json(REGISTRY, {})


def retrieval_test(query: str) -> dict[str, Any]:
    import sys

    sys.path.insert(0, str(ROOT / "scripts/mmi/pipeline"))
    from retrieval import RecipeRetrieval

    return RecipeRetrieval().search(query, limit=5)


def training_status() -> dict[str, Any]:
    path = ROOT / "data/mmi/models/qwen2.5-0.5b-pilot-lora/training-run.json"
    return read_json(path, {})


def deployment_readiness() -> dict[str, Any]:
    manifest = dataset_stats()
    checks = {
        "dataset500": manifest.get("totalRecords") == 500,
        "noHumanVerificationClaims": manifest.get("humanVerifiedRecords") == 0,
        "noApprovedModels": not read_json(REGISTRY, {}).get("approved"),
        "humanReviewOutstanding": manifest.get("humanReviewRecords", 0) > 0,
        "deploymentAuthorized": False,
    }
    return {
        "readyForProduction": all(checks[key] for key in ("dataset500", "noHumanVerificationClaims", "noApprovedModels")) and checks["deploymentAuthorized"],
        "checks": checks,
        "blockers": ["Human review outstanding", "No approved model", "Deployment authorization not provided"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(prog="mmi")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status")
    dataset = sub.add_parser("dataset")
    dataset.add_argument("action", choices=["stats", "validate"])
    sub.add_parser("reviewers")
    sub.add_parser("models")
    retrieval = sub.add_parser("retrieval")
    retrieval.add_argument("query")
    sub.add_parser("training")
    sub.add_parser("deployment")
    args = parser.parse_args()
    if args.command == "status":
        result = status()
    elif args.command == "dataset":
        result = dataset_stats() if args.action == "stats" else dataset_validate()
    elif args.command == "reviewers":
        result = reviewers_status()
    elif args.command == "models":
        result = models_list()
    elif args.command == "retrieval":
        result = retrieval_test(args.query)
    elif args.command == "training":
        result = training_status()
    else:
        result = deployment_readiness()
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
