# MMI deployment guide

Status: **self-hosted inference prepared, not deployed or verified here**. The
existing hosted Gemini/Lovable/Vercel Gateway chain remains the production
fallback. No registry route is marked `productionReady`.

## 1. Release gates

Do not call a deployment complete until all of these are true:

1. Repository audit and TypeScript/build checks pass.
2. Dataset provenance and human-verification gates pass.
3. The candidate model is evaluated against the approved benchmark.
4. The endpoint contract passes `scripts/mmi/check_mmi_endpoint.mjs`.
5. A staging Mia request succeeds through the deployed application.
6. Rollback to the hosted chain is rehearsed.
7. Explicit deployment authorisation is recorded.

Keep Firebase, authentication, RevenueCat, Whop and the existing fallback
untouched.

## 2. GPU vLLM procedure

Files:

- `deploy/mmi/docker-compose.production.yml`
- `deploy/mmi/Caddyfile`
- `deploy/mmi/env.example`

Procedure:

```bash
cd deploy/mmi
cp env.example .env
# Set MMI_API_KEY, MMI_DOMAIN, MMI_ACME_EMAIL,
# MMI_MODEL_ID=Qwen/Qwen2.5-7B-Instruct and
# MMI_MODEL_NAME=qwen2.5-7b-instruct.

docker compose -f docker-compose.production.yml --env-file .env config
docker compose -f docker-compose.production.yml --env-file .env up -d
docker compose -f docker-compose.production.yml logs -f mmi
```

Caddy terminates TLS and publishes only 80/443. The vLLM container has no host
port; never publish 8000. Allow inbound 80/443, deny inbound 8000 and restrict
SSH to the operator.

Configure Vercel with the production contract in
[local-inference.md](./local-inference.md). Do not set any `MMI_LOCAL_*`
variable there.

## 3. CPU procedure

The CPU profile is for local development and low-volume experiments, not
production answers.

```bash
cd deploy/mmi
cp env.example .env
# Set MMI_API_KEY and, if needed, MMI_CPU_MODEL_ID / MMI_CPU_MODEL_NAME.
docker compose -f docker-compose.cpu.yml --env-file .env up -d --build
```

The CPU compose file binds `127.0.0.1:8000:8000`. In the app, set
`MMI_LOCAL_ENDPOINT`, an explicit `MMI_LOCAL_MODEL` and `MMI_LOCAL_API_KEY`.
`MMI_LOCAL_UNMETERED=true` is only allowed outside Vercel and production, and
only when Firebase Admin is unavailable.

## 4. Verification

```bash
npx tsc --noEmit
npm test
npm run build

MMI_API_KEY=... node scripts/mmi/check_mmi_endpoint.mjs \
  --base-url https://mmi.example.com/v1 \
  --model qwen2.5-7b-instruct

curl -fsS https://mealsmates.site/api/public/health
```

Then send one authenticated Mia request. Confirm a real generated answer and no
`inference_profile_invalid`, `model_unavailable` or `provider_error` in the logs.

## 5. Not verified in this environment

- Docker image build for either profile.
- Real GPU vLLM inference or concurrency latency.
- Vercel preview or production deployment.
- Real Android device or emulator.
- Instagram in-app browser.
- End-to-end Mia requests against a deployed HTTPS endpoint.

See [production-inference.md](./production-inference.md) for the full contract and
[MMI_ROLLBACK_PLAN.md](../MMI_ROLLBACK_PLAN.md) for rollback.
