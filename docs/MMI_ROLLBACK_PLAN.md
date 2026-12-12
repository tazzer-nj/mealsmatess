# MMI rollback plan

## 1. Fastest rollback (no deploy)

Set:

```bash
MMI_RETRIEVAL_ENABLED=false
```

Effect:

- `/api/mia` skips `routeMmiRequest`;
- every request uses the existing AI path;
- no database migration or data change is needed;
- existing Mia personality, memory, voice and safety prompts remain.

This is the preferred incident response for a bad retrieval answer or an unsafe recipe.

## 2. Code rollback

The deterministic work is isolated to:

- `src/lib/mmi/retrieval.server.ts`
- `src/lib/mmi/router.server.ts`
- `src/lib/mmi/food-safety.ts`
- `src/routes/api/mia.ts`
- `src/lib/ai-api.ts`
- `src/components/mia-provider.tsx`
- MMI tests
- `docs/MMI_*.md`

Revert the commit on the feature branch, or redeploy the previous Vercel deployment. No Firestore schema change, no RevenueCat/Whop change and no Firebase Auth change is involved.

## 3. Vercel rollback

If a bad build reaches production:

1. open the Vercel project deployments;
2. promote the last known-good production deployment;
3. verify `/api/public/health`;
4. verify `/api/billing/status`;
5. verify one Mia AI fallback request;
6. record the incident.

Do not delete environment variables during rollback.

## 4. Data rollback

The retrieval source is a repository JSON file:

`src/lib/mmi/retrieval-recipes.json`

To remove a bad recipe:

1. set `MMI_RETRIEVAL_ENABLED=false`;
2. remove the record from `src/lib/mmi/retrieval-recipes.json` and `data/mmi/validated/pilot-100-accepted.jsonl`;
3. add a regression test;
4. rebuild `data/mmi/manifest.json`;
5. run tests and build;
6. redeploy after approval.

No user data is modified.

## 5. Model rollback

The owned adapter is not wired into production. To abandon it:

- leave `MMI_MODELS` approval at 0;
- keep `productionRoutes` at 0;
- remove or archive `data/mmi/models/qwen2.5-0.5b-food-lora/` only with owner approval;
- do not delete evidence files needed for the audit.

## 6. Communication

Report:

- what changed;
- which kill switch was used;
- whether user data was affected (expected: no);
- which tests were run after rollback;
- when the next review will happen.

## 7. Verification after rollback

```bash
npx tsc --noEmit
npx vitest run src/test/ai-api-routes.test.ts
curl -fsS https://mealsmates.site/api/public/health
```

A rollback is complete only when Mia returns an AI answer for a normal question and no deterministic `mmi` metadata is present.

## 6. Parent AI rollback (2026-12-03 follow-up)

| Control                            | Effect                                                     |
| ---------------------------------- | ---------------------------------------------------------- |
| Remove or rotate `LOVABLE_API_KEY` | Parent calls fail closed; deterministic answers still work |
| `MMI_RETRIEVAL_ENABLED=false`      | Skip deterministic router; use existing AI path            |
| `MMI_PARENT_MAX_RETRIES=0`         | Disable retries                                            |
| `MMI_SHADOW_ENABLED=false`         | Disable shadow comparison                                  |
| Revert parent orchestrator commit  | Restore previous `generateAiText` call path                |
| Disable teacher npm script         | No teacher candidates generated                            |

Parent modules are isolated to:

- `src/lib/mmi/parent/`
- `src/lib/mmi/capabilities.ts`
- `src/lib/mmi/ingredients.ts`
- `src/lib/mmi/specialists.server.ts`
- `src/lib/mmi-status.functions.ts`
- `src/routes/api/mia.ts`
- `src/components/admin/mmi-tab.tsx`
- `src/routes/admin.tsx`
- MMI tests and docs

No Firestore schema, RevenueCat, Whop or Firebase Auth change is involved. Reverting does not delete user data or existing themes.

## 8. Production inference rollback (vLLM/Caddy)

| Control                                | Effect                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------- |
| `MMI_INFERENCE_PROFILE=hosted`         | Stop using the self-hosted endpoint; use the existing hosted chain     |
| `MMI_MODEL_ROUTE=hosted`               | Force the hosted chain even if a self-host endpoint remains configured |
| Remove `OPEN_SOURCE_AI_BASE_URL`       | Removes the open-source endpoint from the provider list                |
| `MMI_RETRIEVAL_ENABLED=false`          | Disable deterministic retrieval and use the normal AI path             |
| Promote the previous Vercel deployment | Restore the last known-good application build                          |

### Fast rollback without stopping the GPU host

In Vercel Project Settings → Environment Variables:

```bash
MMI_INFERENCE_PROFILE=hosted
MMI_MODEL_ROUTE=hosted
```

Remove or leave unused:

```bash
OPEN_SOURCE_AI_BASE_URL
OPEN_SOURCE_AI_MODEL
OPEN_SOURCE_AI_API_KEY
```

Redeploy, then verify:

```bash
curl -fsS https://mealsmates.site/api/public/health
```

Send one normal Mia request. Confirm the answer is generated and no
`inference_profile_invalid` or `provider_error` appears in Vercel logs.

### Stop the inference service

```bash
cd deploy/mmi
docker compose -f docker-compose.production.yml down
```

This stops vLLM and Caddy only. It does not touch Firestore, Neon, Firebase Auth,
RevenueCat, Whop or user data.

### Revert code

Revert the production-inference commit on the feature branch and redeploy the
previous Vercel build. No database migration is involved.

### Rollback verification

- `/api/public/health` returns 200.
- One authenticated Mia request returns a real answer.
- The answer does not contain provider internals.
- The previous Vercel deployment is promoted if the application build is at fault.
- Keep the failed inference logs, but never log prompts or completions containing
  personal data.
