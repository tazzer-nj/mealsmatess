# Phase 5 report — infrastructure and production architecture

Status: **investigated; not provisioned**. No paid service was activated.

## Neon

Checked free-tier limits from public pricing information (2026): approximately 100 projects, 1 GB storage per project, 100 CU-hours per project per month, scale-to-zero after idle. Sources: `https://neon.com/pricing`, `https://neon.com/docs/introduction/plans`.

- No Neon account, token or connection string exists in this environment.
- Nothing was created or migrated.
- Firebase authentication and existing production data were not touched.
- Current MMI retrieval uses local SQLite FTS5; this is the safe R0 fallback.
- A future Neon migration must use a separate MMI database and indexes; it must not replace Firebase auth.

## Cloudflare

Checked free-tier limits from public documentation (2026):

- Workers: 100,000 requests/day, 10 ms CPU/invocation, 128 MB memory.
- R2: 10 GB-month storage, 1 million Class A and 10 million Class B operations/month, no egress fee.
- D1: 5 million rows read/day, 100,000 rows written/day, 5 GB storage.

Sources: `https://developers.cloudflare.com/workers/platform/limits/`, `https://developers.cloudflare.com/r2/pricing/`, `https://developers.cloudflare.com/d1/platform/limits/`.

- No Cloudflare account or token exists in this environment.
- No Worker, R2 bucket or D1 database was created.
- The 10 ms CPU limit is not suitable for hosting a large LLM.
- R2 could store exports/adapters later; it is not required for this phase.

## Storage architecture

```text
data/mmi/validated/            accepted recipe JSONL
data/mmi/datasets/v2-500/      versioned dataset, reviews, manifest
data/mmi/datasets/exports/     checksum-verified exports
data/mmi/retrieval/            SQLite FTS5 index
data/mmi/models/               adapters and registry
data/mmi/results/              benchmarks and training evidence
data/mmi/evaluation/           deterministic evaluation cases/results
```

## Security

- No secrets are committed or exposed to the frontend.
- The app keeps server-side Firebase/RevenueCat/Whop handling unchanged.
- Retrieval is server-side and read-only.
- The Mia retrieval shortcut is enabled by default. Set `MMI_RETRIEVAL_ENABLED=false` to disable it.
- No public unauthenticated admin endpoint was added.
- No destructive operation was run.

## Performance

- Retrieval p95: 1.14 ms on 35 accepted recipes.
- The 500-record dataset is not yet indexed for user-facing retrieval; only accepted records are.
- CPU generative inference is ~7.5-10 s mean and not suitable for production chat.
- The existing provider fallback remains the production inference path.

## Self-hosted inference status (2026-12-12)

- The GPU 7B vLLM profile, Caddy TLS proxy and compose files are prepared.
- The application enforces HTTPS for non-loopback endpoints, requires an explicit
  model id, and checks `GET {base}/models` before inference.
- `MMI_LOCAL_UNMETERED` is ignored on Vercel, in production, when the production
  profile is active, or when Firebase Admin is configured.
- No Docker image build, real GPU inference, Vercel deployment, Android test or
  Instagram in-app browser test has been completed in this environment.
- See [local-inference.md](./local-inference.md) and
  [production-inference.md](./production-inference.md).

## Deployment

- Production build passes.
- No Vercel deployment was attempted because no deployment authorization/token was provided in this phase.
- Local production preview returned HTTP 200; headless Chromium loaded `MealMate · Home`.
- No domain, project or previous deployment was changed.
- Self-hosted inference is **prepared, not verified** in the target environment.
