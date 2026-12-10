# MMI data governance

**Status:** pilot data only. No dataset or model is approved for commercial production training.

## 1. Data inventory

| Dataset | Records | Source/licence | Verification | Use |
|---|---:|---|---|---|
| `data/mmi/raw/wikibooks-cookbook.jsonl` | 100 | Wikibooks Cookbook, CC BY-SA 4.0 | Machine-fetched | Historical experiment only |
| `data/mmi/validated/wikibooks-recipes.jsonl` | 76 | Wikibooks Cookbook, CC BY-SA 4.0 | Machine-checked | Historical SFT experiment |
| `data/mmi/validated/pilot-100-accepted.jsonl` | 35 | MealMate deterministic templates, original | Machine-reviewed, not human-verified | Deterministic retrieval source |
| `data/mmi/eval-candidates.jsonl` | 1,100 | MealMate generated, including 100 adversarial | **0 human-verified** | Candidate evaluation |
| `data/mmi/retrieval/recipes.sqlite` | Python FTS index | Derived from accepted pilot | Derived | Python CLI only |
| `src/lib/mmi/retrieval-recipes.json` | 35 | Derived from accepted pilot | Machine-reviewed | TypeScript retrieval |

## 2. Provenance fields

Every accepted recipe keeps:

- `id`;
- `provenance.source_type` (`generated`, `imported`, `curated`);
- `provenance.source_name`;
- `provenance.source_url`;
- `provenance.license` and `license_url`;
- `provenance.retrieved_at` and `generated_at`;
- `provenance.authenticity`;
- `provenance.human_verified`;
- `content_checksum`.

Retrieval responses expose the source name and a “not human-verified” warning. A null source URL is not treated as a verified source.

## 3. Licences

- Wikibooks Cookbook text is **CC BY-SA 4.0**. Commercial training/distribution requires legal review and an attribution/share-alike strategy.
- The 35 pilot recipes are marked `license: "original"` and `source_type: "generated"`. They are original deterministic interpretations, not copied traditional family recipes.
- No user-generated recipe, chat message or photo is used to train the owned model.
- No third-party recipe text is copied into the retrieval JSON without a recorded source.

## 4. Human review

The evaluation corpus is **not** human-verified:

```text
candidateEvaluationCases: 1100
verifiedEvaluationCases: 0
pendingEvaluationCases: 1100
approvedModels: 0
productionRoutes: 0
```

A case only becomes verified when a named human runs the review workflow and writes `verifiedBy`, `verifiedAt` and `reviewStatus: "human-verified"`. The admin dashboard reads the generated manifest and must not display invented verification.

## 5. Personal data

- Mia context includes profile preferences, allergies, dietary restrictions and pantry items.
- These are used for the current answer only.
- They are not written to MMI training files, evaluation files, logs or shadow payloads.
- The MMI router logs only task, status, latency and error name. It does not log message text or pantry content.
- The optional shadow hook sends a request copy to an operator-configured endpoint; it is disabled by default and must be covered by the deployment’s privacy notice before enabling.

## 6. Retention and deletion

| Data | Retention |
|---|---|
| User profile / pantry / recipes | Existing Firebase policy and user deletion flow |
| Mia conversation | Existing app/session behaviour; not copied into MMI datasets |
| MMI raw/validated/eval files | Repository-controlled; remove or replace when licence/approval changes |
| MMI result files | Repository-controlled evidence; do not include user content |
| Logs | Provider/platform retention; MMI logs contain no message content |

## 7. Access control

- Datasets are repository files, not a public API.
- The admin MMI tab is protected by the existing admin route.
- No MMI endpoint exposes raw dataset rows.
- No secret is stored in datasets or docs.

## 8. Quality gates

A recipe can enter retrieval only if it:

1. has a stable `id` and a non-empty `name`;
2. has at least one ingredient and one instruction;
3. has cuisine, times, servings and allergen metadata;
4. has provenance and a content checksum;
5. passes the deterministic validators;
6. is not a duplicate.

A recipe can be **recommended as safe** only if `evaluateRecipeAllergens` returns safe for the current user.

## 9. Known data defects

1. The historical Wikibooks `Procedure (detailed)` extraction produced malformed steps and image captions.
2. The historical 76-record corpus lacks structured quantities, cuisine, allergens, times and servings.
3. The 35 pilot recipes are generated templates; they are not a substitute for a curated, human-tested recipe collection.
4. Nutrition is `unavailable` for the pilot records. Mia must label AI nutrition as an estimate and must not present it as a food-composition database.
5. Substitution fields exist in some pilot records but are not a curated safety graph.

## 10. Incident response

If unsafe content is found:

1. set `MMI_RETRIEVAL_ENABLED=false` immediately;
2. remove the affected recipe ID from `src/lib/mmi/retrieval-recipes.json` and the accepted JSONL;
3. add a regression case to `src/test/mmi-retrieval.test.ts`;
4. rebuild the manifest;
5. record the incident and the reviewer in this document;
6. redeploy only after the test and review pass.


## 10. Parent and teacher data (2026-12-03 follow-up)

- Parent prompts may include the current user's saved preferences and pantry, but only for that authenticated request. They are not persisted as training data.
- The teacher pipeline uses category names and instructions, never user chats, pantry rows, photos or allergy profiles.
- Teacher candidates are stored under `data/mmi/teacher/` with `reviewer.status = "pending"` and are excluded from training export until a named human approves them.
- `exportTrainingJsonl()` defaults to requiring human review; automated validation is not human verification.
- Parent output is untrusted. It is reviewed before being returned to the user and is never used as ground truth.
- No teacher or evaluation candidate may be described as verified until `verifiedBy` and `verifiedAt` are populated.
