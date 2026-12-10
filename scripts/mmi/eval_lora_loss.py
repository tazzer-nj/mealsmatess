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
    parser.add_argument("--adapter")
    parser.add_argument("--data", default="data/mmi/training/sft.jsonl")
    parser.add_argument("--split", default="test")
    parser.add_argument("--max-length", type=int, default=384)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    torch.set_num_threads(args.threads)
    rows = [
        json.loads(line)
        for line in Path(args.data).read_text().splitlines()
        if line and json.loads(line).get("split") == args.split
    ]
    tokenizer = AutoTokenizer.from_pretrained(args.model)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.float32)
    if args.adapter:
        model = PeftModel.from_pretrained(model, args.adapter)
    model.eval()

    losses = []
    for row in rows:
        input_ids, labels, attention = encode(tokenizer, row["messages"], args.max_length)
        with torch.no_grad():
            output = model(input_ids=input_ids, labels=labels, attention_mask=attention)
        losses.append(float(output.loss))
    summary = {
        "model": Path(args.model).name,
        "adapter": args.adapter,
        "split": args.split,
        "examples": len(losses),
        "meanLoss": round(sum(losses) / len(losses), 4) if losses else None,
        "perplexity": round(math.exp(sum(losses) / len(losses)), 4) if losses else None,
        "hardware": "local CPU, no GPU",
    }
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
