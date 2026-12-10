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

| Control | Effect |
|---|---|
| Remove or rotate `LOVABLE_API_KEY` | Parent calls fail closed; deterministic answers still work |
| `MMI_RETRIEVAL_ENABLED=false` | Skip deterministic router; use existing AI path |
| `MMI_PARENT_MAX_RETRIES=0` | Disable retries |
| `MMI_SHADOW_ENABLED=false` | Disable shadow comparison |
| Revert parent orchestrator commit | Restore previous `generateAiText` call path |
| Disable teacher npm script | No teacher candidates generated |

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
