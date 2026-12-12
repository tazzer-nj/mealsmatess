# MMI document learning and training report

## Data sources

The document corpus combines free/open recipe material with MealMate's own
reviewed FAQ bank and the USDA FSIS food-safety reference:

- 935 recipe documents: 221 normalized accepted recipes plus 900 Wikibooks
  Cookbook records (deduplicated to 935 unique ids).
- 128 FAQ documents from the MMI FAQ bank.
- 1 USDA FSIS safe-temperature/storage reference.

Total: 1,064 unique documents. Wikibooks material is CC BY-SA 4.0; USDA material
is public domain. Every document records source, licence, checksum and
`human_verified = false`.

Outputs:

- `data/mmi/documents/corpus.jsonl`
- `data/mmi/documents/manifest.json`
- Neon table `public.mmi_documents` with a GIN full-text index.

## Training set

`data/mmi/training/documents-sft.jsonl` contains 884 instruction examples built
from the normalized recipe documents:

- 740 train
- 76 validation
- 68 test

Splits are assigned by source recipe id, so no recipe appears in more than one
split. Every example is marked `experimental_only`, `training_eligible = false`
and `human_verified = false`.

## Training run

- Base: Qwen2.5-0.5B-Instruct, Apache-2.0.
- Adapter: LoRA r=8, q/k/v/o projections, 1,081,344 trainable parameters.
- Hardware: 4 CPU threads, no GPU.
- Steps: 20, batch size 1, gradient accumulation 4, max length 384.
- Training time: 524.7 seconds.
- Final training loss: 0.3837.

Adapter: `data/mmi/models/qwen2.5-0.5b-documents-lora`.

## Held-out evaluation

68 held-out document-SFT cases:

| Model | Mean loss | Perplexity |
|---|---:|---:|
| Base Qwen2.5-0.5B-Instruct | 1.8072 | 6.0931 |
| Documents LoRA | 1.4036 | 4.0698 |

Loss improved, but generation quality did not clear the production gate. Sample
outputs:

- “How do I cook 1-2-3-4 Cake?” produced a plausible but invented cake method.
- “Which cuisine is Bobotie from?” answered “Japanese cuisine”, which is wrong.
- “What ingredients do I need for Chicken Curry?” produced a generic ingredient
  list, not the retrieved recipe.

CPU latency was 2.7–23.5 seconds per response. The adapter is therefore
registered as `experimental` and is **not approved**. No model is promoted and
Mia continues to use deterministic retrieval first, then the existing hosted AI
provider.

## Production retrieval path

The document corpus is also available to Mia at inference time through
`src/server/neon-mmi-documents.server.ts`:

- PostgreSQL full-text search over `public.mmi_documents`.
- FAQ and food-safety documents are retrieved for the current user message.
- Retrieved text is passed to the existing AI provider as data-only reference
  context, with source and licence labels.
- Retrieval failure or timeout is non-fatal; Mia falls back to the existing
  provider prompt.

This gives Mia access to the free-source document knowledge without exposing a
hallucinating 0.5B adapter to users.

## Remaining gates

- Human review of the 1,100-case evaluation suite.
- Human verification of document-grounded answers.
- GPU or hosted inference for any local model with acceptable latency.
- Licence review before commercial use of CC BY-SA training text.
- Real-device camera/Instagram testing.
