# MMI self-hosted inference

This directory contains the GPU vLLM production profile and the CPU
Transformers profile for MMI. The application always uses the OpenAI-compatible
`/v1/chat/completions` contract.

Full architecture, exact deployment, Vercel configuration and rollback:
[docs/mmi/production-inference.md](../../docs/mmi/production-inference.md) and
[docs/mmi/local-inference.md](../../docs/mmi/local-inference.md).

Status: **prepared, not verified**. No Docker image build, real GPU inference,
Vercel deployment, Android test or Instagram in-app browser test has been run
from this repository checkout.

## Files

| File                            | Purpose                                                   |
| ------------------------------- | --------------------------------------------------------- |
| `docker-compose.production.yml` | Production: private vLLM + public Caddy TLS reverse proxy |
| `Caddyfile`                     | HTTPS, HSTS, 1 MB body limit, SSE flushing                |
| `docker-compose.yml`            | Local GPU test only; binds `127.0.0.1:8000`               |
| `docker-compose.cpu.yml`        | Local CPU test only; binds `127.0.0.1:8000`               |
| `Dockerfile.cpu`                | CPU Transformers image                                    |
| `env.example`                   | Required and optional variables                           |

## Production profile

```bash
cd deploy/mmi
cp env.example .env
# Set MMI_API_KEY, MMI_DOMAIN, MMI_ACME_EMAIL, MMI_MODEL_ID, MMI_MODEL_NAME.
docker compose -f docker-compose.production.yml --env-file .env config
docker compose -f docker-compose.production.yml --env-file .env up -d
```

The vLLM service has **no host port**. Caddy publishes 80/443 and proxies to
`mmi:8000` over the private Docker network. Do not add a `8000:8000` port
mapping to the production service.

Verify from outside the host:

```bash
MMI_API_KEY=... node scripts/mmi/check_mmi_endpoint.mjs \
  --base-url https://mmi.example.com/v1 \
  --model qwen2.5-7b-instruct
```

The script checks `/health`, `/ready`, a non-empty `/v1/models` list containing
the exact model, a real completion and a real SSE stream. It refuses non-HTTPS
endpoints unless `--allow-http-localhost` or `--allow-insecure-localhost` is
passed for local testing.

## Vercel

```bash
MMI_INFERENCE_PROFILE=production-vllm
OPEN_SOURCE_AI_BASE_URL=https://mmi.example.com/v1
OPEN_SOURCE_AI_MODEL=qwen2.5-7b-instruct
OPEN_SOURCE_AI_API_KEY=<same value as MMI_API_KEY>
MMI_PARENT_TIMEOUT_MS=90000
```

Never set `MMI_LOCAL_ENDPOINT`, `MMI_LOCAL_UNMETERED=true` or
`MMI_LOCAL_API_KEY` on Vercel.

## CPU local testing

```bash
cp env.example .env
# Set MMI_API_KEY and optionally MMI_CPU_MODEL_ID.
docker compose -f docker-compose.cpu.yml --env-file .env up -d --build
```

Or run the Python server directly:

```bash
MMI_LOCAL_API_KEY=<local secret> npm run mmi:local
```

In the app, set `MMI_LOCAL_ENDPOINT`, an explicit `MMI_LOCAL_MODEL` and
`MMI_LOCAL_API_KEY`. The app has no hardcoded local model default and verifies the
model against `/v1/models`. The CPU profile is for local testing and low-volume
fallback, not production quality.

## Hardware

| Model                 | Approx. FP16 weights | Practical note                        |
| --------------------- | -------------------: | ------------------------------------- |
| Qwen2.5-0.5B-Instruct |                ~1 GB | CPU smoke tests only                  |
| Qwen2.5-1.5B-Instruct |                ~3 GB | Low-cost CPU/small GPU fallback       |
| Qwen2.5-7B-Instruct   |               ~15 GB | Production target; 24 GB GPU baseline |
| Qwen2.5-14B-Instruct  |               ~28 GB | 40 GB+ GPU; higher quality and cost   |

## Operational limits

- Keep `--max-model-len 8192` and `--max-num-seqs 16` until measured otherwise.
- Caddy limits request bodies to 1 MB and flushes SSE deltas.
- Allow only 80/443 inbound; deny 8000.
- Keep the previous image, `.env` and compose file for rollback.
- Stop the GPU host when idle if billing is hourly.
