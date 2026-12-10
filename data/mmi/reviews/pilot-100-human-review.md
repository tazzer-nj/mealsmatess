# Pilot human-review pack

This pack lists the 65 recipes that the deterministic reviewers could not accept. It does **not** mean a person has reviewed them.

- Human-review records: **65**
- Licence-review records: **65**
- Source records are CC BY-SA 4.0 and need licence review before commercial training/distribution.
- Missing metadata is a source-data gap; do not invent times, servings, quantities or temperatures.

## How to review

1. Open the source URL in the CSV.
2. Check the recipe against the listed issue codes and missing fields.
3. Correct only facts supported by the source.
4. Re-run the five passes after corrections.
5. Record the reviewer name, date and decision in the ledger; never mark a record human-verified without a real person.

## Issue counts

| Code | Count |
|---|---:|
| `LICENSE_REVIEW_REQUIRED` | 65 |
| `MISSING_PREP_TIME` | 64 |
| `MISSING_SERVINGS` | 64 |
| `MISSING_UNIT` | 47 |
| `MISSING_QUANTITY` | 44 |
| `MISSING_COOK_TIME` | 34 |
| `INGREDIENT_NOT_USED` | 17 |
| `TITLE_INGREDIENT_MISMATCH` | 15 |
| `UNVERIFIED_MEAT_DONENESS` | 11 |
| `UNVERIFIED_EGG_DONENESS` | 11 |
| `INSTRUCTION_ORDER` | 5 |
| `STEP_REFERENCES_MISSING_INGREDIENT` | 4 |
| `WEAK_DESCRIPTION` | 3 |
| `UNVERIFIED_FISH_DONENESS` | 2 |
| `MISSING_OVEN_TEMPERATURE` | 1 |

## Files

- `data/mmi/reviews/pilot-100-human-review.csv`
- `data/mmi/reviews/pilot-100-licence-review.csv`
- `data/mmi/reviews/pilot-100-human-review.jsonl`
