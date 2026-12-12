import type { MmiModel, MmiRoute, MmiTask } from "./types";

/**
 * Candidate open-weight models for MealMate Intelligence.
 *
 * Nothing here is approved for production. A model becomes "approved" only
 * after the evaluation and promotion gates in evaluation.ts pass.
 */
export const MMI_MODELS: readonly MmiModel[] = [
  {
    id: "qwen2.5-7b-instruct",
    family: "Qwen2.5",
    version: "7B-Instruct",
    license: "Apache-2.0",
    licenseUrl: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct",
    parametersB: 7.6,
    contextWindow: 32_768,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist", "visual.script", "recipe.import"],
    minVramGb: 24,
    status: "candidate",
    sourceUrl: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct",
    notes: "Strong multilingual baseline; good first self-hosted candidate for RAG answers.",
  },
  {
    id: "qwen2.5-0.5b-instruct",
    family: "Qwen2.5",
    version: "0.5B-Instruct",
    license: "Apache-2.0",
    licenseUrl: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct",
    parametersB: 0.49,
    contextWindow: 32_768,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist"],
    minVramGb: 2,
    status: "candidate",
    sourceUrl: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct",
    notes: "CPU latency baseline: 12/12 candidate smoke cases at 48 tokens, p95 7.7s.",
  },
  {
    id: "qwen2.5-0.5b-food-lora",
    family: "Qwen2.5 + LoRA",
    version: "0.5B-Instruct + food LoRA r=8",
    license: "Apache-2.0 base; CC BY-SA 4.0 training text",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    parametersB: 0.49,
    contextWindow: 32_768,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist", "recipe.generate", "ingredient.substitute"],
    minVramGb: 2,
    status: "evaluating",
    sourceUrl:
      "https://github.com/tazzer-nj/mealsmatess/tree/feat/production-readiness/data/mmi/models/qwen2.5-0.5b-food-lora",
    notes:
      "40-step CPU experiment; held-out loss 2.17 -> 1.92. Not human-verified; licence review required.",
  },
  {
    id: "qwen2.5-0.5b-documents-lora",
    family: "Qwen2.5 + LoRA",
    version: "0.5B-Instruct + documents LoRA r=8 (20 steps)",
    license: "Apache-2.0 base; CC BY-SA 4.0 Wikibooks training text",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    parametersB: 0.49,
    contextWindow: 32_768,
    modalities: ["text"],
    tasks: [
      "food.qa",
      "recipe.generate",
      "recipe.ingredients",
      "cooking.instructions",
      "cuisine.identify",
    ],
    minVramGb: 2,
    status: "evaluating",
    sourceUrl: "data/mmi/models/qwen2.5-0.5b-documents-lora",
    notes:
      "20-step CPU LoRA over 740 free/open document examples. Held-out loss 1.8072 -> 1.4036 (perplexity 6.09 -> 4.07), but samples still hallucinate (Bobotie labelled Japanese) and CPU latency is 2.7-23.5s. Not human-verified; not approved.",
  },
  {
    id: "qwen2.5-7b-food-qlora",
    family: "Qwen2.5 + QLoRA",
    version: "7B-Instruct + food QLoRA r=16 (Phase 3)",
    license: "Apache-2.0 base; CC BY-SA 4.0 training text",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    parametersB: 7.6,
    contextWindow: 32_768,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist", "recipe.generate", "ingredient.substitute"],
    minVramGb: 16,
    status: "evaluating",
    sourceUrl: "https://www.kaggle.com/code/ttmine/mmi-phase-3-training",
    notes:
      "Kaggle T4 4-bit QLoRA pilot: 40 steps, 122 train / 6 eval rows. Test loss 2.4334 -> 1.3895 (perplexity 11.40 -> 4.01). Tool-calling 10 cases: base 6/10, adapter 5/10; JSON valid 10/10 vs 8/10. Not approved for tool routing; no human review.",
  },
  {
    id: "qwen2.5-14b-instruct",
    family: "Qwen2.5",
    version: "14B-Instruct",
    license: "Apache-2.0",
    licenseUrl: "https://huggingface.co/Qwen/Qwen2.5-14B-Instruct",
    parametersB: 14.7,
    contextWindow: 32_768,
    modalities: ["text"],
    tasks: ["recipe.generate", "meal.plan", "recipe.import"],
    minVramGb: 40,
    status: "candidate",
    sourceUrl: "https://huggingface.co/Qwen/Qwen2.5-14B-Instruct",
    notes: "Higher-quality recipe generation candidate; needs more GPU headroom than 7B.",
  },
  {
    id: "llama-3.1-8b-instruct",
    family: "Llama 3.1",
    version: "8B-Instruct",
    license: "Llama 3.1 Community License",
    licenseUrl: "https://llama.meta.com/llama3_1/license/",
    parametersB: 8,
    contextWindow: 128_000,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist", "recipe.import"],
    minVramGb: 24,
    status: "candidate",
    sourceUrl: "https://huggingface.co/meta-llama/Llama-3.1-8B-Instruct",
    notes: "Long-context comparison candidate; licence has acceptable-use and attribution terms.",
  },
  {
    id: "gemma-2-9b-it",
    family: "Gemma 2",
    version: "9B-IT",
    license: "Gemma Terms of Use",
    licenseUrl: "https://ai.google.dev/gemma/terms",
    parametersB: 9,
    contextWindow: 8_192,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist"],
    minVramGb: 24,
    status: "candidate",
    sourceUrl: "https://huggingface.co/google/gemma-2-9b-it",
    notes: "Useful quality comparison; licence is not OSI-open and has use restrictions.",
  },
  {
    id: "phi-3.5-mini-instruct",
    family: "Phi-3.5",
    version: "mini-instruct",
    license: "MIT",
    licenseUrl: "https://huggingface.co/microsoft/Phi-3.5-mini-instruct",
    parametersB: 3.8,
    contextWindow: 128_000,
    modalities: ["text"],
    tasks: ["food.qa", "cooking.assist"],
    minVramGb: 8,
    status: "candidate",
    sourceUrl: "https://huggingface.co/microsoft/Phi-3.5-mini-instruct",
    notes: "Low-cost CPU/small-GPU fallback for simple FAQ and intent tasks.",
  },
  {
    id: "qwen2.5-vl-7b-instruct",
    family: "Qwen2.5-VL",
    version: "7B-Instruct",
    license: "Apache-2.0",
    licenseUrl: "https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct",
    parametersB: 7,
    contextWindow: 32_768,
    modalities: ["text", "vision"],
    tasks: ["vision.ingredients", "vision.dish", "image.relevance"],
    minVramGb: 24,
    status: "candidate",
    sourceUrl: "https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct",
    notes: "Primary open vision candidate for pantry and dish recognition.",
  },
  {
    id: "whisper-large-v3-turbo",
    family: "Whisper",
    version: "large-v3-turbo",
    license: "MIT",
    licenseUrl: "https://huggingface.co/openai/whisper-large-v3-turbo",
    parametersB: 0.8,
    contextWindow: 448,
    modalities: ["audio", "text"],
    tasks: ["speech.transcribe"],
    minVramGb: 8,
    status: "candidate",
    sourceUrl: "https://huggingface.co/openai/whisper-large-v3-turbo",
    notes: "Accurate multilingual speech recognition; can run on CPU for short commands.",
  },
  {
    id: "kokoro-82m",
    family: "Kokoro",
    version: "82M",
    license: "Apache-2.0",
    licenseUrl: "https://huggingface.co/hexgrad/Kokoro-82M",
    parametersB: 0.082,
    contextWindow: 512,
    modalities: ["text", "audio"],
    tasks: ["speech.synthesise"],
    minVramGb: 4,
    status: "candidate",
    sourceUrl: "https://huggingface.co/hexgrad/Kokoro-82M",
    notes: "Lightweight TTS candidate for hands-free cooking mode.",
  },
  {
    id: "bge-m3",
    family: "BGE",
    version: "M3",
    license: "MIT",
    licenseUrl: "https://huggingface.co/BAAI/bge-m3",
    parametersB: 0.57,
    contextWindow: 8_192,
    modalities: ["text"],
    tasks: ["recommendation", "food.qa", "cooking.assist"],
    minVramGb: 8,
    status: "candidate",
    sourceUrl: "https://huggingface.co/BAAI/bge-m3",
    notes: "Multilingual embeddings for recipe, ingredient and FAQ retrieval.",
  },
  {
    id: "flux.1-schnell",
    family: "FLUX.1",
    version: "schnell",
    license: "Apache-2.0",
    licenseUrl: "https://huggingface.co/black-forest-labs/FLUX.1-schnell",
    parametersB: 12,
    contextWindow: 512,
    modalities: ["text", "image"],
    tasks: ["image.generate"],
    minVramGb: 16,
    status: "candidate",
    sourceUrl: "https://huggingface.co/black-forest-labs/FLUX.1-schnell",
    notes: "Fast text-to-image candidate; verify food realism before replacing stock photos.",
  },
  {
    id: "sdxl-base-1.0",
    family: "Stable Diffusion XL",
    version: "1.0",
    license: "CreativeML OpenRAIL++-M",
    licenseUrl: "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0",
    parametersB: 3.5,
    contextWindow: 77,
    modalities: ["text", "image"],
    tasks: ["image.generate"],
    minVramGb: 12,
    status: "candidate",
    sourceUrl: "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0",
    notes: "Alternative image model with use restrictions; compare before adoption.",
  },
];

