#!/usr/bin/env python3
"""CPU-only LoRA SFT for the zero-budget MMI experiment.

This is deliberately small: Qwen2.5-0.5B-Instruct, a CC BY-SA Wikibooks SFT
set and a short run on four CPU threads. It produces a real adapter and a real
training log, not a production model. The adapter is not eligible for
promotion until the human-verified evaluation gate passes.

Example:
  python scripts/mmi/train_lora.py \
    --model /tmp/mmi/models/qwen2.5-0.5b-instruct \
    --data data/mmi/training/sft.jsonl \
    --output data/mmi/models/qwen2.5-0.5b-food-lora \
    --max-steps 40
"""

from __future__ import annotations

import argparse
import json
import random
import time
from pathlib import Path

import torch
from peft import LoraConfig, PeftModel, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer


def load_examples(path: Path, split: str, limit: int) -> list[dict]:
    rows = []
    for line in path.read_text().splitlines():
        if not line:
            continue
        row = json.loads(line)
        if row.get("split") != split:
            continue
        rows.append(row)
        if len(rows) >= limit:
            break
    return rows


def encode(tokenizer, messages: list[dict], max_length: int) -> tuple[torch.Tensor, torch.Tensor]:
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
    input_ids = encoded["input_ids"][0]
    labels = input_ids.clone()
    labels[: min(len(prompt_ids), labels.numel())] = -100
    return input_ids, labels


def collate(batch: list[tuple[torch.Tensor, torch.Tensor]], pad_id: int):
    max_len = max(item[0].numel() for item in batch)
    input_ids = torch.full((len(batch), max_len), pad_id, dtype=torch.long)
    labels = torch.full((len(batch), max_len), -100, dtype=torch.long)
    attention = torch.zeros((len(batch), max_len), dtype=torch.long)
    for index, (ids, target) in enumerate(batch):
        length = ids.numel()
        input_ids[index, :length] = ids
        labels[index, :length] = target
        attention[index, :length] = 1
    return {"input_ids": input_ids, "labels": labels, "attention_mask": attention}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--data", default="data/mmi/training/sft.jsonl")
    parser.add_argument("--output", required=True)
    parser.add_argument("--max-steps", type=int, default=40)
    parser.add_argument("--max-length", type=int, default=512)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--grad-accum", type=int, default=4)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument(
        "--license-note",
        default="Training text provenance must be reviewed before commercial deployment.",
    )
    parser.add_argument("--status", default="experimental")
    parser.add_argument(
        "--resume-from-checkpoint",
        default="",
        help="Adapter checkpoint directory to continue training from.",
    )
    parser.add_argument(
        "--checkpoint-every",
        type=int,
        default=0,
        help="Save an adapter checkpoint every N optimizer steps (0 disables).",
    )
    args = parser.parse_args()

    torch.set_num_threads(args.threads)
    random.seed(args.seed)
    torch.manual_seed(args.seed)

    tokenizer = AutoTokenizer.from_pretrained(args.model, trust_remote_code=False)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(
        args.model,
        torch_dtype=torch.float32,
        low_cpu_mem_usage=True,
    )
    model.config.use_cache = False
    model.gradient_checkpointing_enable()

    lora = LoraConfig(
        r=8,
        lora_alpha=16,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
    )
    if args.resume_from_checkpoint:
        model = PeftModel.from_pretrained(
            model, args.resume_from_checkpoint, is_trainable=True
        )
    else:
        model = get_peft_model(model, lora)
    model.print_trainable_parameters()

    examples = load_examples(Path(args.data), "train", 10_000)
    if not examples:
        raise SystemExit("No training examples found.")
    encoded = [
        encode(tokenizer, example["messages"], args.max_length) for example in examples
    ]

    optimizer = torch.optim.AdamW(
        [parameter for parameter in model.parameters() if parameter.requires_grad],
        lr=args.lr,
    )
    output_dir = Path(args.output)
    model.train()
    started = time.perf_counter()
    history = []
    running_loss = 0.0
    step = 0
    if args.resume_from_checkpoint:
        state_path = Path(args.resume_from_checkpoint) / "training-state.json"
        if state_path.exists():
            state = json.loads(state_path.read_text())
            step = int(state.get("step", 0))
            history = list(state.get("history", []))
            print(json.dumps({"resumedFrom": args.resume_from_checkpoint, "step": step}), flush=True)
    micro = 0
    optimizer.zero_grad(set_to_none=True)
    while step < args.max_steps:
        batch_items = []
        for _ in range(args.batch_size):
            batch_items.append(encoded[random.randrange(len(encoded))])
        batch = collate(batch_items, tokenizer.pad_token_id)
        outputs = model(**batch)
        loss = outputs.loss / args.grad_accum
        loss.backward()
        running_loss += float(loss.detach())
        micro += 1
        if micro % args.grad_accum == 0:
            torch.nn.utils.clip_grad_norm_(
                [parameter for parameter in model.parameters() if parameter.requires_grad],
                1.0,
            )
            optimizer.step()
            optimizer.zero_grad(set_to_none=True)
            step += 1
            if step % 5 == 0 or step == 1:
                record = {
                    "step": step,
                    "loss": round(running_loss / max(1, micro), 4),
                    "elapsedSeconds": round(time.perf_counter() - started, 1),
                }
                history.append(record)
                print(json.dumps(record), flush=True)
            if args.checkpoint_every > 0 and step % args.checkpoint_every == 0:
                checkpoint = output_dir / f"checkpoint-{step}"
                checkpoint.mkdir(parents=True, exist_ok=True)
                model.save_pretrained(checkpoint)
                tokenizer.save_pretrained(checkpoint)
                (checkpoint / "training-state.json").write_text(
                    json.dumps({"step": step, "history": history}, indent=2) + "\n"
                )
            if step >= args.max_steps:
                break

    output = output_dir
    output.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(output)
    tokenizer.save_pretrained(output)
    summary = {
        "model": Path(args.model).name,
        "adapter": str(output),
        "trainExamples": len(examples),
        "steps": step,
        "maxLength": args.max_length,
        "batchSize": args.batch_size,
        "gradAccum": args.grad_accum,
        "learningRate": args.lr,
        "threads": args.threads,
        "hardware": "local CPU, no GPU",
        "elapsedSeconds": round(time.perf_counter() - started, 1),
        "finalLoss": history[-1]["loss"] if history else None,
        "history": history,
        "licenseNote": args.license_note,
        "humanVerified": False,
        "trainingEligible": False,
        "status": args.status,
    }
    (output / "training-run.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
