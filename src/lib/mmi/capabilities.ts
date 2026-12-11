import { z } from "zod";
import type { MmiRouterTask } from "./router.server";

export const MMI_CAPABILITY_IDS = [
  "recipe.intelligence",
  "ingredient.understanding",
  "nutrition.intelligence",
  "allergen.dietary",
  "food.safety",
  "ingredient.substitution",
  "meal.planning",
  "pantry.management",
  "expiry.prioritisation",
  "cooking.assistance",
  "recipe.scaling",
  "shopping.list",
  "food.image",
  "food.product",
  "general.food.qa",
] as const;

export type MmiCapabilityId = (typeof MMI_CAPABILITY_IDS)[number];
export type MmiCapabilityMode = "deterministic" | "retrieval" | "parent" | "blocked";

export type MmiCapability = {
  id: MmiCapabilityId;
  label: string;
  description: string;
  mode: MmiCapabilityMode;
  tasks: MmiRouterTask[];
  confidenceThreshold: number;
  safetyCritical: boolean;
  requiresUserContext: boolean;
};

export const MMI_CAPABILITIES: readonly MmiCapability[] = [
  {
    id: "recipe.intelligence",
    label: "Recipe intelligence",
    description: "Recipe discovery, retrieval, generation and provenance.",
    mode: "retrieval",
    tasks: [
      "recipe.search",
      "recipe.generate",
      "cooking.instructions",
      "cuisine.identify",
      "cooking.time",
    ],
    confidenceThreshold: 0.2,
    safetyCritical: true,
    requiresUserContext: false,
  },
  {
    id: "ingredient.understanding",
    label: "Ingredient understanding",
    description: "Parse quantities, units and ingredient names.",
    mode: "deterministic",
    tasks: ["ingredient.identify"],
    confidenceThreshold: 0.5,
    safetyCritical: false,
    requiresUserContext: false,
  },
  {
    id: "nutrition.intelligence",
    label: "Nutrition intelligence",
    description:
      "Traceable nutrition values and serving calculations; never fabricate missing values.",
    mode: "parent",
    tasks: ["nutrition.estimate"],
    confidenceThreshold: 0.5,
    safetyCritical: false,
    requiresUserContext: true,
  },
  {
    id: "allergen.dietary",
    label: "Allergen and dietary intelligence",
    description: "Saved allergy context, ingredient conflicts and conservative recommendations.",
    mode: "retrieval",
    tasks: ["allergen.check", "dietary.compatibility"],
    confidenceThreshold: 0.2,
    safetyCritical: true,
    requiresUserContext: true,
  },
  {
    id: "food.safety",
    label: "Food safety",
    description: "Sourced USDA FSIS temperatures, storage and reheating guidance.",
    mode: "deterministic",
    tasks: ["food.safety"],
    confidenceThreshold: 0.8,
    safetyCritical: true,
    requiresUserContext: false,
  },
  {
    id: "ingredient.substitution",
    label: "Ingredient substitutions",
    description: "Substitutions with quantity, function, texture, flavour and allergen impact.",
    mode: "parent",
    tasks: ["ingredient.substitute"],
    confidenceThreshold: 0.5,
    safetyCritical: true,
    requiresUserContext: true,
  },
  {
    id: "meal.planning",
    label: "Meal planning",
    description: "Preference-aware plans with pantry reuse and a validated shopping list.",
    mode: "parent",
    tasks: ["meal.plan"],
    confidenceThreshold: 0.5,
    safetyCritical: true,
    requiresUserContext: true,
  },
  {
    id: "pantry.management",
    label: "Pantry management",
    description: "Use authenticated pantry items without inventing inventory.",
    mode: "retrieval",
    tasks: ["pantry.prioritise"],
    confidenceThreshold: 0.2,
    safetyCritical: false,
    requiresUserContext: true,
  },
  {
    id: "expiry.prioritisation",
    label: "Food expiry prioritisation",
    description: "Prioritise user-provided dates; never invent expiry dates.",
    mode: "retrieval",
    tasks: ["expiry.recommend"],
    confidenceThreshold: 0.2,
    safetyCritical: true,
    requiresUserContext: true,
  },
  {
    id: "cooking.assistance",
    label: "Cooking assistance",
    description: "Ordered instructions and troubleshooting.",
    mode: "retrieval",
    tasks: ["cooking.instructions", "cooking.troubleshoot"],
    confidenceThreshold: 0.2,
    safetyCritical: true,
    requiresUserContext: false,
  },
  {
    id: "recipe.scaling",
    label: "Recipe scaling",
    description: "Deterministic quantity scaling with unit preservation.",
    mode: "deterministic",
    tasks: ["recipe.scale"],
    confidenceThreshold: 0.5,
    safetyCritical: false,
    requiresUserContext: false,
  },
  {
    id: "shopping.list",
    label: "Shopping-list generation",
    description: "Consolidate validated ingredients into a deduplicated list.",
    mode: "deterministic",
    tasks: ["shopping.list"],
    confidenceThreshold: 0.5,
    safetyCritical: false,
    requiresUserContext: true,
  },
  {
    id: "food.image",
    label: "Food image understanding",
    description:
      "Vision-assisted ingredient and dish understanding through the existing AI provider.",
    mode: "parent",
    tasks: ["food.image.understand", "recipe.image.relevance"],
    confidenceThreshold: 0.5,
    safetyCritical: false,
    requiresUserContext: false,
  },
  {
    id: "food.product",
    label: "Food product understanding",
    description: "Barcode and product-label understanding; no invented product data.",
    mode: "parent",
    tasks: ["food.product.identify"],
    confidenceThreshold: 0.5,
    safetyCritical: true,
    requiresUserContext: false,
  },
  {
    id: "general.food.qa",
    label: "General food questions",
    description: "Parent-model fallback for general food knowledge.",
    mode: "parent",
    tasks: ["mia.conversation"],
    confidenceThreshold: 0.3,
    safetyCritical: false,
    requiresUserContext: false,
  },
];