export const MMI_TASK_ROUTES: Readonly<Record<MmiTask, MmiRoute>> = {
  "recipe.generate": {
    task: "recipe.generate",
    engine: "generative",
    primaryModelId: "qwen2.5-14b-instruct",
    fallbackModelIds: ["qwen2.5-7b-instruct", "current-provider"],
    rationale:
      "Structured recipe JSON benefits from the larger candidate; keep 7B and the current API as fallbacks.",
    productionReady: false,
  },
  "recipe.import": {
    task: "recipe.import",
    engine: "generative",
    primaryModelId: "qwen2.5-14b-instruct",
    fallbackModelIds: ["qwen2.5-7b-instruct", "current-provider"],
    rationale: "Scraped metadata can be noisy; use the larger model and validate the JSON schema.",
    productionReady: false,
  },
  "food.qa": {
    task: "food.qa",
    engine: "retrieval",
    primaryModelId: "qwen2.5-7b-instruct",
    fallbackModelIds: ["phi-3.5-mini-instruct", "current-provider"],
    rationale:
      "RAG over verified food knowledge keeps answers grounded and cheaper than a larger model.",
    productionReady: false,
  },
  "cooking.assist": {
    task: "cooking.assist",
    engine: "retrieval",
    primaryModelId: "qwen2.5-7b-instruct",
    fallbackModelIds: ["phi-3.5-mini-instruct", "current-provider"],
    rationale:
      "Short, grounded cooking guidance with retrieval and one-step-at-a-time voice behaviour.",
    productionReady: false,
  },
  "meal.plan": {
    task: "meal.plan",
    engine: "deterministic",
    primaryModelId: "qwen2.5-14b-instruct",
    fallbackModelIds: ["current-provider"],
    rationale:
      "Use a deterministic optimiser for constraints and the model only to write meal descriptions.",
    productionReady: false,
  },
  "ingredient.substitute": {
    task: "ingredient.substitute",
    engine: "deterministic",
    primaryModelId: null,
    fallbackModelIds: ["qwen2.5-7b-instruct", "current-provider"],
    rationale:
      "Curated substitution graph first; generative fallback only when the graph has no safe match.",
    productionReady: false,
  },
  "nutrition.estimate": {
    task: "nutrition.estimate",
    engine: "deterministic",
    primaryModelId: null,
    fallbackModelIds: [],
    rationale:
      "Nutrition must come from a sourced food-composition database, never a language model.",
    productionReady: false,
  },
  recommendation: {
    task: "recommendation",
    engine: "deterministic",
    primaryModelId: "bge-m3",
    fallbackModelIds: [],
    rationale:
      "Rank by explicit preferences, pantry and nutrition rules; embeddings add semantic similarity only.",
    productionReady: false,
  },
  "pantry.prioritise": {
    task: "pantry.prioritise",
    engine: "deterministic",
    primaryModelId: null,
    fallbackModelIds: [],
    rationale: "Expiry and waste prioritisation are deterministic scheduling problems.",
    productionReady: false,
  },
  "vision.ingredients": {
    task: "vision.ingredients",
    engine: "vision",
    primaryModelId: "qwen2.5-vl-7b-instruct",
    fallbackModelIds: ["current-provider"],
    rationale:
      "Open vision model candidate for pantry photos; never infer items that are not visible.",
    productionReady: false,
  },
  "vision.dish": {
    task: "vision.dish",
    engine: "vision",
    primaryModelId: "qwen2.5-vl-7b-instruct",
    fallbackModelIds: ["current-provider"],
    rationale:
      "Dish recognition and portion estimation need a vision model plus a deterministic nutrition lookup.",
    productionReady: false,
  },
  "image.relevance": {
    task: "image.relevance",
    engine: "vision",
    primaryModelId: "qwen2.5-vl-7b-instruct",
    fallbackModelIds: ["current-provider"],
    rationale: "Score candidate photos against the recipe before storing them.",
    productionReady: false,
  },
  "image.generate": {
    task: "image.generate",
    engine: "image",
    primaryModelId: "flux.1-schnell",
    fallbackModelIds: ["sdxl-base-1.0", "current-provider"],
    rationale:
      "Open image model candidate for recipe photography; stock search remains the first choice.",
    productionReady: false,
  },
  "speech.transcribe": {
    task: "speech.transcribe",
    engine: "speech",
    primaryModelId: "whisper-large-v3-turbo",
    fallbackModelIds: [],
    rationale: "Local transcription avoids sending cooking audio to a third party.",
    productionReady: false,
  },
  "speech.synthesise": {
    task: "speech.synthesise",
    engine: "speech",
    primaryModelId: "kokoro-82m",
    fallbackModelIds: ["current-provider"],
    rationale: "Lightweight local TTS for hands-free cooking guidance.",
    productionReady: false,
  },
  "visual.script": {
    task: "visual.script",
    engine: "generative",
    primaryModelId: "qwen2.5-7b-instruct",
    fallbackModelIds: ["current-provider"],
    rationale: "Scene scripts are short and structured; a 7B model is enough once evaluated.",
    productionReady: false,
  },
};

export function getMmiModel(id: string): MmiModel | undefined {
  return MMI_MODELS.find((model) => model.id === id);
}

export function routeForTask(task: MmiTask): MmiRoute {
  return MMI_TASK_ROUTES[task];
}

export function modelsForTask(task: MmiTask): MmiModel[] {
  return MMI_MODELS.filter((model) => model.tasks.includes(task));
}

export function approvedModels(): MmiModel[] {
  return MMI_MODELS.filter((model) => model.status === "approved");
}

export function assertProductionRoute(task: MmiTask): MmiRoute {
  const route = routeForTask(task);
  if (!route.productionReady) {
    throw new Error(`MMI route for ${task} has not passed the production promotion gate.`);
  }
  return route;
}
