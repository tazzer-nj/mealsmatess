#!/usr/bin/env python3
"""Run one controlled prompt through a local Qwen2.5 GGUF model.

Usage:
  python scripts/mmi/local_qwen_smoke.py \
    --model /path/to/qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf \
    --prompt "Give me a quick high-protein breakfast idea."

This is a local evaluation tool. It never calls a hosted AI provider and never
writes to production data.
"""

import argparse
import json
import time
from pathlib import Path

from llama_cpp import Llama


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--max-tokens", type=int, default=160)
    parser.add_argument("--context", type=int, default=2048)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()

    model_path = Path(args.model)
    if not model_path.exists():
        raise SystemExit(f"Model not found: {model_path}")

    started = time.perf_counter()
    llm = Llama(
        model_path=str(model_path),
        n_ctx=args.context,
        n_threads=args.threads,
        n_batch=128,
        verbose=False,
    )
    loaded_ms = int((time.perf_counter() - started) * 1000)

    started = time.perf_counter()
    result = llm.create_chat_completion(
        messages=[
            {
                "role": "system",
                "content": (
                    "You are Mia, MealMate's practical food assistant. Be concise, "
                    "accurate and explicit when a nutrition value is an estimate."
                ),
            },
            {"role": "user", "content": args.prompt},
        ],
        max_tokens=args.max_tokens,
        temperature=0.2,
    )
    latency_ms = int((time.perf_counter() - started) * 1000)
    choice = result["choices"][0]
    usage = result.get("usage", {})
    print(
        json.dumps(
            {
                "model": model_path.name,
                "prompt": args.prompt,
                "reply": choice["message"]["content"],
                "finish_reason": choice.get("finish_reason"),
                "load_ms": loaded_ms,
                "latency_ms": latency_ms,
                "prompt_tokens": usage.get("prompt_tokens"),
                "completion_tokens": usage.get("completion_tokens"),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
