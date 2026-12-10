# MMI five-pass reviewer specification

All five passes are deterministic code in Phase 1. No model judged a recipe.

| Pass | Engine | Main checks |
|---|---|---|
| Structure | `deterministic-rules` | Schema, required fields, quantities/units, unused ingredients, missing ingredients referenced by steps, ordering, implausible times |
| Culinary | `deterministic-rules` | Baking without oven temperature, title/ingredient mismatch, extreme quantities, missing equipment, recognisable method |
| Food safety | `deterministic-rules` + `data/mmi/reference/food-safety.json` | Poultry/ground meat/fish/egg doneness, raw handling, cross-contamination, storage/reheating claims, preservation |
| Nutrition and allergens | `deterministic-rules` | Ingredient-to-allergen mapping, dietary-tag contradictions, unsourced nutrition, unsupported health claims |
| Originality, provenance, usefulness | `deterministic-rules` + similarity | Duplicates/near-duplicates, source and licence, description match, complexity, misleading claims |

## Results and statuses

Each pass returns `PASS`, `FAIL` or `UNCERTAIN` with structured issues (code, severity, message, confidence).

The coordinator returns `ACCEPTED`, `NEEDS_CORRECTION`, `QUARANTINED` or `HUMAN_REVIEW_REQUIRED`.

- A critical food-safety failure quarantines the recipe.
- A majority of passes may never override a safety concern.
- A model may never silently approve its own uncertain output.
- `ACCEPTED` means machine-reviewed, not human-verified.

## Food-safety reference

The table cites USDA FSIS sources and records the access date. The reviewer uses a 0.6 °C tolerance for the 165 °F → 73.9 °C conversion. Missing evidence is `UNCERTAIN`; a claim below the table minimum is critical.

## Ledger

`data/mmi/reviews/ledger.jsonl` is append-only and records recipe id, reviewer id/version, engine, result, issues, severity, confidence, timestamp, checksum, reference version and safe corrections. `pilot.py --resume` reuses complete five-pass entries and does not append duplicates.
