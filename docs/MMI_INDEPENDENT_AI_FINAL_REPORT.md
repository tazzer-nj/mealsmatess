# MMI independent AI final report

**Date:** 2026-12-03
**Branch:** `feat/mmi-independent-ai`
**Commit:** `6c8f124` (tool-calling evidence update; followed by documentation-only commits)
**Production URL:** https://mealsmates.site
**Status:** Independent provider path implemented. Phase 3 QLoRA was evaluated and is **not approved** for tool routing. Production GPU inference and model promotion are **not** complete.

---

## 1. Starting repository state

The workspace started on `fix/mmi-theme-foodiesfeed-qa` with tested production fixes for theme persistence and empty-pantry answers. The MMI program reference commit `bc4a904` is an ancestor of the branch. Existing MMI work already included:

- deterministic router and retrieval;
- food-safety rules;
- parent orchestrator and fallback;
- teacher pipeline and model registry;
- Qwen2.5-0.5B CPU LoRA experiments;
- 1,100 candidate evaluation cases;
- 35 validated pilot recipes.

The application already used Firebase, Firestore, RevenueCat, Whop, Vercel and the Lovable/Vercel/Gemini provider chain. No Convex or new database was added.

---

## 2. Problems discovered

### Critical

1. **No independent production inference endpoint.** The code could select an open-source provider, but no endpoint was configured or provisioned.
2. **Structured output did not use the open-source provider.** `generateAiObject` fell through to the Gemini branch for the `open-source` provider.
3. **Open-source streaming was not real streaming.** It generated the full answer and yielded it as one chunk.
4. **Firestore free-tier read quota is exhausted.** Authenticated QA flows fail with `RESOURCE_EXHAUSTED` before the chat screen loads.
5. **No human-verified evaluation cases.** `verifiedEvaluationCases` is 0 of 1,100.
6. **No commercially cleared training corpus.** The historical adapter uses CC BY-SA 4.0 text.
7. **No GPU.** CPU latency is far above the product target for a 7B model.

### High

8. The parent provider status reported an open-source endpoint as `none`.
9. The 0.5B adapters do not beat the baseline on held-out pass rate.
10. No real Instagram in-app browser or Android device was available for device-lab verification.
11. Deployment of this branch was not authorised and was not attempted.

### Medium

12. The existing docs mixed current runtime facts with historical plans.
13. Several required MMI documents (cloud GPU infrastructure, model benchmark, tool calling, retrieval, cost) were missing or incomplete.
14. The dataset is a pilot, not the 100,000-example target.

---

## 3. Root causes

| Problem                               | Root cause                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------- |
| No independent endpoint               | GPU budget, provider and credentials were not approved                      |
| Structured output skipped open-source | Missing `open-source` branch in `generateAiObject`                          |
| Streaming was buffered                | `streamAiText` only streamed for Gemini, not the OpenAI-compatible endpoint |
| Status showed `none`                  | `providerId()` had no open-source mapping                                   |
| Firestore failures                    | Free daily read quota exhausted; billing not enabled                        |
| No model promotion                    | 0 human-verified cases, unresolved licence, no GPU baseline                 |
| CPU latency                           | No GPU available; 7B CPU p95 was 52.7 s in the historical run               |
| Device gaps                           | No Instagram browser or Android device/emulator in this environment         |

---

## 4. Files changed

| File                                            | Change                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------- |
| `src/lib/ai-engine.server.ts`                   | Real SSE streaming and structured output for the open-source endpoint            |
| `src/lib/mmi/parent/lovable-provider.server.ts` | Report `open-source` provider and `openSourceConfigured` without leaking secrets |
| `src/lib/mmi/capabilities.ts`                   | Allow `open-source` in capability output schema                                  |
| `src/test/ai-open-source.test.ts`               | Tests for structured output and SSE streaming                                    |
| `src/test/mmi-local-provider.test.ts`           | Test for independent provider status                                             |
| `src/test/mmi-manifest.test.tsx`                | Updated parent status fixture                                                    |
| `scripts/mmi/check_mmi_endpoint.mjs`            | Health, readiness, exact model, chat and SSE verification for a real endpoint    |
| `scripts/mmi/run_endpoint_benchmark.mjs`        | Candidate corpus benchmark for any OpenAI-compatible endpoint                    |
| `deploy/mmi/docker-compose.yml`                 | vLLM service definition with auth and health check                               |
| `deploy/mmi/env.example`                        | GPU host environment template                                                    |
| `deploy/mmi/README.md`                          | Hardware, security, operations and rollback guidance                             |
| `docs/MMI_INDEPENDENT_AI_AUDIT.md`              | Verified audit and gap analysis                                                  |
| `docs/MMI_INDEPENDENT_AI_FINAL_REPORT.md`       | This report                                                                      |

