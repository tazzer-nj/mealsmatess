# MMI GPU inference deployment

This directory prepares an independently hosted, OpenAI-compatible MMI inference service. It does **not** provision or start cloud resources. Provisioning requires explicit approval of the provider, GPU type, estimated cost and duration.

## Candidate hardware

| Candidate             | Parameters | Licence                     | Approx. weights VRAM | Practical serving note                  |
| --------------------- | ---------: | --------------------------- | -------------------: | --------------------------------------- |
| Qwen2.5-0.5B-Instruct |      0.49B | Apache-2.0                  |                ~1 GB | CPU/small GPU; smoke tests only         |
| Qwen2.5-1.5B-Instruct |      1.54B | Apache-2.0                  |                ~3 GB | Low-cost CPU/small GPU fallback         |
| Qwen2.5-7B-Instruct   |       7.6B | Apache-2.0                  |               ~15 GB | 24 GB GPU baseline for product quality  |
| Qwen2.5-14B-Instruct  |      14.7B | Apache-2.0                  |               ~28 GB | 40 GB+ GPU; higher quality, higher cost |
| Gemma 2 9B IT         |         9B | Gemma Terms of Use          |               ~18 GB | 24 GB GPU; licence is not OSI-open      |
| Llama 3.1 8B Instruct |         8B | Llama 3.1 Community Licence |               ~16 GB | 24 GB GPU; extra licence terms          |

The exact provider price must be checked at provisioning time. Do not commit a price estimate as a current fact.

## Host setup

1. Choose a cloud GPU host with one NVIDIA GPU and at least the VRAM shown above.
2. Install Docker and the NVIDIA container toolkit.
3. Copy `env.example` to `.env` and set a long random `MMI_API_KEY`.
4. Start the service:

```bash
docker compose --env-file .env up -d
docker compose logs -f mmi
```

5. Verify the service from the application host:

```bash
MMI_API_KEY=... node scripts/mmi/check_mmi_endpoint.mjs \
  --base-url http://GPU_HOST:8000/v1 \
  --model qwen2.5-7b-instruct
```

6. Put the service behind HTTPS. Do not expose port 8000 directly to the public internet without a TLS reverse proxy and firewall allow-list.

## MealMate configuration

Set these **server-side** environment variables in the application deployment:

```bash
OPEN_SOURCE_AI_BASE_URL=https://mmi.example.com/v1
OPEN_SOURCE_AI_MODEL=qwen2.5-7b-instruct
OPEN_SOURCE_AI_API_KEY=<same value as MMI_API_KEY>
```

Never put these values in client code or a `VITE_` variable.

The existing provider chain remains available as a fallback. Removing the fallback is a separate decision that requires benchmark evidence.

## Operational limits

- `--max-model-len 8192` keeps memory bounded. Raise only after measuring VRAM.
- `--max-num-seqs 16` bounds concurrency. Raise only with GPU headroom.
- The service must have a request timeout at the reverse proxy.
- Monitor GPU utilisation, VRAM, request latency, error rate and token throughput.
- Stop the GPU host when it is idle if the provider bills hourly.
- Keep the previous model image and environment available for rollback.

## Rollback

1. Set `OPEN_SOURCE_AI_BASE_URL` to the previous endpoint, or unset it to return to the existing provider chain.
2. Restart the application deployment.
3. Verify `/api/public/health` and one authenticated `/api/mia` request.
4. Keep the failed endpoint logs for diagnosis; never log prompts containing user data.

## Approval gate

Before creating a paid GPU instance, record:

- Provider and region.
- GPU type and count.
- Hourly price and expected monthly cost.
- Expected run duration.
- Model and licence.
- Owner approval.

No cloud resource should be started before that record exists.
