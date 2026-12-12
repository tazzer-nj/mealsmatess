#!/usr/bin/env python3
"""QLoRA SFT for MMI on a free notebook GPU.

This is a real training script, not a simulated result. It writes checkpoints,
a JSONL loss log and a final training-run.json. It never promotes a model:
promotion requires human-verified evaluation and a cleared data licence.

Example:
  python scripts/mmi/train_qlora.py \
    --model Qwen/Qwen2.5-7B-Instruct \
    --data data/mmi/training/sft.jsonl \
    --output artifacts/mmi/qlora/qwen2.5-7b-pilot \
    --max-steps 40 --save-steps 10 --resume
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_rows(path: Path, split: str, limit: int) -> list[dict]:
    rows = []
    for line in path.read_text().splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if split and row.get("split") != split:
            continue
        rows.append(row)
        if limit and len(rows) >= limit:
            break
    return rows


def validate_rows(rows: list[dict]) -> list[str]:
    problems = []
    for row in rows:
        messages = row.get("messages")
        if not isinstance(messages, list) or len(messages) < 2:
            problems.append(f"{row.get('id', '<unknown>')}: missing messages")
            continue
        roles = {message.get("role") for message in messages if isinstance(message, dict)}
        if "user" not in roles or "assistant" not in roles:
            problems.append(f"{row.get('id', '<unknown>')}: missing user/assistant")
    return problems


def latest_checkpoint(output_dir: Path) -> str | None:
    checkpoints = []
    for path in output_dir.glob("checkpoint-*"):
        try:
            step = int(path.name.rsplit("-", 1)[1])
        except (IndexError, ValueError):
            continue
        checkpoints.append((step, path))
    return str(max(checkpoints)[1]) if checkpoints else None


def tokenize_rows(rows: list[dict], tokenizer, max_length: int) -> list[dict]:
    encoded_rows = []
    for row in rows:
        messages = row["messages"]
        prompt_text = tokenizer.apply_chat_template(
            messages[:-1], tokenize=False, add_generation_prompt=True
        )
        full_text = tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=False
        )
        prompt_ids = tokenizer(prompt_text, add_special_tokens=False)["input_ids"]
        encoded = tokenizer(
            full_text,
            add_special_tokens=False,
            truncation=True,
            max_length=max_length,
        )
        labels = list(encoded["input_ids"])
        for index in range(min(len(prompt_ids), len(labels))):
            labels[index] = -100
        encoded_rows.append(
            {
                "input_ids": encoded["input_ids"],
                "attention_mask": encoded["attention_mask"],
                "labels": labels,
            }
        )
    return encoded_rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    parser.add_argument("--model-revision", default="")
    parser.add_argument("--data", default="data/mmi/training/sft.jsonl")
    parser.add_argument("--eval-data", default="")
    parser.add_argument("--output", default="artifacts/mmi/qlora/qwen2.5-7b-pilot")
    parser.add_argument("--train-split", default="train")
    parser.add_argument("--eval-split", default="validation")
    parser.add_argument("--max-records", type=int, default=0)
    parser.add_argument("--max-length", type=int, default=1024)
    parser.add_argument("--max-steps", type=int, default=40)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--grad-accum", type=int, default=8)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--epochs", type=float, default=1.0)
    parser.add_argument("--save-steps", type=int, default=10)
    parser.add_argument("--save-total-limit", type=int, default=2)
    parser.add_argument("--logging-steps", type=int, default=1)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lora-alpha", type=int, default=32)
    parser.add_argument("--lora-dropout", type=float, default=0.05)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--dtype", choices=["auto", "float16", "bfloat16"], default="auto")
    parser.add_argument("--device-map", choices=["auto", "none"], default="auto")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--resume-from-checkpoint", default="")
    parser.add_argument("--license-note", default="Data provenance must be reviewed before promotion.")
    parser.add_argument("--license-cleared", action="store_true")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()

    data_path = Path(args.data)
    if not data_path.exists():
        raise SystemExit(f"Data not found: {data_path}")
    train_rows = load_rows(data_path, args.train_split, args.max_records)
    if not train_rows:
        raise SystemExit("No training rows found.")
    problems = validate_rows(train_rows)
    if problems:
        raise SystemExit("Invalid training rows: " + "; ".join(problems[:5]))

    eval_rows = []
    if args.eval_data:
        eval_path = Path(args.eval_data)
        if not eval_path.exists():
            raise SystemExit(f"Eval data not found: {eval_path}")
        eval_rows = load_rows(eval_path, "", 0)
    else:
        eval_rows = load_rows(data_path, args.eval_split, 0)

    if args.validate_only:
        print(
            json.dumps(
                {
                    "model": args.model,
                    "modelRevision": args.model_revision or None,
                    "data": str(data_path),
                    "dataSha256": file_sha256(data_path),
                    "trainRows": len(train_rows),
                    "evalRows": len(eval_rows),
                    "maxLength": args.max_length,
                    "batchSize": args.batch_size,
                    "gradAccum": args.grad_accum,
                    "maxSteps": args.max_steps,
                    "lora": {"r": args.lora_r, "alpha": args.lora_alpha},
                    "licenseCleared": args.license_cleared,
                    "promotionEligible": False,
                },
                indent=2,
            )
        )
        return

    import torch

    if not torch.cuda.is_available():
        raise SystemExit(
            "QLoRA requires a CUDA GPU. Use a free Kaggle or Colab GPU runtime, "
            "or run --validate-only on CPU."
        )

    from datasets import Dataset
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import (
        AutoModelForCausalLM,
        AutoTokenizer,
        BitsAndBytesConfig,
        DataCollatorForSeq2Seq,
        Trainer,
        TrainingArguments,
        TrainerCallback,
    )

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    started = time.time()

    tokenizer = AutoTokenizer.from_pretrained(
        args.model, revision=args.model_revision or None
    )
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token

    if args.dtype == "auto":
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    else:
        dtype = getattr(torch, args.dtype)
    quantization = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=dtype,
        bnb_4bit_use_double_quant=True,
    )
    model = AutoModelForCausalLM.from_pretrained(
        args.model,
        quantization_config=quantization,
        device_map="auto" if args.device_map == "auto" else None,
        torch_dtype=dtype,
        revision=args.model_revision or None,
    )
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    lora = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=args.lora_dropout,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=[
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
    )
    model = get_peft_model(model, lora)
    model.print_trainable_parameters()

    train_dataset = Dataset.from_list(tokenize_rows(train_rows, tokenizer, args.max_length))
    eval_dataset = (
        Dataset.from_list(tokenize_rows(eval_rows, tokenizer, args.max_length))
        if eval_rows
        else None
    )

    class JsonlLogCallback(TrainerCallback):
        def on_log(self, _args, state, _control, logs=None, **kwargs):
            if not logs:
                return
            record = {"step": state.global_step, "epoch": state.epoch, **logs}
            with (output_dir / "training-log.jsonl").open("a") as handle:
                handle.write(json.dumps(record) + "\n")

    training_args = TrainingArguments(
        output_dir=str(output_dir),
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=args.grad_accum,
        learning_rate=args.lr,
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        logging_steps=args.logging_steps,
        save_steps=args.save_steps,
        save_total_limit=args.save_total_limit,
        gradient_checkpointing=True,
        bf16=dtype == torch.bfloat16,
        fp16=dtype == torch.float16,
        optim="paged_adamw_8bit",
        report_to="none",
        seed=args.seed,
        remove_unused_columns=False,
        dataloader_pin_memory=False,
        save_safetensors=True,
    )
    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=train_dataset,
        eval_dataset=eval_dataset,
        data_collator=DataCollatorForSeq2Seq(
            tokenizer, padding=True, label_pad_token_id=-100
        ),
        callbacks=[JsonlLogCallback()],
    )

    resume_checkpoint = args.resume_from_checkpoint or (latest_checkpoint(output_dir) if args.resume else None)
    print(json.dumps({"resumeFromCheckpoint": resume_checkpoint}, indent=2), flush=True)
    train_result = trainer.train(resume_from_checkpoint=resume_checkpoint)

    adapter_dir = output_dir / "adapter"
    model.save_pretrained(adapter_dir)
    tokenizer.save_pretrained(adapter_dir)

    eval_metrics = trainer.evaluate() if eval_dataset is not None else {}
    summary = {
        "model": args.model,
        "modelRevision": args.model_revision or None,
        "adapter": str(adapter_dir),
        "data": str(data_path),
        "dataSha256": file_sha256(data_path),
        "trainRows": len(train_rows),
        "evalRows": len(eval_rows),
        "steps": int(train_result.global_step),
        "maxLength": args.max_length,
        "batchSize": args.batch_size,
        "gradAccum": args.grad_accum,
        "learningRate": args.lr,
        "lora": {"r": args.lora_r, "alpha": args.lora_alpha, "dropout": args.lora_dropout},
        "dtype": str(dtype).replace("torch.", ""),
        "deviceMap": args.device_map,
        "hardware": {
            "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
            "gpuCount": torch.cuda.device_count() if torch.cuda.is_available() else 0,
            "vramGb": round(torch.cuda.get_device_properties(0).total_memory / 1024**3, 2)
            if torch.cuda.is_available()
            else None,
            "torch": torch.__version__,
        },
        "elapsedSeconds": round(time.time() - started, 1),
        "trainMetrics": train_result.metrics,
        "evalMetrics": eval_metrics,
        "resumeFromCheckpoint": resume_checkpoint,
        "licenseNote": args.license_note,
        "licenseCleared": args.license_cleared,
        "humanVerified": False,
        "promotionEligible": False,
        "status": "experimental",
    }
    (output_dir / "training-run.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