No RevenueCat, Whop, Firebase, Supabase or existing recipe-generation code was removed. No secret was committed.

---

## 5. Fixes implemented

### Independent provider path

- `OPEN_SOURCE_AI_BASE_URL`, `OPEN_SOURCE_AI_MODEL` and `OPEN_SOURCE_AI_API_KEY` now drive text, structured output and streaming.
- SSE chunks are parsed incrementally; the service falls back to the normal text path if the stream fails before the first token.
- Structured output asks the endpoint for JSON matching the schema and parses it.
- The parent status reports `open-source` and never exposes the endpoint or key.

### Verification and benchmarking

- `check_mmi_endpoint.mjs` checks `/health`, `/ready`, a non-empty `/v1/models` list containing the exact model, a real chat completion and a real SSE stream.
- `run_endpoint_benchmark.mjs` runs the candidate corpus, scores deterministic expectations, and records pass rate, p50/p95 latency, token throughput and verification status.
- Both scripts were tested against local mocks. They have not been run against a real GPU endpoint.

### Deployment preparation

- vLLM compose for Qwen2.5-7B-Instruct on a 24 GB GPU.
- API-key authentication, bounded context, bounded concurrency and health check.
- Rollback instructions that return the app to the existing provider chain.

---

## 6. Tests passed

| Check                                         | Result                          |
| --------------------------------------------- | ------------------------------- |
| `npx tsc --noEmit`                            | Pass                            |
| `npx vitest run`                              | **100 files, 606 tests passed** |
| `npm run build`                               | Pass                            |
| `npx eslint` on changed TypeScript files      | Pass                            |
| `npx prettier --check` on changed source/docs | Pass after formatting           |
| Endpoint check against local mock             | Pass                            |
| Endpoint benchmark against local mock         | Pass, 2/2 cases                 |

---

## 7. Tests failed or blocked

| Check                                            | Status                                        |
| ------------------------------------------------ | --------------------------------------------- |
| Real cloud endpoint health                       | Not run; no endpoint provisioned              |
| Real endpoint benchmark                          | Not run; no endpoint provisioned              |
| End-to-end Mia chat through independent endpoint | Blocked by Firestore quota at the access gate |
| Real Instagram in-app browser                    | Not run; no Instagram browser                 |
| Real Android camera/permissions                  | Not run; no device/emulator                   |
| Live RevenueCat/Whop purchase                    | Not run; no live purchase credentials         |
| Vercel deployment                                | Not attempted; no explicit authorisation      |

The Firestore failure is reproduced with the exact error:

```text
RESOURCE_EXHAUSTED: Quota limit exceeded.
Quota exceeded for quota metric 'Free daily read units per project (free tier database)'.
```

This is an infrastructure/billing blocker. It is not caused by the MMI provider changes.

---

## 8. Model candidates benchmarked

No new GPU benchmark was run. The repository contains historical CPU evidence only:

| Candidate               | Licence                                     | Historical evidence                                              |
| ----------------------- | ------------------------------------------- | ---------------------------------------------------------------- |
| Qwen2.5-0.5B-Instruct   | Apache-2.0                                  | 12-case CPU smoke: 12/12 at 48 tokens; p95 7.7 s                 |
| Qwen2.5-0.5B food LoRA  | Apache-2.0 base; CC BY-SA training text     | 6/12 or 9/12 depending on adapter; not approved                  |
| Qwen2.5-0.5B pilot LoRA | Apache-2.0 base; original generated records | 9/12; no pass-rate gain; not approved                            |
| Qwen2.5-7B-Instruct     | Apache-2.0                                  | 7B Q4 CPU p95 52.7 s; not suitable for production latency on CPU |
| Gemma 2 9B IT           | Gemma Terms of Use                          | Not benchmarked                                                  |
| Llama 3.1 8B Instruct   | Llama 3.1 Community Licence                 | Not benchmarked                                                  |

---

## 9. Selected parent model

**Recommended baseline candidate:** Qwen2.5-7B-Instruct (Apache-2.0) on a 24 GB GPU.

This is a recommendation for benchmarking, **not** an approved production model. It must beat the existing provider on the 1,100-case corpus and pass the human-review gate before promotion.

---

## 10. Exact model licence

Qwen2.5-7B-Instruct is published under **Apache-2.0**. The base model licence is permissive for commercial use. The training data licence is a separate issue and remains unresolved for the historical adapter.

---

## 11. Cloud provider and GPU

No provider or GPU was provisioned. The deployment artifact targets one NVIDIA GPU with at least 24 GB VRAM for Qwen2.5-7B-Instruct. Candidate providers must be checked for current availability and price before provisioning.

---

## 12. Estimated and actual infrastructure cost

**Actual cost:** 0. No paid resource was created.

