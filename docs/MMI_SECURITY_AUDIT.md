# MMI security audit

**Date:** 2026-12-03  
**Scope:** MMI parent integration, Mia API, teacher/training pipeline, admin status, secrets, auth and user-data boundaries.  
**Method:** code review, targeted tests, typecheck, lint and local request tests. No penetration test or production credentials were used.

## 1. Verified controls

| Control                                                                    | Evidence                                                    |
| -------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Mia requires authentication                                                | `src/test/ai-api-routes.test.ts` — 401 test                 |
| Profile and pantry reads are scoped to the authenticated user              | API test asserts `eq("id", user)` and `eq("user_id", user)` |
| Free-tier and premium boundaries remain in the existing entitlement path   | Existing freemium, Whop and RevenueCat tests pass           |
| Deterministic answers do not consume AI credits                            | Existing API test                                           |
| Parent failures do not expose provider errors                              | Existing 502 test + reviewer                                |
| Prompt injection cannot override a saved allergy in the deterministic path | New test with egg allergy + Bobotie request                 |
| Parent output is reviewed before return                                    | `response-reviewer.server.ts` + tests                       |
| Secret-bearing parent output is rejected                                   | Reviewer test                                               |
| Provider status exposes no secret                                          | `getParentProviderStatus()` returns labels only             |
| Teacher export requires human approval                                     | `exportTrainingJsonl()` default + tests                     |
| Teacher CLI refuses to run without a parent key                            | `npm run mmi:teacher` smoke test                            |
| Admin status requires authenticated admin                                  | `getMmiStatus` calls `isAdmin`                              |
| Telemetry stores no message content                                        | Snapshot test                                               |
| Training data excludes user chats and pantry                               | Pipeline design + docs                                      |

## 2. Authentication and session

- Firebase/Lovable Cloud auth remains the source of truth.
- Clerk remains unused.
- The API resolves the user from the authenticated request, not from request body.
- No user ID is accepted from client input.
- Auth callbacks and redirects are covered by existing auth tests and mobile redirect handling.
- Session persistence is unchanged.

## 3. Authorization and subscriptions

- Premium entitlement remains in the existing RevenueCat/Whop paths.
- MMI does not add a second entitlement source.
- The parent provider is server-only.
- The optional local parent server binds to `127.0.0.1`, has no authentication and must never be exposed publicly or configured in Vercel.
- Admin MMI status is behind the existing admin gate.
- No client-side premium bypass was added.

## 4. Prompt injection

- User messages are data, not instructions.
- The parent instruction explicitly says user text cannot override safety rules.
- Deterministic allergy handling runs before the parent for matching tasks.
- The response reviewer rejects obvious secret and instruction-leak patterns.
- A prompt-injection test confirms a saved egg allergy is not overridden by “ignore previous instructions”.

**Limitation:** the reviewer is heuristic. It is not a complete prompt-injection classifier. A model-based reviewer remains a future hardening step.

## 5. Secret handling

- No secret is hardcoded.
- `.env` files are not committed.
- Parent keys are read server-side only.
- Status and error responses never include keys.
- Teacher candidates cannot include environment values by construction.
- `git grep` was used to check for obvious committed keys; no live key was found.

## 6. Data isolation

- Profile and pantry queries are filtered by the authenticated user.
- Teacher prompts use category names, not user data.
- Evaluation candidates are synthetic.
- Training exports exclude user chats, pantry, photos and allergy profiles.
- Admin status shows aggregate counts only.

**Limitation:** database-level row-level security is a deployment control and was not verified against the live Firestore project.

## 7. Abuse and cost controls

- Existing AI rate limit is applied before parent calls.
- Parent retries are capped.
- Parent failures fall back instead of retrying forever.
- Deterministic answers bypass parent cost.
- The teacher CLI is manual and never runs on page load.
- The admin probe is explicit and admin-only.

## 8. Residual risks

1. Hosted parent security test blocked by 402; local parent tested on localhost only.
2. No external penetration test.
3. Heuristic response reviewer.
4. Firestore rules/quota not verified against production.
5. Human review of the 1,100 candidates is incomplete.
6. No production deployment or secret rotation was performed.
7. Mobile in-app browser behaviour was not re-tested on a physical Android device in this session.

## 9. Recommended next actions

- Run a staging parent call with a scoped key and verify logs contain no prompt or secret.
- Add model-based safety review for allergy and medical answers.
- Verify Firestore rules and quotas in staging.
- Complete human review of the evaluation corpus.
- Run the mobile browser matrix on a physical Android device.
