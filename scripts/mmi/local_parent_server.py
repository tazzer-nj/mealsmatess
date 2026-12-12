#!/usr/bin/env python3
"""Self-hosted OpenAI-compatible chat endpoint for the Apache-2.0 Qwen models.

This is the self-hosted fallback for environments without hosted AI credits.
It binds to localhost by default. Set MMI_LOCAL_HOST=0.0.0.0 and an
MMI_LOCAL_API_KEY before exposing it outside a private network.
"""

from __future__ import annotations

import argparse
import hmac
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Iterator

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, TextIteratorStreamer

REPO_ROOT = Path(__file__).resolve().parents[2]
LOCAL_MODEL_DIR = REPO_ROOT / ".models" / "qwen2.5-0.5b-instruct"
MAX_BODY_BYTES = 1_000_000
MAX_NEW_TOKENS = int(os.environ.get("MMI_LOCAL_MAX_NEW_TOKENS", "512"))
API_KEY = os.environ.get("MMI_LOCAL_API_KEY", "").strip()
DTYPE = os.environ.get("MMI_LOCAL_DTYPE", "float32").strip()
THREADS = int(os.environ.get("MMI_LOCAL_THREADS", "4"))

model_lock = threading.Lock()
tokenizer: Any = None
model: Any = None
model_path = ""
model_name = os.environ.get("MMI_LOCAL_MODEL_NAME", "").strip()


def served_model_name() -> str:
    return model_name or Path(model_path).name or "qwen2.5-0.5b-instruct"


def default_model() -> str:
    configured = os.environ.get("MMI_LOCAL_MODEL_PATH", "").strip()
    if configured:
        return configured
    if LOCAL_MODEL_DIR.exists():
        return str(LOCAL_MODEL_DIR)
    return "Qwen/Qwen2.5-0.5B-Instruct"


def resolve_model(path: str) -> tuple[str, bool]:
    resolved = Path(path).expanduser()
    if resolved.exists():
        return str(resolved), True
    return path, False


def torch_dtype() -> torch.dtype:
    return {
        "float16": torch.float16,
        "bfloat16": torch.bfloat16,
        "float32": torch.float32,
    }.get(DTYPE, torch.float32)


def load_model(path: str) -> None:
    global tokenizer, model, model_path
    source, is_local = resolve_model(path)
    started = time.time()
    tokenizer = AutoTokenizer.from_pretrained(source, local_files_only=is_local)
    model = AutoModelForCausalLM.from_pretrained(
        source,
        local_files_only=is_local,
        dtype=torch_dtype(),
    )
    model.eval()
    torch.set_num_threads(max(1, THREADS))
    model_path = source
    print(
        f"[MMI local] loaded {source} in {round(time.time() - started, 1)}s "
        f"(dtype={DTYPE}, threads={THREADS})",
        flush=True,
    )


def parse_request(payload: dict[str, Any]) -> tuple[list[dict[str, str]], int, float, bool]:
    requested_model = payload.get("model")
    if requested_model is not None and (
        not isinstance(requested_model, str) or requested_model != served_model_name()
    ):
        raise ValueError("model_not_served")

    messages = payload.get("messages")
    if not isinstance(messages, list) or not messages:
        raise ValueError("messages must be a non-empty array")
    clean_messages: list[dict[str, str]] = []
    for message in messages:
        if not isinstance(message, dict):
            raise ValueError("each message must be an object")
        role = message.get("role")
        content = message.get("content")
        if role not in {"system", "user", "assistant"} or not isinstance(content, str):
            raise ValueError("invalid message role or content")
        clean_messages.append({"role": role, "content": content[:8_000]})

    requested = payload.get("max_tokens", 160)
    if isinstance(requested, bool) or not isinstance(requested, int):
        raise ValueError("max_tokens must be an integer")
    max_new_tokens = max(1, min(MAX_NEW_TOKENS, requested))
    temperature = payload.get("temperature", 0)
    if isinstance(temperature, bool) or not isinstance(temperature, (int, float)):
        raise ValueError("temperature must be a number")
    temperature = float(temperature)
    if temperature < 0 or temperature > 2:
        raise ValueError("temperature must be between 0 and 2")
    stream = payload.get("stream", False)
    if not isinstance(stream, bool):
        raise ValueError("stream must be a boolean")
    return clean_messages, max_new_tokens, temperature, stream


def prompt_for(messages: list[dict[str, str]]) -> str:
    return tokenizer.apply_chat_template(
        messages,
        tokenize=False,
        add_generation_prompt=True,
    )


def generation_kwargs(prompt: str, max_new_tokens: int, temperature: float) -> dict[str, Any]:
    inputs = tokenizer(prompt, return_tensors="pt")
    kwargs: dict[str, Any] = {
        **inputs,
        "max_new_tokens": max_new_tokens,
        "do_sample": temperature > 0,
        "pad_token_id": tokenizer.eos_token_id,
    }
    if temperature > 0:
        kwargs["temperature"] = temperature
    return kwargs


def generate_text(payload: dict[str, Any]) -> dict[str, Any]:
    messages, max_new_tokens, temperature, _ = parse_request(payload)
    prompt = prompt_for(messages)
    kwargs = generation_kwargs(prompt, max_new_tokens, temperature)
    started = time.time()
    with model_lock, torch.inference_mode():
        output = model.generate(**kwargs)
    generated = output[0][kwargs["input_ids"].shape[1] :]
    text = tokenizer.decode(generated, skip_special_tokens=True).strip()
    if not text:
        raise ValueError("empty model response")
    return completion_payload(
        text=text,
        model_name=payload.get("model") or model_path,
        created=int(started),
        prompt_tokens=int(kwargs["input_ids"].shape[1]),
        completion_tokens=int(generated.shape[0]),
    )


