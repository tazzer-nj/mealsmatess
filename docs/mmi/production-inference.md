# MMI production inference architecture

## 1. Purpose

Move Mia's generative fallback from the local CPU smoke-test model to a
self-hosted, OpenAI-compatible vLLM service running `Qwen2.5-7B-Instruct`,
while keeping the CPU model available for local development and tests.

The existing hosted provider chain remains available for rollback. No
Firebase, RevenueCat, Whop, Neon or recipe functionality is replaced.

## 2. Architecture

```text
Browser
  │  /api/mia (same-origin, authenticated)
  ▼
Vercel / TanStack Start server
  │  OPEN_SOURCE_AI_BASE_URL=https://mmi.example.com/v1
  │  OPEN_SOURCE_AI_MODEL=qwen2.5-7b-instruct
  │  OPEN_SOURCE_AI_API_KEY=<secret>
  ▼
Caddy (public :443, automatic TLS)
  │  reverse_proxy mmi:8000, SSE flush enabled
  ▼
vLLM (private Docker network, no host port)
  │  --served-model-name qwen2.5-7b-instruct
  │  --api-key <same secret>
  ▼
Qwen/Qwen2.5-7B-Instruct on NVIDIA GPU
```

The browser never receives the inference URL, API key or model endpoint.
`OPEN_SOURCE_AI_*` variables are server-only.

## 3. Inference profiles

`MMI_INFERENCE_PROFILE` controls validation and routing:

| Profile           | Endpoint source           | Default route | Requirements                                                         |
| ----------------- | ------------------------- | ------------- | -------------------------------------------------------------------- |
| `local-cpu`       | `MMI_LOCAL_ENDPOINT`      | `local`       | Loopback HTTP or HTTPS; explicit model; optional hosted fallback     |
| `production-vllm` | `OPEN_SOURCE_AI_BASE_URL` | `open-source` | HTTPS, exact `OPEN_SOURCE_AI_MODEL`, no local endpoint, no unmetered |
| `hosted`          | existing provider chain   | `hosted`      | Lovable, Vercel AI Gateway or Gemini credentials                     |

If the profile is not set, it is inferred:

1. `MMI_LOCAL_ENDPOINT` set → `local-cpu`
2. `OPEN_SOURCE_AI_BASE_URL` set → `production-vllm`
3. otherwise → `hosted`

`MMI_MODEL_ROUTE` can override the route with `auto`, `open-source`, `hosted`
or `local`. Invalid combinations fail closed:

- production with `MMI_LOCAL_ENDPOINT` → blocked
- production with `MMI_LOCAL_UNMETERED=true` → blocked
- production with an HTTP public endpoint → blocked
- production without `OPEN_SOURCE_AI_MODEL` → blocked
- `/v1/models` is empty or does not contain the requested model → blocked
- response `model` differs from the requested model → blocked

## 4. Model identity contract

The model identifier must match in three places:

| Place               | Variable / flag        | Production value      |
| ------------------- | ---------------------- | --------------------- |
| vLLM served name    | `--served-model-name`  | `qwen2.5-7b-instruct` |
| Vercel request      | `OPEN_SOURCE_AI_MODEL` | `qwen2.5-7b-instruct` |
| Verification script | `--model`              | `qwen2.5-7b-instruct` |

The application checks the `model` field in non-streaming responses and in
streaming chunks. A mismatch is treated as `model_unavailable`; it is never
silently accepted.

## 5. Production deployment

### 5.1 Prerequisites

- A host with one NVIDIA GPU with at least 24 GB VRAM for 7B FP16.
- Docker Engine and the NVIDIA Container Toolkit.
- A DNS record, for example `mmi.example.com`, pointing at the host.
- Inbound TCP 80 and 443 allowed from the internet.
- Inbound TCP 8000 **not** allowed.
- A long random API key, for example `openssl rand -hex 32`.

### 5.2 Firewall

UFW example:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw deny 8000/tcp
sudo ufw enable
sudo ufw status verbose
```

Cloud security groups must mirror this: allow 80/443, deny 8000, restrict SSH
to the operator's address where possible.

### 5.3 Configure and start

```bash
cd deploy/mmi
cp env.example .env
# Edit .env:
#   MMI_API_KEY=<long random secret>
#   MMI_DOMAIN=mmi.example.com
#   MMI_ACME_EMAIL=ops@example.com
#   MMI_MODEL_ID=Qwen/Qwen2.5-7B-Instruct
#   MMI_MODEL_NAME=qwen2.5-7b-instruct

docker compose -f docker-compose.production.yml --env-file .env config
docker compose -f docker-compose.production.yml --env-file .env up -d
docker compose -f docker-compose.production.yml logs -f mmi
```

Caddy obtains a certificate automatically. The vLLM container has no published
host port; Caddy is the only public listener.

The Caddyfile was adapted and exercised locally with Caddy 2.11.9, including SSE
flushing and the 1 MB body limit. The Docker image build and real GPU deployment
remain unverified.

### 5.4 Verify before pointing Vercel at it

```bash
# DNS and TLS (health requires the bearer key)
dig +short mmi.example.com
curl -fsS -H "Authorization: Bearer $MMI_API_KEY" https://mmi.example.com/health

# Auth must reject a missing key.
curl -s -o /dev/null -w '%{http_code}\n' https://mmi.example.com/v1/models

# Full contract: health, readiness, exact model, non-stream and stream.
MMI_API_KEY=... node scripts/mmi/check_mmi_endpoint.mjs \
  --base-url https://mmi.example.com/v1 \
  --model qwen2.5-7b-instruct
