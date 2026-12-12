#!/usr/bin/env python3
"""Measure held-out SFT loss for a base model and an optional LoRA adapter."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer


def resolve_dtype(name: str):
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


def encode(tokenizer, messages: list[dict], max_length: int):
    prompt = tokenizer.apply_chat_template(
        messages[:-1], tokenize=False, add_generation_prompt=True
    )
    full = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)
    prompt_ids = tokenizer(prompt, add_special_tokens=False)["input_ids"]
    encoded = tokenizer(
        full,
        add_special_tokens=False,
        truncation=True,
        max_length=max_length,
        return_tensors="pt",
    )
    input_ids = encoded["input_ids"]
    labels = input_ids.clone()
    labels[:, : min(len(prompt_ids), labels.shape[1])] = -100
    return input_ids, labels, encoded["attention_mask"]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--model-revision", default="")
    parser.add_argument("--adapter")
    parser.add_argument("--data", default="data/mmi/training/sft.jsonl")
    parser.add_argument("--split", default="test")
    parser.add_argument("--max-length", type=int, default=384)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto")
    parser.add_argument("--dtype", choices=["auto", "float32", "float16", "bfloat16"], default="auto")
    parser.add_argument("--load-in-4bit", action="store_true")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    torch.set_num_threads(args.threads)
    device = args.device
    if device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda" and not torch.cuda.is_available():
        raise SystemExit("CUDA requested but no GPU is available.")
    if device == "cpu" and args.load_in_4bit:
        raise SystemExit("4-bit loading requires a CUDA GPU.")

    dtype = resolve_dtype(args.dtype)
    rows = [
        json.loads(line)
        for line in Path(args.data).read_text().splitlines()
        if line and json.loads(line).get("split") == args.split
    ]
    tokenizer = AutoTokenizer.from_pretrained(
        args.model, revision=args.model_revision or None
    )
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    model_kwargs: dict = {"torch_dtype": dtype, "revision": args.model_revision or None}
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
        model = PeftModel.from_pretrained(model, args.adapter)
    if not args.load_in_4bit:
        model = model.to(device)
    model.eval()
    model_device = next(model.parameters()).device

    losses = []
    for row in rows:
        input_ids, labels, attention = encode(tokenizer, row["messages"], args.max_length)
        input_ids = input_ids.to(model_device)
        labels = labels.to(model_device)
        attention = attention.to(model_device)
        with torch.no_grad():
            output = model(input_ids=input_ids, labels=labels, attention_mask=attention)
        losses.append(float(output.loss))
    hardware = {
        "device": device,
        "dtype": str(dtype).replace("torch.", ""),
        "loadIn4bit": args.load_in_4bit,
        "torch": torch.__version__,
        "cudaAvailable": torch.cuda.is_available(),
    }
    if torch.cuda.is_available():
        hardware["gpu"] = torch.cuda.get_device_name(0)
        hardware["maxMemoryAllocatedGb"] = round(torch.cuda.max_memory_allocated() / 1024**3, 2)
    summary = {
        "model": Path(args.model).name,
        "modelRevision": args.model_revision or None,
        "adapter": args.adapter,
        "split": args.split,
        "examples": len(losses),
        "meanLoss": round(sum(losses) / len(losses), 4) if losses else None,
        "perplexity": round(math.exp(sum(losses) / len(losses)), 4) if losses else None,
        "hardware": hardware,
    }
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