def stream_text(payload: dict[str, Any]) -> Iterator[str]:
    messages, max_new_tokens, temperature, _ = parse_request(payload)
    prompt = prompt_for(messages)
    kwargs = generation_kwargs(prompt, max_new_tokens, temperature)
    streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True)
    kwargs["streamer"] = streamer
    errors: list[BaseException] = []

    def run() -> None:
        try:
            with torch.inference_mode():
                model.generate(**kwargs)
        except BaseException as error:  # noqa: BLE001 - surfaced to the caller below
            errors.append(error)

    thread = threading.Thread(target=run, daemon=True)
    with model_lock:
        thread.start()
        try:
            for text in streamer:
                if text:
                    yield text
        finally:
            thread.join(timeout=5)
    if errors:
        raise errors[0]


def completion_payload(
    *,
    text: str,
    model_name: str,
    created: int,
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
) -> dict[str, Any]:
    return {
        "id": f"local-{int(time.time() * 1000)}",
        "object": "chat.completion",
        "created": created,
        "model": model_name,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
        "usage": {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        },
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "MMILocal/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        print(f"[MMI local] {self.address_string()} {fmt % args}", flush=True)

    def authorized(self) -> bool:
        if not API_KEY:
            return True
        header = self.headers.get("Authorization", "")
        return hmac.compare_digest(header, f"Bearer {API_KEY}")

    def send_json(self, status: int, body: dict[str, Any]) -> None:
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        if not self.authorized():
            self.send_json(401, {"error": "unauthorized"})
            return
        if self.path == "/health":
            self.send_json(
                200,
                {
                    "status": "ok" if model is not None else "loading",
                    "ready": model is not None,
                    "model": served_model_name(),
                    "engine": "transformers",
                    "streaming": True,
                },
            )
            return
        if self.path == "/ready":
            if model is None:
                self.send_json(
                    503,
                    {
                        "status": "loading",
                        "ready": False,
                        "model": served_model_name(),
                        "engine": "transformers",
                    },
                )
            else:
                self.send_json(
                    200,
                    {
                        "status": "ready",
                        "ready": True,
                        "model": served_model_name(),
                        "engine": "transformers",
                        "streaming": True,
                    },
                )
            return
        if self.path in {"/v1/models", "/v1/models/"}:
            self.send_json(
                200,
                {
                    "object": "list",
                    "data": [
                        {
                            "id": served_model_name(),
                            "object": "model",
                            "created": int(time.time()),
                            "owned_by": "mealmate",
                        }
                    ],
                },
            )
            return
        self.send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path not in {"/v1/chat/completions", "/chat/completions"}:
            self.send_json(404, {"error": "not_found"})
            return
        if not self.authorized():
            self.send_json(401, {"error": "unauthorized"})
            return
        if "application/json" not in self.headers.get("Content-Type", "").lower():
            self.send_json(415, {"error": "unsupported_media_type"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(413, {"error": "invalid_body_size"})
            return
        try:
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError("request body must be an object")
            _, _, _, stream = parse_request(payload)
            if stream:
                self.stream_response(payload)
            else:
                self.send_json(200, generate_text(payload))
        except (ValueError, TypeError) as error:
            self.send_json(400, {"error": "invalid_request", "message": str(error)[:200]})
        except Exception as error:  # pragma: no cover - defensive
            print(f"[MMI local] generation failed: {type(error).__name__}", flush=True)
            self.send_json(503, {"error": "generation_failed"})

    def stream_response(self, payload: dict[str, Any]) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "close")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.close_connection = True
        model_name = served_model_name()
        created = int(time.time())
        emitted = False
        completed = False
        try:
            for text in stream_text(payload):
                emitted = True
                frame = {
                    "id": f"local-{int(time.time() * 1000)}",
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": model_name,
                    "choices": [{"index": 0, "delta": {"content": text}, "finish_reason": None}],
                }
                self.wfile.write(f"data: {json.dumps(frame)}\n\n".encode("utf-8"))
                self.wfile.flush()
            final = {
                "id": f"local-{int(time.time() * 1000)}",
                "object": "chat.completion.chunk",
                "created": created,
                "model": model_name,
                "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
            }
            self.wfile.write(f"data: {json.dumps(final)}\n\ndata: [DONE]\n\n".encode("utf-8"))
            self.wfile.flush()
            completed = True
        except Exception as error:  # pragma: no cover - defensive
            print(f"[MMI local] streaming failed: {type(error).__name__}", flush=True)
            if not emitted:
                self.wfile.write(
                    f'data: {json.dumps({"error": "generation_failed"})}\n\ndata: [DONE]\n\n'.encode(
                        "utf-8"
                    )
                )
                self.wfile.flush()
        finally:
            if emitted and not completed:
                try:
                    self.wfile.write(b"data: [DONE]\n\n")
                    self.wfile.flush()
                except OSError:
                    pass


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=default_model())
    parser.add_argument("--host", default=os.environ.get("MMI_LOCAL_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("MMI_LOCAL_PORT", "8000")))
    args = parser.parse_args()
    load_model(args.model)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"[MMI local] listening on http://{args.host}:{args.port}/v1", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
