# MMI baseline report

**Date:** 2026-12-03
**Branch:** `feat/production-readiness`
**Commit:** `a93114d` — Remove unused MMI readiness field
**Production URL:** https://mealsmates.site (HTTP 200 at audit time)

## Build and tests

| Check | Result |
|---|---|
| `npm test` | **506 passed** in 86 files |
| `npm run build` | **passed** (Nitro/PWA output generated) |
| `npx tsc --noEmit` | passed in the previous verification run |
| Python MMI scripts | compile cleanly |
| GPU | none (`nvidia-smi` unavailable) |
| Production deployment | Existing site reachable; no deploy performed |

## Environment

| Resource | Available |
|---|---|
| CPU | 4 cores |
| RAM | 15 GiB total, ~13 GiB available |
| Disk | 25 GiB total, 22 GiB free |
| GPU | none |
| Python | 3.13 |
| Node | 22.x project engine |

## Existing MMI inventory

| Area | Existing state |
|---|---|
| Raw corpus | 100 Wikibooks Cookbook records |
| Validated corpus | 76 records, machine-checked only |
| SFT examples | 152 (122 train / 24 test / 6 validation) |
| Eval candidates | 1,000 machine-generated, **0 human-verified** |
| Model registry | 13 candidates/experimental entries; **0 approved** |
| Trained artifacts | 1 LoRA adapter, 1 training-run record, 4 held-out/benchmark result files |
| Adapter | Qwen2.5-0.5B food LoRA, 40 CPU steps, 4.2 MB |
| Benchmarks | 0.5B base/LoRA at 140, 80, 64 and 48 tokens |
| Held-out loss | base 2.1737 → LoRA 1.9196 |
| Admin dashboard | MMI tab reads `data/mmi/manifest.json` |
| Shadow mode | Opt-in hook; disabled by default |
| Mia integration | Production Gemini/Lovable/Vercel Gateway path unchanged |

## Existing data-quality defects found

1. The validated Wikibooks records use the `Procedure (detailed)` section when present, producing steps such as `=`, `File:Oven.jpg|1. Preheat...` and unrelated interlanguage links.
2. SFT examples therefore contain image captions and malformed steps.
3. The corpus has no structured ingredient quantities/units, cuisine, meal category, equipment, dietary tags, allergen declarations, prep/cook times or servings.
4. There is no recipe schema, deduplication, quarantine directory, five-reviewer ledger or dataset version export.
5. The 76 validated records are not enough for the 100-recipe pilot.
6. The admin dashboard does not show dataset/review progress because those artifacts do not exist.
7. The 1,000 evaluation candidates remain machine-generated and unverified.

## Existing infrastructure and integrations

- Firebase Auth/Firestore, RevenueCat, Whop and Vercel integrations are present and were not changed.
- No Neon or Cloudflare MMI integration exists yet.
- No paid services were activated; the MMI work remains R0.
- `vercel.json` is present; no deployment was performed in this session.

## Production risks

- CC BY-SA 4.0 source text needs legal review before commercial training/distribution.
- No model or dataset has passed the human-verification gate.
- Existing app-wide browser, Android, Instagram and camera checks were not re-run in this audit.
- Do not treat the historical adapter as production-ready.

## Phase 1 additions (after this baseline)

- Added JSON Schema at `data/mmi/schema/recipe.schema.json`.
- Added a structured 100-recipe pilot pipeline with five deterministic reviewers, a resumable ledger, deduplication, quarantine and versioned exports.
- Added 35 labelled generated recipes, including 20 South African dishes.
- Added a cited USDA FSIS food-safety reference table.
- The historical 152-example adapter was not retrained in Phase 1.

## Experimental training run (after user approval)

A 30-step CPU LoRA was trained on the 35 machine-reviewed accepted pilot recipes (31 train / 3 validation / 1 test). Validation loss fell from 1.2682 to 0.9313; test loss fell from 1.3784 to 0.8316. On a 12-case non-human-verified benchmark, both base and LoRA passed 9/12 (75%). The LoRA did not improve pass rate and produced a factually wrong Cape Malay Bobotie example. It is **not promoted** and the production fallback remains unchanged. See `docs/mmi/training-report.md`.

## Next action

Inspect the pilot results, resolve reviewer false positives, and wait for approval before scaling beyond 100 recipes or starting training/infrastructure work.
