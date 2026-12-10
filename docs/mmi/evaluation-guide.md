# MMI evaluation guide (Phase 1 boundary)

No new model was trained or benchmarked in Phase 1.

Existing evaluation assets:

- 1,000 machine-generated candidate cases in `data/mmi/eval-candidates.jsonl`.
- 0 human-verified cases.
- Historical 0.5B base/LoRA benchmark results in `data/mmi/results/`.

Evaluation rules:

- Deterministic checks are primary; AI-as-judge is supplementary and must be labelled.
- Never use the benchmark test set to improve training examples.
- Report pass rate, schema validity, safety failures, allergen failures, latency and failure rate.
- A model is not promoted automatically and cannot be promoted without the human-verification gate.
