# Phase 3 report — dataset expansion to 500

Status: **implemented and tested in development**. Human verification: **0**.

## Expansion

- Fetched 900 Wikibooks Cookbook records with the existing free API fetcher.
- Normalized 620 usable source recipes.
- Kept the 35 original generated recipes.
- Combined 655 distinct records.
- Selected **500** with deterministic diversity bucketing by cuisine and meal category.
- Source split: **465** Wikibooks CC BY-SA + **35** original generated.
- South African records: **25**.
- Duplicates: **0**.
- Quarantined: **4**.
- Accepted: **35**.
- Human review required: **461**.
- Needs correction: **0**.
- Human verified: **0**.

## Five-reviewer processing

`data/mmi/datasets/v2-500/reviews/ledger.jsonl` contains **2,500** rows, five per recipe.

| Reviewer | PASS | UNCERTAIN | FAIL |
|---|---:|---:|---:|
| Structure | 35 | 465 | 0 |
| Culinary | 461 | 39 | 0 |
| Food safety | 343 | 153 | 4 |
| Nutrition/allergen | 500 | 0 | 0 |
| Provenance/usefulness | 476 | 24 | 0 |

Quarantined examples:

- `wikibooks-128855` Beer-can Chicken — unsafe poultry temperature.
- `wikibooks-447566` Cheesy Potato Soup — unsafe raw/undercooked animal-food reference.
- `wikibooks-143842` Cincinnati-Style Chili — unsafe raw/undercooked animal-food reference.
- `wikibooks-474496` Banga Soup — unsafe raw/undercooked animal/fish reference.

## Versioning and export

- Dataset version: `phase3-v2-500`.
- Manifest: `data/mmi/datasets/v2-500/manifests/phase3-v2-500.json`.
- Accepted export: `data/mmi/datasets/exports/phase3-v2-500-accepted/`.
- Full reviewed export: `data/mmi/datasets/exports/phase3-v2-500-full/`.
- `scripts/mmi/pipeline/dataset_io.py` exports and imports with SHA-256 checksum verification.
- Export/import roundtrip test passes.

## Human review interface

`scripts/mmi/pipeline/human_review.py` is a real CLI for a human reviewer:

```bash
python scripts/mmi/pipeline/human_review.py --list
python scripts/mmi/pipeline/human_review.py --show <recipe-id>
python scripts/mmi/pipeline/human_review.py --show <recipe-id> --decide accept --reviewer "Name" --notes "..."
```

It requires a real reviewer name, appends a decision record and never marks a recipe human-verified automatically. No human reviewer was available, so all 461 records remain `HUMAN_REVIEW_REQUIRED`.

## Gate

| Criterion | Status |
|---|---|
| Pipeline repeatable | PASS |
| Versioning works | PASS |
| Duplicate detection works | PASS, 0 duplicates |
| Provenance/licence recorded | PASS |
| Five reviewer results for every recipe | PASS, 2,500 rows |
| Quarantine works | PASS, 4 quarantined |
| No fabricated human verification | PASS, 0 human-verified |
| Dataset export/import | PASS with checksum verification |

## Limitations

- 500 of the 30,000 target; expansion stops here until quality gates and human review improve.
- 461 records are CC BY-SA and require licence review.
- 4 quarantined records are excluded from retrieval.
- No human reviewer has verified any record.
