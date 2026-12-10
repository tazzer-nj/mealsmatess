# MMI dataset policy

## Scope

This is the Phase 1 pilot policy. It does not authorise production training.

## Origin buckets

| Bucket | File | Current pilot |
|---|---|---|
| Original generated | `data/mmi/origins/pilot-100-generated.jsonl` | 35 |
| Adapted | `data/mmi/origins/pilot-100-adapted.jsonl` | 0 |
| Public domain | `data/mmi/origins/pilot-100-public-domain.jsonl` | 0 |
| Openly licensed | `data/mmi/origins/pilot-100-openly-licensed.jsonl` | 65 |

The full imported corpus is in `data/mmi/origins/openly-licensed.jsonl` (186 records). Generated records are labelled `origin: ai_generated` and carry an explicit “original interpretation” note. They are not presented as traditional family recipes.

## Licence gates

- Every record must have a licence and provenance.
- CC BY-SA 4.0 records are known-licence but require attribution/share-alike legal review before commercial use.
- Unknown-licence records must be quarantined and never enter an approved training set.
- The pilot accepted set is **not** an approved training set. `training/pilot-100-sft-preview.jsonl` is preview-only and marked `training_eligible: false`.

## Data rules

- Nutrition and cost are optional; when no traceable source exists they are `unavailable`.
- Never invent calories, protein, carbohydrates, fat, storage times or reheating temperatures.
- Do not delete regional variants automatically. Cross-cuisine name matches are flagged as possible variants.
- Keep raw, normalized, reviewed, accepted, quarantined and generated records separate.
- Record a content checksum for every record and a checksum for every export.