**Estimated cost:** not quoted here because provider prices and availability change. Use the approval record in `deploy/mmi/README.md` and confirm the live hourly price before starting an instance.

---

## 13. Inference endpoint

**None provisioned.** The application supports any OpenAI-compatible endpoint through `OPEN_SOURCE_AI_BASE_URL`.

---

## 14. Dataset sources and licences

| Source                           | Licence                    | Status                                             |
| -------------------------------- | -------------------------- | -------------------------------------------------- |
| Wikibooks Cookbook               | CC BY-SA 4.0               | 76 validated records; commercial review unresolved |
| Original generated pilot records | Project-generated          | 35 accepted; not human-verified                    |
| USDA FSIS food-safety reference  | Public government guidance | Used for deterministic safety answers              |

Current counts:

- Validated Wikibooks recipes: 76.
- Pilot accepted recipes: 35.
- SFT examples: 152 in `data/mmi/training/sft.jsonl`.
- Evaluation candidates: 1,100.
- Human-verified evaluation cases: 0.
- Quarantined pilot records: 0.

---

## 15. Training and evaluation results

Historical CPU results:

- Qwen2.5-0.5B food LoRA: 40 steps, final loss 0.9845, held-out loss 2.1737 → 1.9196.
- Pilot LoRA: validation loss 1.2682 → 0.9313; test loss 1.3784 → 0.8316; no pass-rate gain.
- 7B Q4 CPU: p95 52.7 s.

Phase 3 Kaggle T4 QLoRA run (2026-12-12):

- Base: `Qwen/Qwen2.5-7B-Instruct`, revision `a09a3545`.
- 4-bit QLoRA, r=16, alpha=32, 40 steps, 122 train rows, 6 eval rows.
- Train loss 1.2905; eval loss 1.6094.
- Held-out test loss: **2.4334 → 1.3895** (perplexity **11.3978 → 4.013**), delta **-1.0439** over 24 examples.
- Adapter: `/kaggle/working/mmi-artifacts/qlora-pilot/adapter`.
- Status: **experimental**. Not human-verified, licence review incomplete, not promotion eligible.
- Machine-readable record: `data/mmi/results/phase3-kaggle-7b-qlora.json`.
- Full report: `docs/mmi/phase3-qlora-report.md`.

The GPU run is real evidence that the adapter learned the training distribution. It is not evidence of production accuracy or safety. No model is approved.

---

## 16. Tool-calling accuracy

**Measured on 10 cases for both models.** The first run stopped because the model returned a shopping-list argument as a list of objects and `compare_contains()` assumed strings:

```text
TypeError: sequence item 0: expected str instance, dict found
```

The evaluator now flattens nested dicts/lists, records per-case failures, continues after an error, and still writes the final summary. The fixed evaluator was rerun on the same T4 session.

| Metric             | Base Qwen2.5-7B | Phase 3 adapter |
| ------------------ | --------------: | --------------: |
| Exact pass         |      6/10 (60%) |      5/10 (50%) |
| JSON valid         |    10/10 (100%) |      8/10 (80%) |
| Capability correct |      9/10 (90%) |      8/10 (80%) |
| Arguments correct  |      6/10 (60%) |      5/10 (50%) |
| Runtime errors     |               0 |               0 |

The adapter improved held-out loss but **did not improve tool-calling**. The base model is the better tool router. The safe specialist handlers for scaling, shopping lists and ingredient parsing remain the production path.

---

## 17. Food safety and nutrition results

- Food-safety answers use the existing USDA FSIS reference table.
- Allergen filtering is deterministic and covered by tests.
- Nutrition answers remain provider-backed and must be labelled as estimates.
- No nutrition accuracy benchmark was run against a verified food database.

---

## 18. MealMate integration

Mia already uses the MMI router and parent orchestrator. The independent endpoint is configurable and server-only. The existing provider chain remains the fallback. The app still enforces authentication, rate limits and subscription checks.

The end-to-end independent endpoint test could not reach the chat screen because Firestore quota blocked account verification. This is a real production blocker.

---

## 19. Security results

- Provider keys remain server-side.
- Status responses do not include URLs or keys.
- User-scoped API access is preserved.
- Prompt-injection text is treated as data.
- No secret was added to source.
- Training-data provenance and human review remain the largest unresolved security risks.

---

## 20. Performance

- The independent endpoint path now streams tokens instead of buffering the full answer.
- Context length and concurrency are bounded in the deployment artifact.
- No real GPU latency measurement exists.
- Firestore quota is the dominant current performance/reliability failure.

---

## 21. Deployment status

**Not deployed.** The production build passes locally. Vercel deployment requires explicit authorisation, working Firestore quota and a real MMI endpoint if independent inference is to be enabled.

---

## 22. Blockers

