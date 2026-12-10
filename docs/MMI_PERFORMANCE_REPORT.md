# MMI performance report

**Date:** 2026-12-03  
**Environment:** local CPU container, no GPU, no live parent credential.  
**Method:** `tsx` micro-benchmark of the deterministic router; test-suite timings; production build. These are local measurements, not production SLOs.

## 1. Deterministic router

400 calls across four representative messages:

| Metric | Result |
|---|---|
| Samples | 400 |
| Mean | 0.72 ms |
| p50 | 0.62 ms |
| p95 | 1.79 ms |
| Max | 10.68 ms |

The first call includes module/JIT warm-up. Later calls are sub-millisecond. This confirms that retrieval and deterministic safety answers can bypass the parent and AI-credit path with negligible latency.

## 2. Parent provider

| Metric | Result |
|---|---|
| Live p50 / p95 | **Not measured** — no valid parent credential |
| Retry cap | 2 attempts by default (`MMI_PARENT_MAX_RETRIES`, 0–2) |
| Request timeout | 35 s in Mia; 30 s default in wrapper |
| Streaming | Supported through the existing provider stream |
| Fallback | Safe capability-specific reply or bounded API error |

Do not claim a parent latency SLO until a staging key is used.

## 3. Existing model benchmarks

The manifest records the existing CPU 0.5B experiments. They are experimental and are not production routes:

- `qwen2.5-0.5b-food-lora`: 6/12 cases passed, p95 10,470 ms, mean 9,137 ms, local CPU.
- Larger 7B CPU runs are far above an interactive budget.

## 4. Database and API

- Profile and pantry reads are parallelised and bounded by a timeout.
- Context-load failure degrades to an answer without private context instead of crashing.
- AI credit preflight is bounded; a stalled lookup returns 429 rather than hanging.
- Deterministic answers skip credit lookup.
- Parent failures return a bounded 502/503 instead of a blank screen.

## 5. Frontend loading

- Existing loading states were not redesigned.
- No new full-page loading screen was added.
- Admin status loads in parallel with other admin queries and is cached for 60 s.
- MMI status is fetched only for admins.

## 6. Known performance risks

1. Parent latency and rate limits are unmeasured.
2. Firestore quota exhaustion can still block context loading; the API now returns a clear error.
3. Streaming review is post-hoc; unsafe streamed content is not retracted.
4. The teacher CLI is intentionally synchronous and manual.
5. Image and recipe performance were not re-benchmarked in this session.

## 7. Verification commands

```bash
npx tsc --noEmit
npx eslint .
npx vitest run
npm run build
```

Results are recorded in `docs/MMI_FINAL_REPORT.md`.
