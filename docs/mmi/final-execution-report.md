# MMI master execution report

Status labels: **Implemented**, **Tested**, **Verified**, **Experimental**, **Blocked**, **Not started**.

## 1. Repository audit

- Baseline audit: `docs/mmi/baseline-report.md`.
- Verified: base model, two LoRA adapters, training logs, pilot dataset, five reviewers, manifests, checksums, TypeScript MMI registry/evaluation/shadow modules, Mia API, admin MMI tab.
- No approved model, no production retrieval router and no 100+ deterministic evaluation suite existed before this run.

Status: **Implemented and Tested**.

## 2. Architecture

```text
Mia / API request
      │
      ▼
MmiRouter (Python) ──────────────► deterministic task classification
      │
      ├── SQLite FTS5 retrieval ──► ACCEPTED recipes only
      ├── food-safety reference ──► USDA FSIS temperatures/storage
      ├── allergen metadata ──────► deterministic checks
      ├── substitution strings ───► source-backed suggestions
      ├── arithmetic ─────────────► safe AST
      ├── nutrition ──────────────► calculated data or unavailable
      └── generation ─────────────► retrieval candidates or unavailable
      │
      ▼
Promoted Mia retrieval shortcut (`MMI_RETRIEVAL_ENABLED`, enabled by default; set `false` to disable)
```

Status: **Implemented and Tested**.

## 3. Dataset

- 900 raw Wikibooks records fetched.
- 620 normalized, 35 generated, 655 distinct combined.
- 500 selected for Phase 3.
- 25 South African; 0 duplicates.
- 35 accepted, 461 human review, 4 quarantined, 0 human verified.
- Version: `phase3-v2-500`.
- Manifest: `data/mmi/datasets/v2-500/manifests/phase3-v2-500.json`.
- Export/import: checksum-verified in `data/mmi/datasets/exports/`.

Status: **Implemented, Tested, Experimental**; human verification **Not started**.

## 4. Five-reviewer report

- 2,500 ledger rows (5 × 500).
- Structure: 35 PASS / 465 UNCERTAIN.
- Culinary: 461 PASS / 39 UNCERTAIN.
- Food safety: 343 PASS / 153 UNCERTAIN / 4 FAIL.
- Nutrition/allergen: 500 PASS.
- Provenance/usefulness: 476 PASS / 24 UNCERTAIN.
- 4 quarantined: Beer-can Chicken, Cheesy Potato Soup, Cincinnati-Style Chili, Banga Soup.
- Full report: `docs/mmi/phase3-report.md`.

Status: **Implemented and Tested**.

## 5. Training report

- Historical adapter: 40 steps, final loss 0.9845.
- Pilot adapter: 30 steps, 31 train examples, final loss 0.4272, 272.1 s CPU.
- Held-out loss: validation 1.2682 → 0.9313; test 1.3784 → 0.8316.
- Adapter: `data/mmi/models/qwen2.5-0.5b-pilot-lora`.
- No pass-rate improvement; a sampled answer fabricated ingredients and a cuisine.
- Full report: `docs/mmi/training-report.md`.

Status: **Experimental**, not promoted.

## 6. Benchmark comparison

Same 12 inputs:

| System                 | Pass rate | Mean latency |
| ---------------------- | --------: | -----------: |
| Base Qwen2.5-0.5B      |       75% |    9721.5 ms |
| Existing LoRA          |       50% |      9137 ms |
| Pilot LoRA             |       75% |    7525.7 ms |
| Retrieval-enhanced MMI | **91.7%** |  **0.89 ms** |

- `data/mmi/results/phase2-comparison.json`.
- Cases are machine-generated and not human-verified.
- Generative outputs are prose; retrieval outputs are structured.

Status: **Tested**.

## 7. Retrieval performance

- 35 accepted recipes indexed in SQLite FTS5.
- Quarantined records excluded.
- Filters: name, ingredients, cuisine, category, dietary, allergens, cook time, difficulty, pantry, budget when available.
- Pagination supported.
- Phase 2 evaluation: 143/143 deterministic cases, p95 1.31 ms.
- 12-case retrieval benchmark: 11/12, p95 1.14 ms.

Status: **Implemented and Tested**.

## 8. Neon and Cloudflare

- Neon free-tier limits checked; **not provisioned** because no account/token exists.
- Cloudflare Workers/R2/D1 free-tier limits checked; **not provisioned** because no account/token exists.
- Local SQLite FTS5 is the R0 fallback.
- Firebase authentication and production data untouched.
- Full report: `docs/mmi/phase5-infrastructure.md`.

Status: **Blocked**.

## 9. Security

- No secrets committed or exposed to the frontend.
- Existing server-side Firebase, RevenueCat and Whop handling unchanged.
- Retrieval is read-only and server-side.
- Mia retrieval shortcut is feature-flagged and defaults off.
- No public unauthenticated admin endpoint.
- No destructive operations.

