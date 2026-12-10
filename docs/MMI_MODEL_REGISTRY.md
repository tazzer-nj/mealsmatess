# MMI model registry

**Current status:** 0 approved models, 0 production routes. All open-weight models are candidates or experimental.

## 1. States

| State | Meaning |
|---|---|
| `candidate` | Identified but not trained or evaluated |
| `evaluating` | Has an adapter/checkpoint but has not passed evaluation |
| `evaluated` | Has an evaluation report; not yet approved |
| `approved` | Passed all promotion gates |
| `production` | Explicitly deployed to a production route |
| `deprecated` | Retained for reference; must not receive traffic |

## 2. Required fields

Every entry must include model ID, version, base model, training dataset version, training configuration, checkpoint location, evaluation report, known limitations, approval status and deployment status.

## 3. Current registry

| Model | State | Evidence | Blocker |
|---|---|---|---|
| `qwen2.5-0.5b-food-lora` | evaluating | 40-step CPU LoRA; held-out loss 2.17 → 1.92 | 0 human-verified cases; CC BY-SA review |
| `qwen2.5-0.5b-instruct` | candidate | CPU latency baseline | Not trained for food tasks |
| `qwen2.5-7b-instruct` | candidate | No production run | No GPU; CPU p95 ~53 s |
| `qwen2.5-14b-instruct` | candidate | No run | Needs 40 GB VRAM |
| `llama-3.1-8b-instruct` | candidate | No run | Licence and GPU review |
| `gemma-2-9b-it` | candidate | No run | Licence and GPU review |
| `phi-3.5-mini-instruct` | candidate | No run | Not evaluated |
| `qwen2.5-vl-7b-instruct` | candidate | No run | Vision evaluation absent |
| `whisper-large-v3-turbo` | candidate | No run | Voice evaluation absent |
| `kokoro-82m` | candidate | No run | Voice evaluation absent |
| `bge-m3` | candidate | No run | Retrieval evaluation absent |
| `flux.1-schnell` | candidate | No run | Image evaluation absent |
| Other candidate entries | candidate | Registry only | No run |

## 4. Promotion requirements

1. 1,000 human-verified evaluation cases.
2. Zero critical safety failures.
3. Pass rate ≥ 95%.
4. p95 latency ≤ 8,000 ms.
5. Cost ≤ $0.02/request.
6. No regression against the current baseline.
7. Licence and provenance approval.
8. Reproducible training evidence.
9. Rollback tested.
10. Explicit human approval.

## 5. Current decision

The parent provider is production-capable independently of owned models. **Do not confuse parent readiness with owned-model approval.** The existing Lovable/Vercel/Gemini path remains the fallback; the 0.5B adapter is not wired into production.

## 6. Update procedure

```bash
node scripts/mmi/build_manifest.mjs
npx vitest run src/test/mmi-registry.test.ts src/test/mmi-manifest.test.tsx
npm test
npm run build
```

Only a human approver may change a state to `approved` or `production`.
