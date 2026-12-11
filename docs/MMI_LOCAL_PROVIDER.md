# MMI Local Parent Provider

## Purpose

The hosted Lovable account currently returns `402 Not enough credits`. To keep Mia testable without fake responses, MealMate supports an opt-in local parent model:

- **Model:** Qwen2.5-0.5B-Instruct
- **Licence:** Apache-2.0
- **Runtime:** CPU, `transformers` + `torch`
- **Transport:** local OpenAI-compatible `/v1/chat/completions`
- **Binding:** `127.0.0.1` by default

This is a development and fallback path. It is **not approved for production traffic** and has not passed human-verified safety evaluation.

## Start the model

```bash
npm run mmi:local
```

The server loads `.models/qwen2.5-0.5b-instruct` by default. Download it once with:

```bash
python3 -c "from huggingface_hub import snapshot_download; snapshot_download('Qwen/Qwen2.5-0.5B-Instruct', local_dir='.models/qwen2.5-0.5b-instruct')"
```

Override the path with:

```bash
MMI_LOCAL_MODEL_PATH=/path/to/qwen2.5-0.5b-instruct npm run mmi:local
```

Health check:

```bash
curl http://127.0.0.1:8000/health
```

## Point MealMate at it

Add to `.env.local`:

```bash
MMI_LOCAL_ENDPOINT=http://127.0.0.1:8000/v1
MMI_LOCAL_MODEL=qwen2.5-0.5b-instruct
```

Then start the app:

```bash
npm run dev
```

When `MMI_LOCAL_ENDPOINT` is set, the MMI parent provider reports `local` and uses the local model before the hosted provider. Remove the variable to restore the hosted provider.

## Verified behaviour

- Real generation through `orchestrateParentReply`: **pass**
- Streaming path through `streamParentReply`: **pass**
- Explicit `probeParentProvider`: **pass**
- Deterministic scaling, shopping-list and ingredient routing: **pass**
- Hosted Lovable 402 safe fallback: **pass**

Observed local latency on this machine:

| Path                    | Latency |
| ----------------------- | ------- |
| Short reply, non-stream | ~2.3s   |
| Explicit probe          | ~2.8s   |
| Short streamed reply    | ~2.2s   |

## Safety limits

- The model is small and can produce incorrect or incomplete cooking advice.
- Deterministic food-safety, scaling, shopping-list and ingredient tasks still run before the model.
- The response reviewer still rejects empty, unsafe or provider-detail-leaking output.
- Never bind the local server to `0.0.0.0` on a public machine. It has no authentication.
- Do not set `MMI_LOCAL_ENDPOINT` in Vercel. Vercel cannot reach a developer laptop, and a 0.5B model is not a production replacement for the hosted parent.
- The local model is not included in `data/mmi/models` because base weights are ~950 MB; keep them outside git.