```

`check_mmi_endpoint.mjs` exits non-zero unless health, readiness, a non-empty
model listing containing the exact model, a real completion and a real SSE stream
all pass. It refuses non-HTTPS endpoints except when `--allow-http-localhost` or
`--allow-insecure-localhost` is explicitly used for local tests.

### 5.5 Vercel configuration

Set these in Vercel Project Settings → Environment Variables, for Production and
Preview as appropriate:

```bash
MMI_INFERENCE_PROFILE=production-vllm
OPEN_SOURCE_AI_BASE_URL=https://mmi.example.com/v1
OPEN_SOURCE_AI_MODEL=qwen2.5-7b-instruct
OPEN_SOURCE_AI_API_KEY=<same value as MMI_API_KEY>
MMI_PARENT_TIMEOUT_MS=90000
```

Do not set:

```bash
MMI_LOCAL_ENDPOINT
MMI_LOCAL_UNMETERED=true
MMI_LOCAL_API_KEY
```

`MMI_LOCAL_UNMETERED` is ignored on Vercel, when `NODE_ENV=production`, when
`MMI_INFERENCE_PROFILE=production-vllm`, or when Firebase Admin is configured;
quota enforcement stays enabled.

Redeploy after changing variables. Verify:

```bash
curl -fsS https://mealsmates.site/api/public/health
```

Then sign in and send one normal Mia request. Confirm the answer is generated and
the request completes; check Vercel logs for `[MMI parent]` provider errors.

### 5.6 Local CPU development

```bash
python3 -m pip install torch --index-url https://download.pytorch.org/whl/cpu
python3 -m pip install -r scripts/mmi/requirements-training.txt
npm run mmi:local
```

In `.env.local`:

```bash
MMI_INFERENCE_PROFILE=local-cpu
MMI_LOCAL_ENDPOINT=http://127.0.0.1:8000/v1
MMI_LOCAL_MODEL=qwen2.5-0.5b-instruct
MMI_LOCAL_API_KEY=<local secret>
MMI_LOCAL_FALLBACK=true
```

`MMI_LOCAL_MODEL` is required; there is no hardcoded local model default. The CPU
server binds to `127.0.0.1` by default. Never expose it publicly.

## 6. Health and readiness

| Endpoint                    | Meaning                                                  | Auth   |
| --------------------------- | -------------------------------------------------------- | ------ |
| `GET /health`               | Process is alive; `ready` reports model state            | Bearer |
| `GET /ready`                | `200` only when the model is loaded; `503` while loading | Bearer |
| `GET /v1/models`            | Served model identifier                                  | Bearer |
| `POST /v1/chat/completions` | Streaming or non-streaming inference                     | Bearer |

The CPU server requires `MMI_LOCAL_API_KEY` when it is set. The production vLLM
container requires `--api-key`, and Caddy forwards the `Authorization` header.

## 7. Request validation

- JSON content type required.
- Body size bounded to 1 MB.
- `messages` must be a non-empty array with valid roles and string content.
- `max_tokens` must be an integer and is clamped to the server limit.
- `temperature` must be between 0 and 2.
- `stream` must be boolean.
- `model` must equal the served model identifier.
- Upstream responses are checked for the same model identifier.

vLLM adds its own OpenAI-compatible validation and concurrency limits.

## 8. Integration tests

Unit/contract tests run in the normal suite:

```bash
npm test
```

Real inference tests are opt-in and never run against production by default:

```bash
MMI_TEST_BASE_URL=https://mmi.example.com/v1 \
MMI_TEST_MODEL=qwen2.5-7b-instruct \
MMI_TEST_API_KEY=... \
npm run mmi:test:inference
```

The integration suite verifies:

- liveness and readiness
- exact model listing
- real non-streaming completion
- real streaming completion ending in `[DONE]`
- missing bearer token rejection
- wrong model id rejection

Run the same suite against the local CPU endpoint during development:

```bash
MMI_TEST_BASE_URL=http://127.0.0.1:8000/v1 \
MMI_TEST_MODEL=qwen2.5-0.5b-instruct \
MMI_TEST_API_KEY=... \
npm run mmi:test:inference
```

## 9. Operations

- Monitor GPU utilization, VRAM, request latency, error rate and token throughput.
- Keep `--max-model-len 8192` until VRAM measurements justify more.
- Keep `--max-num-seqs 16` until concurrency measurements justify more.
- Caddy has a 1 MB request-body limit and SSE flushing enabled.
- Keep the previous container image, `.env` and compose file for rollback.
- Do not log prompts or completions containing personal data.
- Rotate `MMI_API_KEY` by updating `.env`, restarting vLLM, then updating Vercel.

## 10. Rollback

### Fast rollback: use hosted provider

In Vercel:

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

Redeploy. Verify `/api/public/health` and one Mia request.

### Stop the inference service

```bash
cd deploy/mmi
docker compose -f docker-compose.production.yml down
```

This stops vLLM and Caddy. It does not touch MealMate user data.

### Revert the Vercel deployment

Promote the previous known-good deployment, then verify:

```bash
curl -fsS https://mealsmates.site/api/public/health
```

### Revert code

Revert the production-inference commit on the feature branch and redeploy.
No Firestore schema, RevenueCat, Whop or Firebase Auth migration is involved.

## 11. Deployment status

This document describes the target production architecture. A deployment is
complete only after `check_mmi_endpoint.mjs` and the real-inference integration
suite pass against the actual HTTPS GPU endpoint, and a Vercel Mia request
completes against it. Do not claim production deployment from CPU or local
tests alone.

Status in this environment: **prepared, not verified**. The Docker image build,
real GPU vLLM inference, Vercel deployment, Android test and Instagram in-app
browser test have not been run. See
[local-inference.md](./local-inference.md) for the shared contract.
