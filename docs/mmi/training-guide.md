# MMI training guide (Phase 1 boundary)

Training is **out of scope for Phase 1**.

The repository contains a historical Qwen2.5-0.5B LoRA experiment trained on 152 SFT examples. It is experimental and is not approved for production. Phase 1 only prepares a reviewed 100-recipe pilot and a preview SFT file.

Before any training:

1. Freeze an accepted dataset version with provenance and licence clearance.
2. Resolve human-review and licence gates.
3. Keep validation and test splits separate from training.
4. Record base model, licence, dataset version, seed, hardware, loss and checkpoint checksum.
5. Compare against the base model and the previous best candidate.
6. Obtain explicit approval before promotion.
