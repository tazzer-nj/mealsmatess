#!/usr/bin/env python3
"""Local OpenAI-compatible chat endpoint for the Apache-2.0 Qwen2.5-0.5B model.

This is a development fallback for environments without a hosted parent key.
It binds to localhost by default and is never used unless MMI_LOCAL_ENDPOINT is set.
"""

from __future__ import annotations

import argparse
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

DEFAULT_MODEL = str(Path(__file__).resolve().parents[2] / ".models" / "qwen2.5-0.5b-instruct")
MAX_BODY_BYTES = 1_000_000
MAX_NEW_TOKENS = 256

model_lock = threading.Lock()
tokenizer: Any = None
model: Any = None
model_path = ""


def load_model(path: str) -> None:
    global tokenizer, model, model_path
    resolved = Path(path)
    if not resolved.exists():
        raise SystemExit(
            f"Local model not found at {resolved}. Set MMI_LOCAL_MODEL_PATH or pass --model."
        )
    started = time.time()
    tokenizer = AutoTokenizer.from_pretrained(str(resolved), local_files_only=True)
    model = AutoModelForCausalLM.from_pretrained(
        str(resolved),
        local_files_only=True,
        dtype=torch.float32,
    )
    model.eval()
    model_path = str(resolved)
    print(
        f"[MMI local] loaded {resolved} in {round(time.time() - started, 1)}s",
        flush=True,
    )


def completion(payload: dict[str, Any]) -> dict[str, Any]:
    messages = payload.get("messages")
    if not isinstance(messages, list) or not messages:
        raise ValueError("messages must be a non-empty array")
    clean_messages = []
    for message in messages:
        if not isinstance(message, dict):
            raise ValueError("each message must be an object")
        role = message.get("role")
        content = message.get("content")
        if role not in {"system", "user", "assistant"} or not isinstance(content, str):
            raise ValueError("invalid message role or content")
        clean_messages.append({"role": role, "content": content[:8_000]})

    requested = payload.get("max_tokens", 160)
    max_new_tokens = max(1, min(MAX_NEW_TOKENS, int(requested)))
    temperature = float(payload.get("temperature", 0))
    prompt = tokenizer.apply_chat_template(
        clean_messages,
        tokenize=False,
        add_generation_prompt=True,
    )
    inputs = tokenizer(prompt, return_tensors="pt")
    started = time.time()
    with model_lock, torch.inference_mode():
        output = model.generate(
            **inputs,
            max_new_tokens=max_new_tokens,
            do_sample=temperature > 0,
            temperature=max(0.01, temperature),
            pad_token_id=tokenizer.eos_token_id,
        )
    generated = output[0][inputs["input_ids"].shape[1] :]
    text = tokenizer.decode(generated, skip_special_tokens=True).strip()
    if not text:
        raise ValueError("empty model response")
    return {
        "id": f"local-{int(started * 1000)}",
        "object": "chat.completion",
        "created": int(started),
        "model": payload.get("model") or model_path,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
        "usage": {
            "prompt_tokens": int(inputs["input_ids"].shape[1]),
            "completion_tokens": int(generated.shape[0]),
            "total_tokens": int(inputs["input_ids"].shape[1] + generated.shape[0]),
        },
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "MMILocal/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        print(f"[MMI local] {self.address_string()} {fmt % args}", flush=True)

    def send_json(self, status: int, body: dict[str, Any]) -> None:
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self.send_json(
                200,
                {
                    "status": "ok" if model is not None else "loading",
                    "model": model_path,
                    "engine": "transformers",
                },
            )
            return
        self.send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/v1/chat/completions":
            self.send_json(404, {"error": "not_found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(413, {"error": "invalid_body_size"})
            return
        try:
            payload = json.loads(self.rfile.read(length))
            result = completion(payload)
            self.send_json(200, result)
        except (ValueError, TypeError) as error:
            self.send_json(400, {"error": "invalid_request", "message": str(error)[:200]})
        except Exception as error:  # pragma: no cover - defensive
            print(f"[MMI local] generation failed: {type(error).__name__}", flush=True)
            self.send_json(503, {"error": "generation_failed"})


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--model",
        default=os.environ.get("MMI_LOCAL_MODEL_PATH", DEFAULT_MODEL),
    )
    parser.add_argument("--host", default=os.environ.get("MMI_LOCAL_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("MMI_LOCAL_PORT", "8000")))
    args = parser.parse_args()
    load_model(args.model)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"[MMI local] listening on http://{args.host}:{args.port}/v1", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
