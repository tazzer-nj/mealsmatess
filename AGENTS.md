<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

- Recipe photos come from src/lib/recipe-images.server.ts (official image APIs + AI relevance check), stored on the recipe row and cached; never pick unverified images client-side. Why: accuracy and API cost control.
- FoodiesFeed photos are matched in `scripts/neon/foodiesfeed-match.ts` and written by `scripts/neon/refresh-foodiesfeed-images.ts`; the R2 host is allowlisted in `src/lib/recipe-image.ts`. Keep matching server-side and never let the client choose unverified images. Why: one image source of truth and no browse-driven API cost.
- MMI answers from the bundled deterministic set first, then `src/server/neon-mmi.server.ts` queries the Neon `recipes` table when the static set cannot answer. Keep the Neon path behind `MMI_NEON_RETRIEVAL` and preserve allergen/preference scoring. Why: the full catalog is in Neon, but the curated pilot set is the safer default.

- Pantry management lives on /pantry and shares myPantryQuery with generation controls; this keeps ingredient edits and cooking prompts consistent.
- Reuse CookingInput for home and AI chef, with visualViewport shell metrics for keyboard clearance; this prevents duplicated camera/pantry navigation and covered inputs.
- Keep branding logo separate from ChefMascot artwork; this preserves the user logo while making the assistant recognizable.

- RecipeImage renders stored/curated media only; explicit search events call authenticated ensureRecipeImage and bulk backfill stays disabled, preventing browse-driven image costs.
- The shared bottom navigation always has exactly Home, Dining, AI Chef, Planner, and Profile; Pantry remains accessible through AI Chef.
- Keep typography and admin/onboarding presentation tokens in the global stylesheet; expand the shared shell only for the admin workspace so analytics have room without changing consumer layouts.

- Rewards, achievements, levels and challenges live in `src/lib/rewards.ts`; keep XP/points definitions there and let `src/lib/xp.ts` re-export them. Why: one source of truth for Mia celebrations, the Rewards Centre, profile cards and history.
- XP and achievements are written only by server functions (`src/lib/xp.server.ts`) with deterministic `dedupe_key` values. Client calls go through `awardXpWithCelebration`; never trust client-supplied point totals.
- The Rewards Centre is `/rewards` with `/rewards/history`; Settings and the profile gamification card link to it. The global celebration host is mounted in `src/routes/__root.tsx` so every genuine award can show Mia and the share card.
- Action point values can be overridden in Firestore `app_settings/reward_points` (a map of action name to points); challenge rewards come from the `challenges.xp_reward` field. Keep server-side validation for recipe, meal-plan and collection entity IDs.
- New rewards collections (`xp_events`, `user_achievements`, `user_stats`, `user_challenges`, `achievement_shares`) stay server-only through the default-deny Firestore rule; do not add client writes.

- Offline support uses `src/sw.ts` (injectManifest) plus `src/lib/query-persistence.ts`; keep `/sw.js` registration in `src/client.tsx` and run `scripts/fix-nitro-sw-manifest.mjs` after builds because Nitro fingerprints public assets before VitePWA writes the final worker.
- Offline writes are intentionally blocked with clear toasts; never claim a save succeeded without a server response. Cached reads exclude auth/entitlement data; account-owned queries are only restored for the matching signed-in user and are cleared on sign-out or account switch.

- MealMate Intelligence (MMI) is the owned-AI programme in `src/lib/mmi` and `docs/mmi/architecture.md`. Every candidate model starts as `candidate`; never mark a route `productionReady` without 1,000 human-verified eval cases, zero safety failures and a passing benchmark. Keep the current Gemini/Lovable/Vercel Gateway path as the temporary fallback until then.
- Dataset records need source URL, approved licence, SHA-256 checksum and human verification before training. Never promote unverified AI output into training data; nutrition must come from a sourced composition database, not an LLM.
- Firestore queries must push filters, ordering, offsets, limits and counts into Firestore. `src/server/firebase-admin.ts` only bounds substring scans; do not reintroduce full-collection reads for a `.limit()` query. `data/mmi/eval-candidates.jsonl` is a 1,100-case candidate corpus (100 adversarial), not human-verified data; only `scripts/mmi/review_eval_cases.mjs` may mark a case human-verified.
- MMI data moves raw -> validated -> training (`data/mmi/raw`, `validated`, `training`). After changing data or result files, run `node scripts/mmi/build_manifest.mjs`; the admin MMI tab imports `data/mmi/manifest.json` and must show 0 approved models until the human-verification gate passes. The 0.5B food LoRA is an experimental CC BY-SA-trained adapter, not a production route.
- Mia shadow traffic is opt-in only (`MMI_SHADOW_ENABLED=true` plus `MMI_SHADOW_ENDPOINT`). It runs after the production reply, has a short timeout and logs metadata only; never make it block or replace the user-facing answer.

- Parent AI runs through `src/lib/mmi/parent/` and the existing Lovable/Vercel/Gemini provider chain; never add a parallel backend or expose provider keys. `/api/mia` must stay deterministic-first, then parent, with response review, bounded retries and safe fallback. Deterministic answers must not consume AI credits.
- Neon is an optional server-only read-through recipe store (`DATABASE_URL`, `NEON_DATABASE_URL` or `POSTGRES_URL`). Firebase remains primary; a missing or failing Neon database must never block the recipe catalog. Apply `db/neon/schema.sql`, seed with `npm run neon:seed`, and never expose the connection string to Vite or client code. The seed writes curated recipes plus the 35 MMI retrieval recipes; curated photos live at stable `/recipe-images/<slug>.webp` paths, and MMI recipes only reuse a photo when the dish matches exactly.
- Parent output is untrusted. Teacher candidates from `npm run mmi:teacher` are pending human review; `exportTrainingJsonl()` must keep `requireHumanReview: true` and never treat automated validation as human verification.
- Admin MMI status comes from `getMmiStatus()` and must remain admin-only, aggregate-only and free of message text, user IDs, keys or raw provider errors. Update `data/mmi/manifest.json` after data changes so the admin tab stays honest.

