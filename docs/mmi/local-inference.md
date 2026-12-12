# Local and self-hosted MMI inference

Status: **prepared, not verified in production**. The CPU model is a smoke test;
the GPU 7B profile is a production candidate. No model is promoted, and no route
is marked `productionReady`.

This guide covers the application contract enforced by
`src/lib/mmi/local-endpoint.server.ts` and the deployment files in `deploy/mmi`.
For the full GPU/Caddy procedure see
[production-inference.md](./production-inference.md).

## 1. Model tiers

| Tier           | Model                   | Runtime                              | Intended use                                       | Production answer route? |
| -------------- | ----------------------- | ------------------------------------ | -------------------------------------------------- | ------------------------ |
| CPU smoke test | `qwen2.5-0.5b-instruct` | `scripts/mmi/local_parent_server.py` | Local development, tests, provider wiring checks   | No                       |
| CPU low-volume | `qwen2.5-1.5b-instruct` | `docker-compose.cpu.yml`             | Local or private low-volume experiments            | No                       |
| GPU candidate  | `qwen2.5-7b-instruct`   | vLLM + Caddy                         | Production candidate after evaluation and approval | Not yet approved         |
| GPU larger     | `qwen2.5-14b-instruct`  | vLLM + Caddy                         | Higher quality, needs 40 GB+ VRAM                  | No                       |

The 0.5B model must never be presented as production quality. The 7B profile is
operable but remains unapproved until the evaluation gates in
[architecture.md](./architecture.md) pass.

## 2. Environment contract

### Production vLLM

Server-only variables on Vercel:

```bash
MMI_INFERENCE_PROFILE=production-vllm
OPEN_SOURCE_AI_BASE_URL=https://mmi.example.com/v1
OPEN_SOURCE_AI_MODEL=qwen2.5-7b-instruct
OPEN_SOURCE_AI_API_KEY=<same value as the vLLM --api-key>
MMI_PARENT_TIMEOUT_MS=90000
```

Rules:

- `OPEN_SOURCE_AI_BASE_URL` must be HTTPS.
- `OPEN_SOURCE_AI_MODEL` must exactly equal the vLLM `--served-model-name`.
- The application calls `GET {base}/models` before inference and rejects a
  missing, empty or mismatched model list.
- `MMI_LOCAL_ENDPOINT`, `MMI_LOCAL_MODEL`, `MMI_LOCAL_API_KEY` and
  `MMI_LOCAL_UNMETERED` must be unset on Vercel.
- `MMI_LOCAL_UNMETERED=true` is ignored on Vercel, when
  `NODE_ENV=production`, when `MMI_INFERENCE_PROFILE=production-vllm`, or when
  Firebase Admin is configured.

### Local CPU smoke test

```bash
MMI_INFERENCE_PROFILE=local-cpu
MMI_LOCAL_ENDPOINT=http://127.0.0.1:8000/v1
MMI_LOCAL_MODEL=qwen2.5-0.5b-instruct
MMI_LOCAL_API_KEY=<local secret>
MMI_LOCAL_FALLBACK=true
```

Rules:

- Loopback HTTP is accepted only when `NODE_ENV` is not `production`.
- `MMI_LOCAL_MODEL` is required. There is no hardcoded 0.5B fallback.
- The endpoint must serve the exact configured model.
- `MMI_LOCAL_UNMETERED=true` is only a local escape hatch when Firebase Admin is
  unavailable. It never bypasses quota in a deployed runtime.

## 3. HTTPS and firewall

- The GPU vLLM container has **no host port**. Caddy is the only public listener.
- Publish only TCP 80 and 443 (and optionally UDP 443). Never publish 8000.
- The CPU compose file binds `127.0.0.1:8000:8000`; it is not a public service.
- Use a DNS name and automatic TLS. Do not send a bearer token over plaintext.
- Allow inbound SSH from the operator only. Deny inbound 8000.

## 4. Verification

```bash
# Types, tests and build
npx tsc --noEmit
npm test
npm run build

# Compose syntax and exposure
docker compose -f deploy/mmi/docker-compose.production.yml --env-file deploy/mmi/.env config
docker compose -f deploy/mmi/docker-compose.cpu.yml --env-file deploy/mmi/.env config
# The resolved production config must not publish 8000.

# Real endpoint contract
MMI_API_KEY=... node scripts/mmi/check_mmi_endpoint.mjs \
  --base-url https://mmi.example.com/v1 \
  --model qwen2.5-7b-instruct
```

The checker requires health, readiness, a non-empty model list containing the
exact model, a real completion and a real SSE stream. It rejects a non-loopback
HTTP URL unless `--allow-http-localhost` or `--allow-insecure-localhost` is used
for local testing.

Then send one authenticated Mia request through the deployed app and confirm the
answer is generated. A local CPU response does not prove GPU or Vercel
readiness.

## 5. Rollback

Fast rollback without stopping the GPU host:

```bash
MMI_INFERENCE_PROFILE=hosted
MMI_MODEL_ROUTE=hosted
```

Remove or leave unused `OPEN_SOURCE_AI_BASE_URL`, `OPEN_SOURCE_AI_MODEL` and
`OPEN_SOURCE_AI_API_KEY`, redeploy, and verify
`https://mealsmates.site/api/public/health`. Send one normal Mia request.

Stopping the inference host:

```bash
cd deploy/mmi
docker compose -f docker-compose.production.yml down
```

This stops vLLM and Caddy only. It does not touch Firebase, Neon, RevenueCat,
Whop or user data.

## 6. Not verified here

- Docker image build for either profile.
- Real GPU vLLM inference or latency under concurrency.
- Vercel preview or production deployment.
- Real Android device or emulator.
- Instagram in-app browser.
- End-to-end Mia requests against the deployed HTTPS endpoint.

These remain unverified until run in their target environments.
