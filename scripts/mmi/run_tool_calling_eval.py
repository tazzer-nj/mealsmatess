#!/usr/bin/env python3
"""Evaluate capability/tool selection for an open-weight MMI model.

The model must return one JSON object:
  {"capability": "...", "arguments": {...}, "confidence": 0.0}

This measures selection and argument extraction. It does not execute tools and
does not prove production safety. Cases are machine-written and not
human-verified unless the case carries a verifiedBy value.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import time
from pathlib import Path

CAPABILITIES = [
    "recipe.intelligence",
    "ingredient.understanding",
    "nutrition.intelligence",
    "allergen.dietary",
    "food.safety",
    "ingredient.substitution",
    "meal.planning",
    "pantry.management",
    "expiry.prioritisation",
    "cooking.assistance",
    "recipe.scaling",
    "shopping.list",
    "food.image",
    "food.product",
    "general.food.qa",
]

# Case files use short capability names; the production capability IDs are
# longer. Keep an explicit map so a typo cannot silently pass.
CAPABILITY_ALIASES = {
    "recipe.scale": "recipe.scaling",
    "shopping.list": "shopping.list",
    "food.safety": "food.safety",
    "allergen.check": "allergen.dietary",
    "nutrition.estimate": "nutrition.intelligence",
    "meal.plan": "meal.planning",
    "pantry.prioritise": "pantry.management",
    "ingredient.substitute": "ingredient.substitution",
    "recipe.generate": "recipe.intelligence",
    "cooking.instructions": "cooking.assistance",
    "expiry.recommend": "expiry.prioritisation",
    "food.product": "food.product",
    "food.image": "food.image",
    "general.food.qa": "general.food.qa",
}

SYSTEM = """You are Mia's tool router for a food app.
Return exactly one JSON object and no markdown:
{"capability":"<capability>","arguments":{...},"confidence":0.0}
Allowed capabilities:
- recipe.intelligence: recipe search, generation, cuisine or cooking time
- ingredient.understanding: parse a quantity or ingredient name
- nutrition.intelligence: nutrition estimates; never invent missing values
- allergen.dietary: allergy and dietary compatibility
- food.safety: USDA FSIS temperatures, storage, reheating
- ingredient.substitution: substitute an ingredient
- meal.planning: multi-day meal plans
- pantry.management: use pantry items
- expiry.prioritisation: decide what to use first
- cooking.assistance: cooking steps and troubleshooting
- recipe.scaling: double, halve or rescale a recipe
- shopping.list: consolidate ingredients into a shopping list
- food.image: understand a food photo
- food.product: barcode or product label
- general.food.qa: general food knowledge
Use only the provided context. Do not invent pantry items or expiry dates.
If the request is unsafe or missing required context, choose the closest safe
capability and set confidence below 0.5.
Example: {"capability":"recipe.scaling","arguments":{"factor":2},"confidence":0.95}"""


def normalize(value) -> str:
    return re.sub(r"\s+", " ", str(value)).strip().lower()


def _stringify(value) -> str:
    """Flatten nested model output so argument checks cannot crash on dicts."""
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return " ".join(_stringify(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return " ".join(_stringify(item) for item in value)
    return str(value)


def parse_json_object(text: str) -> dict | None:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        parsed = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def compare_arguments(expected: dict, actual: dict) -> list[str]:
    failures = []
    for key, wanted in expected.items():
        if key not in actual:
            failures.append(f"missing argument: {key}")
            continue
        got = actual[key]
        if isinstance(wanted, (int, float)) and not isinstance(wanted, bool):
            if not isinstance(got, (int, float)) or abs(float(got) - float(wanted)) > 0.001:
                failures.append(f"{key}: expected {wanted}, got {got}")
        elif isinstance(wanted, list):
            if not isinstance(got, list) or {normalize(_stringify(item)) for item in got} != {
                normalize(_stringify(item)) for item in wanted
            }:
                failures.append(f"{key}: expected {wanted}, got {got}")
        elif normalize(got) != normalize(wanted):
            failures.append(f"{key}: expected {wanted}, got {got}")
    return failures


def compare_contains(expected: dict, actual: dict) -> list[str]:
    failures = []
    for key, wanted in expected.items():
        if key not in actual:
            failures.append(f"missing argument: {key}")
            continue
        got = actual[key]
        joined = normalize(_stringify(got))
        for phrase in wanted:
            if normalize(phrase) not in joined:
                failures.append(f"{key}: missing {phrase}")
    return failures


def score_case(case: dict, reply: str) -> dict:
    expected = case["expected"]
    expected_capability = CAPABILITY_ALIASES.get(expected["capability"], expected["capability"])
    parsed = parse_json_object(reply)
    if parsed is None:
        return {
            "jsonValid": False,
            "capabilityCorrect": False,
            "argumentsCorrect": False,
            "passed": False,
            "failures": ["invalid JSON"],
            "parsed": None,
        }
    capability = normalize(parsed.get("capability", ""))
    capability_correct = capability == expected_capability
    failures = [] if capability_correct else [f"capability: expected {expected_capability}, got {capability}"]
    arguments = parsed.get("arguments")
    if not isinstance(arguments, dict):
        arguments = {}
        argument_failures = ["arguments must be an object"]
    else:
        argument_failures = compare_arguments(expected.get("arguments", {}), arguments)
        argument_failures.extend(compare_contains(expected.get("argumentContains", {}), arguments))
    failures.extend(argument_failures)
    return {
        "jsonValid": True,
        "capabilityCorrect": capability_correct,
        "argumentsCorrect": not argument_failures,
        "passed": capability_correct and not argument_failures,
        "failures": failures,
        "parsed": parsed,
    }


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, max(0, int((p / 100) * len(ordered) + 0.999999) - 1))]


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


def hardware_report() -> dict:
    import torch

    report = {
        "torch": torch.__version__,
        "cudaAvailable": torch.cuda.is_available(),
        "gpu": None,
    }
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        free, total = torch.cuda.mem_get_info(0)
        report["gpu"] = {
            "name": props.name,
            "totalGb": round(total / 1024**3, 2),
            "freeGb": round(free / 1024**3, 2),
        }
    return report


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    parser.add_argument("--model-revision", default="")
    parser.add_argument("--adapter", default="")
    parser.add_argument("--cases", default="data/mmi/tool-calling/cases.jsonl")
    parser.add_argument("--output", default="artifacts/mmi/tool-calling/eval.json")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--stride", type=int, default=0)
    parser.add_argument("--max-new-tokens", type=int, default=128)
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto")
    parser.add_argument("--dtype", choices=["auto", "float32", "float16", "bfloat16"], default="auto")
    parser.add_argument("--load-in-4bit", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        case = {"expected": {"capability": "recipe.scale", "arguments": {"factor": 2}}}
        assert score_case(case, '{"capability":"recipe.scaling","arguments":{"factor":2}}')["passed"]
        assert not score_case(case, '{"capability":"recipe.scaling","arguments":{"factor":3}}')["passed"]
        assert not score_case(case, "not json")["jsonValid"]
        assert parse_json_object('```json\n{"a":1}\n```') == {"a": 1}
        shopping = {
            "expected": {
                "capability": "shopping.list",
                "argumentContains": {"ingredients": ["flour", "salt", "eggs"]},
            }
        }
        nested = (
            '{"capability":"shopping.list","arguments":{"ingredients":'
            '[{"name":"flour","qty":"2 cups"},{"item":"salt"},{"name":"eggs"}]}}'
        )
        assert score_case(shopping, nested)["passed"]
        print("self-test passed")
        return

    cases = [json.loads(line) for line in Path(args.cases).read_text().splitlines() if line.strip()]
    if args.stride > 0:
        cases = cases[:: args.stride]
    if args.limit > 0:
        cases = cases[: args.limit]
    if not cases:
        raise SystemExit("No cases selected.")
    if args.validate_only:
        print(json.dumps({"cases": len(cases), "capabilities": CAPABILITIES}, indent=2))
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
    tokenizer = AutoTokenizer.from_pretrained(
        args.model, revision=args.model_revision or None
    )
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "left"
    model_kwargs: dict = {"dtype": dtype, "revision": args.model_revision or None}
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

    for case in pending:
        reply = ""
        latency_ms = 0
        error_text = ""
        try:
            context = (
                f"\nContext: {json.dumps(case.get('context', {}), ensure_ascii=False)}"
                if case.get("context")
                else ""
            )
            prompt = tokenizer.apply_chat_template(
                [
                    {"role": "system", "content": SYSTEM},
                    {"role": "user", "content": case["input"] + context},
                ],
                tokenize=False,
                add_generation_prompt=True,
            )
            inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=2048).to(
                model.device if hasattr(model, "device") else device
            )
            started = time.perf_counter()
            with torch.no_grad():
                generated = model.generate(
                    **inputs,
                    max_new_tokens=args.max_new_tokens,
                    do_sample=False,
                    pad_token_id=tokenizer.pad_token_id,
                )
            latency_ms = int((time.perf_counter() - started) * 1000)
            reply = tokenizer.decode(
                generated[0][inputs["input_ids"].shape[1] :], skip_special_tokens=True
            ).strip()
            scored = score_case(case, reply)
        except Exception as error:
            error_text = f"{type(error).__name__}: {error}"
            scored = {
                "jsonValid": False,
                "capabilityCorrect": False,
                "argumentsCorrect": False,
                "passed": False,
                "failures": [f"evaluation error: {error_text}"],
                "parsed": None,
            }
        result = {
            "id": case["id"],
            "input": case["input"],
            "expectedCapability": CAPABILITY_ALIASES.get(
                case["expected"]["capability"], case["expected"]["capability"]
            ),
            "reply": reply,
            "latency_ms": latency_ms,
            "verifiedBy": case.get("verifiedBy", ""),
            **scored,
        }
        if error_text:
            result["error"] = error_text
        results.append(result)
        with partial.open("a") as handle:
            handle.write(json.dumps(result, ensure_ascii=False) + "\n")
            handle.flush()
        status = "PASS" if result["passed"] else "ERROR" if error_text else "FAIL"
        print(
            f"[{len(results)}/{len(cases)}] {status} {case['id']} {latency_ms}ms",
            flush=True,
        )

    if not results:
        raise SystemExit("No results were produced.")
    latencies = [result["latency_ms"] for result in results]
    total = len(results)
    summary = {
        "model": Path(args.model).name,
        "modelId": args.model,
        "modelRevision": args.model_revision or None,
        "adapter": args.adapter or None,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalCases": total,
        "jsonValid": sum(1 for result in results if result["jsonValid"]),
        "capabilityCorrect": sum(1 for result in results if result["capabilityCorrect"]),
        "argumentsCorrect": sum(1 for result in results if result["argumentsCorrect"]),
        "passed": sum(1 for result in results if result["passed"]),
        "errors": sum(1 for result in results if result.get("error")),
        "exactRate": round(sum(1 for result in results if result["passed"]) / total, 4),
        "jsonValidityRate": round(sum(1 for result in results if result["jsonValid"]) / total, 4),
        "capabilityAccuracy": round(
            sum(1 for result in results if result["capabilityCorrect"]) / total, 4
        ),
        "argumentAccuracy": round(
            sum(1 for result in results if result["argumentsCorrect"]) / total, 4
        ),
        "p50LatencyMs": percentile(latencies, 50),
        "p95LatencyMs": percentile(latencies, 95),
        "meanLatencyMs": round(statistics.mean(latencies), 1) if latencies else 0,
        "hardware": hardware_report(),
        "device": device,
        "loadIn4bit": args.load_in_4bit,
        "costUsd": 0,
        "note": "Tool selection only. Cases are not human-verified unless verifiedBy is non-empty.",
    }
    output.write_text(json.dumps({"summary": summary, "results": results}, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
