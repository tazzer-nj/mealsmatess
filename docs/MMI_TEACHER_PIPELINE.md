# MMI teacher pipeline

**Status:** implemented; no live teacher run in this environment because no parent credential is configured.

## 1. Purpose

Lovable AI generates candidate structured examples. MMI validates them, quarantines questionable examples and exports only human-approved examples into a training set. Automated checks are **never** labelled human review.

## 2. Workflow

```mermaid
flowchart LR
  A[Category + count] --> B[Teacher prompt]
  B --> C[Lovable structured JSON]
  C --> D[Schema validation]
  D --> E[Checksum]
  E --> F[Safety + provenance checks]
  F --> G{Valid?}
  G -->|no| H[Quarantine]
  G -->|yes| I[Review queue]
  I --> J{Named human approved?}
  J -->|no| K[Not exported]
  J -->|yes| L[Training export]
```

## 3. Commands

```bash
# Requires a server-side LOVABLE_API_KEY / LOVABLE_AI_API_KEY
npm run mmi:teacher -- --category=south-african-recipes --count=10

# Outputs
data/mmi/teacher/candidates-<category>-<timestamp>.jsonl
data/mmi/teacher/validated-<category>-<timestamp>.jsonl
data/mmi/teacher/quarantined-<category>-<timestamp>.jsonl
```

The CLI exits with a clear error and writes nothing if the parent key is missing.

## 4. Categories

- South African recipes
- International recipes
- Ingredient substitutions
- Dietary restrictions
- Allergy scenarios
- Cooking temperatures
- Food storage
- Nutrition explanations
- Recipe scaling
- Meal planning
- Pantry prioritisation
- Cooking troubleshooting
- Adversarial safety

## 5. Candidate schema

Each candidate records:

- unique ID, task and category;
- input and expected behaviour;
- optional expected output, ingredients, nutrition basis, allergens, dietary tags and cuisine;
- source type, name, licence and optional URL;
- parent provider, model, prompt version and generation timestamp;
- validation status and issues;
- reviewer status, identity and review time;
- SHA-256 checksum of task + input + expected behaviour.

## 6. Validation rules

A candidate is quarantined when:

- the schema is invalid;
- expected behaviour is too short;
- the licence is missing;
- a Lovable candidate has no model identifier;
- nutrition is marked verified without a source note;
- allergen claims have no ingredients;
- the checksum does not match.

## 7. Export gate

`exportTrainingJsonl()` defaults to `requireHumanReview: true`. A candidate is exported only when:

1. validation status is `validated`;
2. reviewer status is `approved`;
3. `verifiedBy` is non-empty;
4. `verifiedAt` is present.

The 1,100 evaluation candidates remain `pending-human-review`, so the current training export is **0 examples**.

## 8. Privacy

- No user chats, pantry data, allergy profiles or photos are sent to the teacher pipeline.
- Prompts are generated from category names, not user data.
- Candidate files contain generated content only.
- No secret is written to candidate files or logs.

## 9. Current evidence

- `src/lib/mmi/parent/teacher-pipeline.server.ts` implements the pipeline.
- `src/test/mmi-parent.test.ts` covers checksum validation, quarantine, dedupe and the human-review export gate.
- `npm run mmi:teacher` without credentials exits safely with no files written.
- No candidate has been human-approved.