const CAPABILITY_BY_TASK = new Map<MmiRouterTask, MmiCapability>();
for (const capability of MMI_CAPABILITIES) {
  for (const task of capability.tasks) {
    if (!CAPABILITY_BY_TASK.has(task)) CAPABILITY_BY_TASK.set(task, capability);
  }
}

export function capabilityForTask(task: MmiRouterTask): MmiCapability {
  return CAPABILITY_BY_TASK.get(task) ?? MMI_CAPABILITIES[MMI_CAPABILITIES.length - 1]!;
}

export function capabilityById(id: MmiCapabilityId): MmiCapability {
  const capability = MMI_CAPABILITIES.find((entry) => entry.id === id);
  if (!capability) throw new Error(`Unknown MMI capability: ${id}`);
  return capability;
}

export const MmiCapabilityInputSchema = z.object({
  message: z.string().trim().min(1).max(4_000),
  context: z
    .object({
      preferences: z.record(z.unknown()).optional(),
      pantry: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
      recipe: z
        .object({
          name: z.string().trim().max(200).optional(),
          servings: z.number().positive().max(100).optional(),
          ingredients: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
        })
        .optional(),
    })
    .optional(),
});

export type MmiCapabilityInput = z.infer<typeof MmiCapabilityInputSchema>;

export const MmiCapabilityOutputSchema = z.object({
  reply: z.string().trim().min(1).max(12_000),
  capability: z.enum(MMI_CAPABILITY_IDS),
  provider: z.enum(["mmi", "open-source", "lovable", "vercel", "gemini", "local", "none"]),
  fallbackUsed: z.boolean(),
  confidence: z.number().min(0).max(1),
  safety: z
    .object({
      safe: z.boolean(),
      warnings: z.array(z.string().max(500)).max(20),
    })
    .optional(),
  latencyMs: z.number().nonnegative(),
});

export type MmiCapabilityOutput = z.infer<typeof MmiCapabilityOutputSchema>;

export function validateCapabilityOutput(value: unknown): MmiCapabilityOutput {
  return MmiCapabilityOutputSchema.parse(value);
}