1. Firestore free-tier quota exhausted.
2. No approved GPU provider, GPU type or budget.
3. No real independent endpoint.
4. 0 human-verified evaluation cases.
5. CC BY-SA training-text licence review unresolved.
6. No real Instagram/Android device evidence.
7. No deployment authorisation.

---

## 23. Exact Git commit

`4e0e13c` on `feat/mmi-independent-ai`.

---

## 24. Required approval before paid infrastructure

The proposed paid RunPod plan is cancelled. No paid GPU instance is approved.

Free-compute development does not require a paid approval. Paid hosting, subscriptions or GPU instances require separate explicit approval covering provider, region, GPU type/count, hourly price and maximum run duration.

---

## 25. Zero-cost GPU addendum (2026-12-11)

The MMI development path now uses free notebook GPUs only:

- Kaggle Notebooks as primary.
- Google Colab free tier as fallback.
- Lightning AI only after its free allowance is confirmed.

New tooling:

| File                                               | Purpose                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `scripts/mmi/zero_cost/check_environment.py`       | Reports actual GPU, VRAM, RAM, disk and library versions; estimates 4-bit QLoRA fit.   |
| `scripts/mmi/zero_cost/prepare_dataset_batches.py` | Validates, deduplicates and deterministically shards SFT data.                         |
| `scripts/mmi/train_qlora.py`                       | Real 4-bit QLoRA training with checkpoints, JSONL loss log and resume.                 |
| `scripts/mmi/run_transformers_benchmark.py`        | CPU/GPU benchmark with 4-bit loading, adapter support, batching and resumable results. |
| `scripts/mmi/run_tool_calling_eval.py`             | Tool-selection evaluation with JSON validity and argument scoring.                     |
| `data/mmi/tool-calling/cases.jsonl`                | 30 machine-written tool-selection cases across 14 capability families.                 |
| `notebooks/mmi_kaggle_zero_cost.ipynb`             | Kaggle workflow.                                                                       |
| `notebooks/mmi_colab_zero_cost.ipynb`              | Colab workflow with optional Drive persistence.                                        |
| `docs/MMI_ZERO_COST_GPU_RUNBOOK.md`                | Operating instructions, limits, artifact layout and troubleshooting.                   |

Verified locally:

- Environment checker runs on CPU and reports no CUDA GPU in this workspace.
- Dataset sharding on the 152-example SFT file is deterministic across reruns.
- Benchmark and tool-evaluation self-tests pass.
- A real tiny-model CPU benchmark completed and resumed correctly.
- A real tiny-model CPU tool-evaluation completed.
- QLoRA `--validate-only` passes; real QLoRA training correctly refuses to run without CUDA.

Not verified:

- Any Kaggle or Colab GPU run.
- Qwen2.5-7B fit or throughput on a free GPU.
- QLoRA training or adapter quality.
- Tool-calling accuracy of a real parent model.
- The 100,000-example dataset.
- Human verification of any evaluation case.

No model was trained or promoted by this addendum. The evidence bundle from a real free-GPU run is still required before any promotion decision.

---

## 26. Phase 3 Kaggle T4 QLoRA result (2026-12-12)

The free-GPU training run completed on Kaggle run `381798809` with one Tesla T4:

- Base: `Qwen/Qwen2.5-7B-Instruct`, revision `a09a3545`.
- 4-bit QLoRA, r=16, alpha=32, dropout=0.05, 40 steps, 122 train / 6 eval rows.
- Train loss 1.2905; eval loss 1.6094.
- Held-out test loss: **2.4334 → 1.3895**; perplexity **11.3978 → 4.013**; delta **-1.0439** over 24 examples.
- Adapter: `/kaggle/working/mmi-artifacts/qlora-pilot/adapter`.
- Status: **experimental**, not human-verified, licence review incomplete, not promotion eligible.

The first tool-calling run stopped because `compare_contains()` assumed list items were strings. The model returned a list of ingredient objects, causing `TypeError: sequence item 0: expected str instance, dict found`. The evaluator now flattens nested values and continues after per-case errors. The rerun completed on the same T4 session: base **6/10** exact, adapter **5/10**; base **10/10** JSON valid, adapter **8/10**. The adapter did not improve tool-calling.

Integration is metadata-only:

- `src/lib/mmi/registry.ts` and `data/mmi/models/registry.json` now list `qwen2.5-7b-food-qlora` with status `evaluating`.
- `data/mmi/results/phase3-kaggle-7b-qlora.json` records the run.
- `docs/mmi/phase3-qlora-report.md` contains the full report.
- No production route, model approval, or inference endpoint changed.

This addresses the "any Kaggle GPU run" and "QLoRA training" gaps in section 25. It does **not** approve the adapter. The remaining blockers are a real inference endpoint, the 1,100-case corpus, licence review, human review, and latency/concurrency measurement.
