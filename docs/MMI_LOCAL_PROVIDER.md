# MMI local CPU provider

## Purpose

The CPU provider keeps Mia testable without hosted AI credits and without fake
responses. It is a development and low-volume fallback, not the production
model.

- Model: `Qwen2.5-0.5B-Instruct`
- Licence: Apache-2.0
- Runtime: CPU, `transformers` + `torch`
- Transport: OpenAI-compatible `/v1/chat/completions`
- Binding: `127.0.0.1` by default

Production uses the vLLM profile in
[docs/mmi/production-inference.md](./mmi/production-inference.md).

## Start the model

```bash
python3 -m pip install torch --index-url https://download.pytorch.org/whl/cpu
python3 -m pip install -r scripts/mmi/requirements-training.txt
MMI_LOCAL_API_KEY=<local secret> npm run mmi:local
```

The server loads `.models/qwen2.5-0.5b-instruct` by default. Download it once:

```bash
python3 -c "from huggingface_hub import snapshot_download; snapshot_download('Qwen/Qwen2.5-0.5B-Instruct', local_dir='.models/qwen2.5-0.5b-instruct')"
```

Override the path with `MMI_LOCAL_MODEL_PATH`. Override the served identifier with
`MMI_LOCAL_MODEL_NAME`; it must match `MMI_LOCAL_MODEL` in the app.

## Point MealMate at it

Add to `.env.local`:

```bash
MMI_INFERENCE_PROFILE=local-cpu
MMI_LOCAL_ENDPOINT=http://127.0.0.1:8000/v1
MMI_LOCAL_MODEL=qwen2.5-0.5b-instruct
MMI_LOCAL_API_KEY=<local secret>
MMI_LOCAL_FALLBACK=true
```

Then start the app:

```bash
npm run dev
```

`MMI_LOCAL_FALLBACK=true` allows a hosted fallback only for the local profile.
Production never uses the local endpoint.

## Health and readiness

```bash
curl -H "Authorization: Bearer $MMI_LOCAL_API_KEY" http://127.0.0.1:8000/health
curl -H "Authorization: Bearer $MMI_LOCAL_API_KEY" http://127.0.0.1:8000/ready
curl -H "Authorization: Bearer $MMI_LOCAL_API_KEY" http://127.0.0.1:8000/v1/models
```

`/health` is liveness. `/ready` returns `503` while the model is loading and
`200` only when it is ready.

## Request contract

The server validates:

- JSON content type and a 1 MB body limit
- non-empty `messages` with valid roles and string content
- integer `max_tokens`
- `temperature` between 0 and 2
- boolean `stream`
- `model` equal to the served model identifier

Streaming responses end with `data: [DONE]`. The app also validates the `model`
field in non-streaming responses and stream chunks.

## Safety limits

- The 0.5B model can produce incorrect or incomplete cooking advice.
- Deterministic food-safety, scaling, shopping-list and ingredient tasks still
  run before the model.
- The response reviewer still rejects empty, unsafe or provider-detail-leaking
  output.
- Never bind the CPU server to `0.0.0.0` on a public machine.
- Never set `MMI_LOCAL_ENDPOINT` or `MMI_LOCAL_UNMETERED` on Vercel.
- The app has no hardcoded local model default; `MMI_LOCAL_MODEL` is required and
  must match the server's served model. The app checks `/v1/models` before use.
- The base weights are not committed; keep them outside git.