Status: **Implemented and Tested**; full security audit **Not started**.

## 10. Application integration

- Added `src/lib/mmi/retrieval.server.ts` and accepted recipe data.
- Added a promoted `/api/mia` shortcut that answers only high-confidence source-backed recipe questions.
- Enabled by default; `MMI_RETRIEVAL_ENABLED=false` disables it. Unmatched questions fall through to the existing Mia model.
- Existing model route remains the fallback.
- No subscription or entitlement change.

Status: **Implemented and Unit Tested**; production traffic **Not enabled**.

## 11. Automated test report

| Check                      | Result                       |
| -------------------------- | ---------------------------- |
| Python pipeline            | **41/41 passed**             |
| App Vitest                 | **510/510 passed**, 87 files |
| TypeScript `tsc --noEmit`  | **passed**                   |
| Production build           | **passed**                   |
| Local preview HTTP         | **200**, 27,085 bytes        |
| Headless Chromium homepage | **title: MealMate · Home**   |
| Phase 2 deterministic eval | **143/143**                  |
| Phase 3 review completion  | **500/500 per reviewer**     |

Not run:

- Full Playwright auth/onboarding/premium journey.
- Real Android device or emulator.
- Instagram in-app browser.
- Production Vercel preview/production smoke tests.

Status: **Partially Tested**.

## 12. Vercel deployment

- `.vercel/project.json` exists; project is linked.
- No Vercel CLI or deployment token is available in this environment.
- No deployment was attempted.
- No domain, project or previous deployment was changed.
- Deployment URL: **not available**.

Status: **Blocked**.

## 13. Production smoke test

- Local production preview: homepage **200**.
- Chromium loaded the page and title.
- Firebase Admin is not configured locally, so auth/Mia/database journeys could not be tested.
- Production smoke test: **Not started**.

## 14. Rollback

Vercel rollback must use the existing deployment rollback process in the Vercel dashboard or CLI. It was not executed because no deployment was made. No database or storage migration exists to roll back.

Status: **Documented, not executed**.

## 15. Known limitations

- 461 records need human review; 0 human-verified.
- 4 records quarantined.
- 35 accepted records only; 500 of 30,000 target.
- 465 records are CC BY-SA and need licence review.
- No approved model; LoRA experiments did not improve benchmark pass rate.
- CPU generation latency is not production-suitable.
- Retrieval is enabled by default and can be disabled with `MMI_RETRIEVAL_ENABLED=false`.
- Neon and Cloudflare are not provisioned.
- Full browser/auth/mobile/Instagram testing is outstanding.
- Vercel deployment is blocked by missing authorization/token.

## 16. Actual expenditure

**R0.** No paid APIs, subscriptions, GPUs, databases or storage were activated. All training and evaluation ran on local CPU.

## 13. Self-hosted inference (prepared, not verified)

- Added `src/lib/mmi/local-endpoint.server.ts` as the single server-only endpoint
  contract for both the text engine and the parent provider.
- Non-loopback endpoints must use HTTPS; loopback HTTP is allowed only outside
  production.
- Self-hosted endpoints must name an explicit model id; there is no hardcoded
  local model default.
- `GET {base}/models` must return a non-empty list containing the exact configured
  model before a completion is attempted. Successful checks are cached for ten
  minutes; failures are cached briefly.
- `MMI_LOCAL_UNMETERED` is ignored on Vercel, in production, when the production
  vLLM profile is active, or when Firebase Admin is configured.
- The parent status reports the real model and a tier (`smoke test`,
  `production candidate` or `unclassified`), never a hardcoded 0.5B label.
- The endpoint checker now fails when `/v1/models` is empty or does not list the
  requested model.
- Both GPU and CPU compose files avoid a public 8000 mapping. The GPU vLLM
  container is internal-only behind Caddy; the CPU container binds loopback.

Validation run in this environment:

- `npx tsc --noEmit`: passed.
- Targeted guard tests: passed.
- Full `npm test`: 107 files passed, 1 skipped; 648 tests passed, 6 skipped.
- `npm run build`: passed.
- `docker compose config`: production, local GPU and CPU files passed. Production
  vLLM has no host port; CPU and local GPU bind loopback.
- `Caddyfile`: validated earlier with Caddy 2.11.9; the Caddy binary is not
  installed in the current shell.
- Real local 0.5B non-stream and stream generation passed through the app after
  model preflight.
- Endpoint checker passed against the local 0.5B endpoint and failed closed for an
  empty model list and a plaintext remote URL.

Not verified:

- Docker image build for either profile.
- Real GPU vLLM inference or concurrency latency.
- Vercel preview or production deployment.
- Real Android device or emulator.
- Instagram in-app browser.
- End-to-end Mia requests against a deployed HTTPS endpoint.

Status: **Implemented and Tested locally; prepared, not verified in production**.
