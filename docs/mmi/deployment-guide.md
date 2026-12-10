# MMI deployment guide (Phase 1 boundary)

No deployment occurred in Phase 1. The existing production site remains on the current AI provider path.

Release gates before any MMI deployment:

1. Repository audit.
2. Dataset pipeline and provenance validation.
3. Five-pass review completion.
4. Licence and human-verification gates.
5. Model evaluation and regression tests.
6. Staging integration.
7. Shadow-mode comparison.
8. Rollback rehearsal.
9. Explicit approval.

Keep Firebase, authentication, RevenueCat, Whop and the existing fallback untouched. Never deploy without authorisation.
