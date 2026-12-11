#!/usr/bin/env python3
"""Generate the Kaggle and Colab zero-cost MMI notebooks.

The notebooks are thin wrappers around repository scripts. Generated files are
committed so a user can upload them directly to Kaggle or Colab.
"""

from __future__ import annotations

import json
from pathlib import Path


def code(source: str) -> dict:
    return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": source.strip("\n").splitlines(keepends=True)}


def markdown(source: str) -> dict:
    return {"cell_type": "markdown", "metadata": {}, "source": source.strip("\n").splitlines(keepends=True)}


def notebook(cells: list[dict]) -> dict:
    return {
        "cells": cells,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python", "version": "3.11"},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


INTRO = """# MMI zero-cost GPU development

This notebook uses **free compute only**. It never starts a paid instance, opens a billing flow, or stores a credential in the notebook.

- Primary: Kaggle Notebooks (GPU T4/P100 if available).
- Fallback: Google Colab free tier.
- Production serving must remain independent of Kaggle and Colab.

The first cells check the actual GPU, VRAM, RAM and disk before loading a model. If the selected model does not fit, stop and choose a smaller model. Do not click a paid upgrade.
"""

RULES = """## Rules for this run

1. Run the environment check first and keep the JSON report.
2. Use `--limit` for smoke tests before a full run.
3. Save checkpoints and partial results under the artifact directory.
4. If the notebook disconnects, rerun the setup cells and use `--resume`.
5. A model is not trained or promoted unless `training-run.json` and the evaluation report exist.
6. Do not put API keys, HF tokens or account passwords in a cell.
"""


def kaggle_cells() -> list[dict]:
    return [
        markdown(INTRO),
        markdown(RULES),
        code(
            """
import json, os, platform, shutil, subprocess, sys
from pathlib import Path

WORK = Path("/kaggle/working")
REPO_DIR = WORK / "mealsmatess"
ARTIFACTS = WORK / "mmi-artifacts"
ARTIFACTS.mkdir(parents=True, exist_ok=True)
print(json.dumps({"work": str(WORK), "repo": str(REPO_DIR), "artifacts": str(ARTIFACTS)}, indent=2))
print(json.dumps({"python": sys.version.split()[0], "cpu": os.cpu_count()}, indent=2))
"""
        ),
        code(
            """
!nvidia-smi || echo "No NVIDIA GPU visible. Stop and use a GPU runtime if you need training."
"""
        ),
        code(
            """
!git clone --depth 1 https://github.com/tazzer-nj/mealsmatess.git /kaggle/working/mealsmatess 2>/dev/null || true
%cd /kaggle/working/mealsmatess
!git log -1 --oneline
"""
        ),
        code(
            """
# Kaggle images already include torch. Do not reinstall it.
%pip install -q -U transformers peft bitsandbytes accelerate datasets trl sentencepiece
"""
        ),
        code(
            """
!python scripts/mmi/zero_cost/check_environment.py --model qwen2.5-7b --seq-length 1024 --batch-size 1 --output /kaggle/working/mmi-artifacts/environment.json
"""
        ),
        markdown("## Stage 1 — validate and shard the dataset"),
        code(
            """
!python scripts/mmi/zero_cost/prepare_dataset_batches.py \
  --input data/mmi/training/sft.jsonl \
  --output-dir /kaggle/working/mmi-artifacts/dataset-batches \
  --shard-size 500 --val-fraction 0.05 --test-fraction 0.05
"""
        ),
        markdown("## Stage 2 — benchmark the base parent model"),
        code(
            """
# Smoke test first. Ten cases are enough to prove the model loads and generates.
!python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 10 --max-new-tokens 128 \
  --output /kaggle/working/mmi-artifacts/bench/base-smoke.json
"""
        ),
        code(
            """
# Full candidate run. Resume after a disconnect with --resume.
# This can take hours on a free GPU. Run it only after the smoke test passes.
!python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 0 --max-new-tokens 256 --resume \
  --output /kaggle/working/mmi-artifacts/bench/base-full.json
"""
        ),
        markdown("## Stage 3 — tool-calling evaluation"),
        code(
            """
!python scripts/mmi/run_tool_calling_eval.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 30 --resume \
  --output /kaggle/working/mmi-artifacts/tool-calling/base.json
"""
        ),
        markdown("## Stage 4 — QLoRA feasibility and training"),
        code(
            """
!python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output /kaggle/working/mmi-artifacts/qlora/qwen2.5-7b-pilot \
  --max-length 1024 --batch-size 1 --grad-accum 8 \
  --max-steps 40 --save-steps 10 --save-total-limit 2 --resume \
  --validate-only
"""
        ),
        code(
            """
# Real training. It writes checkpoints and training-run.json. Do not claim
# success unless those files exist and the evaluation improves over baseline.
!python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output /kaggle/working/mmi-artifacts/qlora/qwen2.5-7b-pilot \
  --max-length 1024 --batch-size 1 --grad-accum 8 \
  --max-steps 40 --save-steps 10 --save-total-limit 2 --resume
"""
        ),
        markdown("## Stage 5 — evaluate the adapter against the baseline"),
        code(
            """
!python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --adapter /kaggle/working/mmi-artifacts/qlora/qwen2.5-7b-pilot/adapter \
  --load-in-4bit --device cuda --limit 50 --max-new-tokens 256 --resume \
  --output /kaggle/working/mmi-artifacts/bench/qlora-50.json
"""
        ),
        markdown("## Stage 6 — persist the evidence"),
        code(
            """
# Kaggle persists /kaggle/working when you use Save Version. Download this zip
# before the session ends if you need a local copy.
!cd /kaggle/working && zip -r mmi-artifacts.zip mmi-artifacts >/dev/null && ls -lh mmi-artifacts.zip
"""
        ),
    ]


def colab_cells() -> list[dict]:
    return [
        markdown(INTRO.replace("Kaggle Notebooks", "Google Colab free tier").replace("Primary: Kaggle", "Primary: Colab").replace("Fallback: Google Colab free tier.", "Fallback: Kaggle.")),
        markdown(RULES),
        code(
            """
import json, os, sys
from pathlib import Path

REPO_DIR = Path("/content/mealsmatess")
ARTIFACTS = Path("/content/drive/MyDrive/mmi-artifacts")
print(json.dumps({"repo": str(REPO_DIR), "artifacts": str(ARTIFACTS)}, indent=2))
print(json.dumps({"python": sys.version.split()[0], "cpu": os.cpu_count()}, indent=2))
"""
        ),
        code(
            """
!nvidia-smi || echo "No NVIDIA GPU visible. Stop and use a GPU runtime if you need training."
"""
        ),
        code(
            """
# Optional: mount Drive so artifacts survive a disconnect.
# If you do not want Drive access, skip this cell and set ARTIFACTS=/content/mmi-artifacts.
from google.colab import drive
drive.mount('/content/drive')
ARTIFACTS = Path('/content/drive/MyDrive/mmi-artifacts')
ARTIFACTS.mkdir(parents=True, exist_ok=True)
print(ARTIFACTS)
"""
        ),
        code(
            """
!git clone --depth 1 https://github.com/tazzer-nj/mealsmatess.git /content/mealsmatess 2>/dev/null || true
%cd /content/mealsmatess
!git log -1 --oneline
"""
        ),
        code(
            """
# Colab images already include torch. Do not reinstall it.
%pip install -q -U transformers peft bitsandbytes accelerate datasets trl sentencepiece
"""
        ),
        code(
            """
!python scripts/mmi/zero_cost/check_environment.py --model qwen2.5-7b --seq-length 1024 --batch-size 1 --output /content/drive/MyDrive/mmi-artifacts/environment.json
"""
        ),
        markdown("## Stage 1 — validate and shard the dataset"),
        code(
            """
!python scripts/mmi/zero_cost/prepare_dataset_batches.py \
  --input data/mmi/training/sft.jsonl \
  --output-dir /content/drive/MyDrive/mmi-artifacts/dataset-batches \
  --shard-size 500 --val-fraction 0.05 --test-fraction 0.05
"""
        ),
        markdown("## Stage 2 — benchmark the base parent model"),
        code(
            """
!python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 10 --max-new-tokens 128 \
  --output /content/drive/MyDrive/mmi-artifacts/bench/base-smoke.json
"""
        ),
        markdown("## Stage 3 — tool-calling evaluation"),
        code(
            """
!python scripts/mmi/run_tool_calling_eval.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --load-in-4bit --device cuda --limit 30 --resume \
  --output /content/drive/MyDrive/mmi-artifacts/tool-calling/base.json
"""
        ),
        markdown("## Stage 4 — QLoRA feasibility and training"),
        code(
            """
!python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output /content/drive/MyDrive/mmi-artifacts/qlora/qwen2.5-7b-pilot \
  --max-length 1024 --batch-size 1 --grad-accum 8 \
  --max-steps 40 --save-steps 10 --save-total-limit 2 --resume \
  --validate-only
"""
        ),
        code(
            """
!python scripts/mmi/train_qlora.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --data data/mmi/training/sft.jsonl \
  --output /content/drive/MyDrive/mmi-artifacts/qlora/qwen2.5-7b-pilot \
  --max-length 1024 --batch-size 1 --grad-accum 8 \
  --max-steps 40 --save-steps 10 --save-total-limit 2 --resume
"""
        ),
        markdown("## Stage 5 — evaluate the adapter against the baseline"),
        code(
            """
!python scripts/mmi/run_transformers_benchmark.py \
  --model Qwen/Qwen2.5-7B-Instruct \
  --adapter /content/drive/MyDrive/mmi-artifacts/qlora/qwen2.5-7b-pilot/adapter \
  --load-in-4bit --device cuda --limit 50 --max-new-tokens 256 --resume \
  --output /content/drive/MyDrive/mmi-artifacts/bench/qlora-50.json
"""
        ),
        markdown("## Stage 6 — persist the evidence"),
        code(
            """
# Drive persists automatically. Keep the environment, benchmark, tool-calling
# and training-run JSON files together as the evidence bundle.
!find /content/drive/MyDrive/mmi-artifacts -maxdepth 3 -type f -printf '%p %k KB\\n' | sort | head -50
"""
        ),
    ]


def use_artifact_variable(cells: list[dict], old_path: str) -> None:
    for cell in cells:
        if cell["cell_type"] != "code":
            continue
        source = "".join(cell["source"]).replace(old_path, "{ARTIFACTS}")
        cell["source"] = source.splitlines(keepends=True)


def main() -> None:
    output = Path("notebooks")
    output.mkdir(parents=True, exist_ok=True)
    kaggle = kaggle_cells()
    colab = colab_cells()
    use_artifact_variable(kaggle, "/kaggle/working/mmi-artifacts")
    use_artifact_variable(colab, "/content/drive/MyDrive/mmi-artifacts")
    for name, cells in (
        ("mmi_kaggle_zero_cost.ipynb", kaggle),
        ("mmi_colab_zero_cost.ipynb", colab),
    ):
        path = output / name
        path.write_text(json.dumps(notebook(cells), indent=2) + "\n")
        print(f"wrote {path}")


if __name__ == "__main__":
    main()