- MMI parent can use an opt-in localhost Qwen2.5-0.5B provider (`MMI_LOCAL_ENDPOINT`, `npm run mmi:local`). Keep it localhost-only, never in Vercel, and keep deterministic food-safety/scaling/shopping routes ahead of it. Why: the hosted key has no credits, but the local model is experimental and must not be presented as production-approved.
- The text provider chain also accepts any OpenAI-compatible open-source endpoint through `OPEN_SOURCE_AI_BASE_URL`, `OPEN_SOURCE_AI_API_KEY` (optional for local Ollama) and `OPEN_SOURCE_AI_MODEL`. A self-hosted endpoint must name an explicit model; the app verifies it against `GET {base}/models` before inference. It is tried first when configured, then Lovable/Vercel/Gemini. Keep these server-only; never expose them to Vite.
- `src/lib/mmi/faq.ts` is the fast deterministic question bank (100+ kitchen, safety, storage, substitution and South African food answers). Add new answers there with a source citation and a focused regex; do not let a broad pattern steal recipe or pantry queries.
- `scripts/neon/generate-recipe-candidates.ts` writes original generated recipes to `recipe_candidates` with `status='pending_review'`. Never insert generated candidates directly into `recipes`; publish only after human review. FoodiesFeed images are assigned in the script and attribution is stored on each row.

- Local model dev mode: `MMI_LOCAL_UNMETERED=true` may skip Firebase quota only when `MMI_LOCAL_ENDPOINT` is set, `VERCEL`/`VERCEL_ENV` are unset, `NODE_ENV` is not `production`, the production vLLM profile is not active, and Firebase Admin is unavailable. It is a localhost escape hatch; never set it on Vercel. Production still enforces credits through Firebase Admin.
- Neon meal requests (`dinner`, `breakfast`, `lunch`, `snack`, `dessert`) prefer `meal_type`/`category` rows before keyword fallback, then apply the normal allergen, pantry and dietary ranking. Keep meal-type matching in scoring so generic "what should I cook" requests return recipes instead of falling through to the parent model.

- Kaggle GPU pre-flight is `scripts/mmi/kaggle/diagnostic.py` (kernel `ttmine/mmi-gpu-diagnostic`). It clones `feat/mmi-independent-ai`; update `REPO_BRANCH` after merge. Read `docs/mmi/kaggle-gpu-enablement.md` for results and exact commands.
- On 2x T4, Qwen2.5-7B 4-bit QLoRA fits one GPU at about 8.11 GB of 14.4 GB usable. Use `--dtype float16`: bf16 smoke tests pass, but T4 has no native bf16. `device_map="auto"` is single-process, not DDP; the second T4 stays idle until a `torchrun` path is added.
- `prepare_dataset_batches.py` groups by `recordId`, then `source.url`, then the `id` prefix. Keep all rows from one recipe in the same split; the current pilot is 122 train / 6 validation / 24 test with 0 groups spanning splits.
- Self-hosted MMI runtimes live in `deploy/mmi`: `docker-compose.production.yml` (vLLM on NVIDIA GPU behind Caddy) and `docker-compose.cpu.yml` (Transformers on CPU, smoke tests and low-volume hosts, loopback-only). Both expose an OpenAI-compatible, bearer-protected `/v1` API. Point the app at either with server-only `OPEN_SOURCE_AI_BASE_URL`, `OPEN_SOURCE_AI_MODEL` and `OPEN_SOURCE_AI_API_KEY`; never use `MMI_LOCAL_*` on Vercel. Keep `OPEN_SOURCE_AI_MODEL` equal to the served model name; the app checks `/v1/models`. Use `MMI_PARENT_TIMEOUT_MS` for slower CPU hosts. The 0.5B CPU model is a smoke-test model, not a production answer route. See `docs/mmi/local-inference.md`.
- OpenAI-compatible streaming must stop as soon as the server sends `[DONE]`; do not wait for the socket to close. `scripts/mmi/local_parent_server.py` must send `[DONE]` even after a mid-stream error, and `src/test/ai-engine-stream.test.ts` guards the client side. Otherwise Mia stays on "Thinking" forever after a complete answer.

- Production MMI uses `MMI_INFERENCE_PROFILE=production-vllm` with `OPEN_SOURCE_AI_BASE_URL` (HTTPS only), an exact `OPEN_SOURCE_AI_MODEL`, and no `MMI_LOCAL_*` variables. `deploy/mmi/docker-compose.production.yml` keeps vLLM on a private Docker network with no host port; Caddy terminates TLS and publishes only 80/443. Never publish 8000 directly. See `docs/mmi/production-inference.md`.
- `MMI_LOCAL_UNMETERED` is ignored on Vercel and when the production profile is active. Production inference must pass `npm run mmi:test:inference` against the real HTTPS endpoint plus `scripts/mmi/check_mmi_endpoint.mjs` before deployment is called complete; local CPU tests do not prove GPU production readiness.
