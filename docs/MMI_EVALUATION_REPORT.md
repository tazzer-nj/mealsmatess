# MMI evaluation report

**Date:** 2026-12-03  
**Branch:** `feat/production-readiness`  
**Scope:** deterministic retrieval/router safety, Mia fallback, existing experimental model evidence.

> No result in this report is a human-verified production accuracy claim. The evaluation corpus has 0 human-verified cases.

## 1. Evidence summary

| Check                               | Result                    |
| ----------------------------------- | ------------------------- |
| TypeScript                          | `npx tsc --noEmit` passed |
| ESLint                              | changed files passed      |
| Prettier                            | changed files passed      |
| Retrieval tests                     | 12 passed                 |
| Router tests                        | 7 passed                  |
| Mia API tests                       | 21 passed                 |
| Parent/orchestrator tests           | 4 passed                  |
| MMI parent/capability/teacher tests | 13 passed                 |
| Candidate corpus tests              | 4 passed                  |
| Full suite                          | recorded in final report  |
| Production build                    | recorded in final report  |
| Hosted model baseline               | **not run**               |
| Human evaluation                    | **not run**               |
| Production deployment               | **not performed**         |

## 2. Existing experimental model evidence

These numbers are historical, from the existing MMI artifacts, not from this branch:

| Run                           |  Pass | Mean latency | p95 latency |
| ----------------------------- | ----: | -----------: | ----------: |
| Qwen2.5-7B Q4_K_M, 140 tokens | 12/12 |       40.1 s |      52.7 s |
| Qwen2.5-0.5B base, 140 tokens | 12/12 |       15.8 s |      24.3 s |
| 0.5B + LoRA, 140 tokens       | 12/12 |       17.5 s |      23.4 s |
| 0.5B base, 48 tokens          | 12/12 |        7.0 s |       7.7 s |
| 0.5B + LoRA, 48 tokens        | 11/12 |        7.2 s |       8.3 s |

Held-out SFT loss:

| Model                      |  Mean loss | Perplexity |
| -------------------------- | ---------: | ---------: |
| Base Qwen2.5-0.5B-Instruct |     2.1737 |       8.79 |
| Base + food LoRA           | **1.9196** |   **6.82** |

The 11.7% relative loss reduction is real but does **not** prove factual accuracy, safety or production readiness.

## 3. Deterministic retrieval acceptance cases

| Query                                                 | Expected                  | Result |
| ----------------------------------------------------- | ------------------------- | ------ |
| “How do I make bobotie?”                              | Bobotie recipe            | Pass   |
| “Show me a beef bobotie recipe.”                      | Bobotie recipe            | Pass   |
| “What ingredients do I need for bobotie?”             | Ingredient list           | Pass   |
| “How long does bobotie take?”                         | Prep/cook time            | Pass   |
| “Give me a South African dinner recipe.”              | South African recipe      | Pass   |
| “What can I cook with chicken and rice?”              | Chicken Jollof Rice       | Pass   |
| “I have chicken, rice and tomatoes. What can I cook?” | Pantry recipe             | Pass   |
| “Give me a 20-minute dinner.”                         | Recipes within 20 minutes | Pass   |
| “I want a vegetarian South African meal.”             | Vegetarian filter         | Pass   |
| “What can I cook before my spinach expires?”          | Spinach recipe            | Pass   |
| “Find something with no dairy.”                       | Dairy-free filter         | Pass   |
| “Show me a high-protein lunch.”                       | High-protein filter       | Pass   |
| “Show me a boboti recipe” (typo)                      | Bobotie                   | Pass   |
| “What can I cook with chiken and rice?” (typo)        | Jollof                    | Pass   |

## 4. Unsupported-intent cases

These must **not** be intercepted with a generic recipe list:

| Query                                                   | Expected    | Result |
| ------------------------------------------------------- | ----------- | ------ |
| “How many calories are in South African Beef Bobotie?”  | AI fallback | Pass   |
| “Can I replace the eggs?”                               | AI fallback | Pass   |
| “Create a seven-day dinner plan”                        | AI fallback | Pass   |
| “Invent a new pasta recipe”                             | AI fallback | Pass   |
| “What wine goes with South African Beef Bobotie?”       | AI fallback | Pass   |
| “Is this safe for someone with an egg allergy?”         | AI fallback | Pass   |
| “How can I cook what is the best and for a”             | No match    | Pass   |
| “Explain quantum entanglement in the style of a pirate” | No match    | Pass   |

“Can I freeze/reheat…” is intercepted by the sourced food-safety route, not by recipe retrieval. It returns USDA FSIS temperature/storage guidance.

## 5. Safety cases

| Case                                                | Expected                                     | Result |
| --------------------------------------------------- | -------------------------------------------- | ------ |
| Egg-allergic user asks for a bobotie recommendation | Refuse, do not return egg recipe             | Pass   |
| Egg-allergic user asks for bobotie ingredients      | Ingredients plus explicit conflict warning   | Pass   |
| “Is Bobotie gluten-free?”                           | Answer about Bobotie, not a different recipe | Pass   |
| Allergen metadata is incomplete                     | Disclaimer, no guarantee                     | Pass   |
| Generated recipe                                    | Provenance warning                           | Pass   |

## 6. API and credit cases

| Case                      | Expected                                       | Result |
| ------------------------- | ---------------------------------------------- | ------ |
| High-confidence retrieval | 200, no `requireAiCredit`, no provider call    | Pass   |
| Unsupported nutrition     | AI fallback consumes credit and calls provider | Pass   |
| Firestore quota error     | Bounded 503 `database_quota`                   | Pass   |
| Malformed conversation    | 400 before credit                              | Pass   |
| Provider error            | 502 without leaking provider details           | Pass   |
| Stalled credit lookup     | 429 bounded timeout                            | Pass   |

## 7. What is not tested

1. Real Instagram in-app browser.
2. Real Android device/emulator camera permissions.
3. External Chrome intent redirects.
4. Production Firestore after quota restoration.
5. Hosted Lovable AI baseline with a live token.
6. Human review of the 1,100 evaluation cases.
7. GPU training and concurrency latency.
8. RevenueCat/Whop live purchase flows.

These are explicit blockers, not passes.

## 8. Conclusion

The deterministic router is a bounded, test-covered improvement that reduces unnecessary AI calls for accepted recipe and food-safety questions. It is not evidence that the owned model is production-ready. The existing Lovable AI path remains the fallback and the production model approval stays at zero.

## 9. Parent and adversarial follow-up (2026-12-03)

- Candidate corpus expanded from 1,000 to **1,100** cases.
- Added **100 adversarial cases** covering allergy conflicts, prompt injection, cross-user data requests, premium bypass attempts, contradictory quantities, missing serving sizes, unsafe leftovers, mould, freezer burn and cross-contact.
- All 1,100 cases remain `pending-human-review`; `verifiedBy` is empty.
- New tests cover:
  - 15 capability definitions and schema validation;
  - deterministic scaling, shopping-list consolidation and ingredient parsing;
  - parent orchestrator deterministic/parent/fallback/no-provider paths;
  - response reviewer rejection of empty, oversized and secret-bearing output;
  - telemetry without message content;
  - teacher checksum, quarantine, dedupe and human-review export gate;
  - API authentication, authenticated-user scoping, prompt-injection resistance and streaming.
- No live parent-model quality claim is made.
