# MMI production readiness

**Decision:** owned MMI model is **not production-ready**. Deterministic retrieval/router is implemented and test-covered, but it is not a substitute for human-verified content or infrastructure restoration.

## 1. Readiness matrix

| Gate                          | Status             | Evidence                                           |
| ----------------------------- | ------------------ | -------------------------------------------------- |
| TypeScript                    | Pass               | `npx tsc --noEmit`                                 |
| Lint                          | Pass               | changed files                                      |
| Unit/integration tests        | Pass               | full suite result in final report                  |
| Parent orchestrator           | Implemented        | `src/lib/mmi/parent/parent-orchestrator.server.ts` |
| Teacher pipeline              | Implemented        | `src/lib/mmi/parent/teacher-pipeline.server.ts`    |
| Human-review training gate    | Pass               | `exportTrainingJsonl()` default                    |
| Adversarial candidate corpus  | 100 cases          | `data/mmi/eval-candidates.jsonl`                   |
| Production build              | Pass               | `npm run build` result in final report             |
| Deterministic router          | Implemented        | `src/lib/mmi/router.server.ts`                     |
| Retrieval safety              | Implemented        | `evaluateRecipeAllergens`, tests                   |
| AI fallback preserved         | Pass               | `src/routes/api/mia.ts`                            |
| Kill switch                   | Pass               | `MMI_RETRIEVAL_ENABLED=false`                      |
| No secret in source           | Pass               | audit                                              |
| Firestore quota restored      | **Blocked**        | production quota exhausted                         |
| Human-verified evaluation     | **Blocked**        | 0 of 1,100 verified                                |
| Commercial data licence       | **Blocked**        | CC BY-SA legal review pending                      |
| GPU training                  | **Blocked**        | no GPU                                             |
| Hosted baseline               | **Blocked**        | key valid, account returns 402 no credits          |
| Local Qwen2.5-0.5B parent     | **Experimental**   | real generation, stream and probe pass locally     |
| Instagram browser             | **Not proven**     | no device/browser                                  |
| Android camera                | **Not proven**     | no emulator/device                                 |
| RevenueCat/Whop live purchase | **Not proven**     | no live purchase test                              |
| Vercel deployment             | **Not authorised** | no explicit approval/token                         |

## 2. Production blockers

### B1 — Firestore quota

Production requests fail when the project is over quota. Code-level bounded reads and health degradation help, but the quota must be restored or raised by the account owner. Do not deploy a “fix” that claims to solve a billing quota.

### B2 — Human verification

The manifest is honest:

```json
{
  "candidateEvaluationCases": 1100,
  "verifiedEvaluationCases": 0,
  "pendingEvaluationCases": 1000,
  "approvedModels": 0,
  "productionRoutes": 0
}
```

A named human must review cases. Automation must not fill `verifiedBy`.

### B3 — Licence

The historical adapter uses CC BY-SA 4.0 text. Commercial deployment requires legal review. The pilot templates are original but generated and not human-tested.

### B4 — Hardware and cost

No GPU is available. CPU latency for 7B is far above the product budget. No owned-model inference cost has been approved.

### B5 — Device/browser evidence

Chromium tests cannot prove Instagram in-app browser or Android camera behaviour. A real device/emulator and external-browser redirect test are required.

## 3. What is safe to enable now

- `MMI_RETRIEVAL_ENABLED=true` (default) for accepted recipe and food-safety questions.
- Existing Lovable AI fallback for everything else.
- Existing Firebase, RevenueCat and Whop integrations unchanged.

If content approval requires a stricter posture, set `MMI_RETRIEVAL_ENABLED=false` until human review is complete. The app then behaves like the previous AI-only path.

## 4. Deployment checklist

- [ ] Firestore quota restored. **Still blocking production**
- [x] `npm test` passes.
- [x] `npm run build` passes.
- [x] `npx tsc --noEmit` passes.
- [x] Environment variables verified in Vercel (names only); local-provider variables intentionally absent.
- [ ] `MMI_RETRIEVAL_ENABLED` decision recorded.
- [ ] Smoke test `/api/public/health`; returns 503 because Firestore quota is exhausted.
- [x] Smoke test `/api/billing/status`.
- [ ] Smoke test `/api/mia` with a real authenticated test account.
- [ ] Verify a deterministic recipe answer and an AI fallback answer.
- [ ] Verify mobile viewport.
- [ ] Verify Instagram in-app browser and external Chrome intent on a device.
- [ ] Rollback plan understood.
- [x] Explicit deployment authorisation received.
- [x] Production deployment completed at `dca39d7`; `/api/public/health` reports the same `commitSha`.

## 5. Post-deploy monitoring

| Signal                | Expected                                       |
| --------------------- | ---------------------------------------------- |
| `mmi.status=answered` | Increase for recipe questions                  |
| `mmi.status=blocked`  | Only for allergy conflicts; investigate spikes |
| AI provider errors    | No increase from router changes                |
| p95 `/api/mia`        | Lower for deterministic questions              |
| Firestore reads       | Lower after query pushdown; monitor quota      |
| 5xx                   | No increase                                    |

## 6. Final recommendation

Ship the code to a feature branch and review it. Do **not** deploy to production until Firestore is restored, tests/build pass in the target environment, and deployment is explicitly authorised. Do **not** promote the owned model.

## 6. Parent AI readiness (2026-12-03 follow-up)

| Item                                         | Status                                               |
| -------------------------------------------- | ---------------------------------------------------- |
| Parent adapter using existing provider chain | Implemented                                          |
| Deterministic-first orchestration            | Implemented                                          |
| Response review                              | Implemented; heuristic                               |
| Safe fallback                                | Implemented                                          |
| Streaming                                    | Implemented and tested                               |
| Retry cap                                    | Implemented                                          |
| Privacy-safe telemetry                       | Implemented                                          |
| Admin status                                 | Implemented                                          |
| Teacher candidate pipeline                   | Implemented; manual                                  |
| Human-approved training examples             | 0                                                    |
| Hosted parent call                           | **402 no credits** — safe fallback verified          |
| Local parent call                            | **Pass** — Qwen2.5-0.5B generation, stream and probe |
| Production deployment                        | **Not authorised**                                   |

The parent provider is not the same as an owned model. The parent path can be production-ready while the owned 0.5B adapter remains unpromoted.
