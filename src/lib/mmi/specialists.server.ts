import {
  buildShoppingList,
  formatShoppingList,
  parseIngredient,
  scaleIngredientLines,
} from "./ingredients";
import type { MmiRouterTask } from "./router.server";
import type { MmiRetrievalContext } from "./retrieval.server";

type SpecialistAnswer = { reply: string; confidence: number };

function scaleFactor(message: string, originalServings?: number): number | null {
  const lower = message.toLowerCase();
  if (/\b(double|twice)\b/.test(lower)) return 2;
  if (/\btriple\b/.test(lower)) return 3;
  if (/\b(halve|half)\b/.test(lower)) return 0.5;
  const multiplier = lower.match(/\b(\d+(?:\.\d+)?)\s*x\b/);
  if (multiplier) return Number(multiplier[1]);
  const target = lower.match(/\b(?:for|to)\s+(\d+)\s+servings?\b/);
  if (target && originalServings && originalServings > 0) {
    return Number(target[1]) / originalServings;
  }
  return null;
}

/** Deterministic capabilities that do not need a language model. */
export function runSpecialistCapability(
  task: MmiRouterTask,
  message: string,
  context: MmiRetrievalContext = {},
): SpecialistAnswer | null {
  const ingredients = context.recipe?.ingredients ?? [];
  if (task === "recipe.scale" && ingredients.length > 0) {
    const factor = scaleFactor(message, context.recipe?.servings);
    if (!factor || factor <= 0) return null;
    return {
      reply: `Scaled ingredients (${factor}x):\n${scaleIngredientLines(ingredients, factor)
        .map((line) => `- ${line}`)
        .join("\n")}`,
      confidence: 0.9,
    };
  }

  if (task === "shopping.list" && ingredients.length > 0) {
    const list = formatShoppingList(buildShoppingList(ingredients));
    return {
      reply: `Shopping list:\n${list.map((line) => `- ${line}`).join("\n")}`,
      confidence: 0.9,
    };
  }

  if (task === "ingredient.identify") {
    const parsed = parseIngredient(message.replace(/^what is\s+/i, ""));
    if (parsed.quantity === null) return null;
    return {
      reply: `${parsed.quantity}${parsed.unit ? ` ${parsed.unit}` : ""} of ${parsed.item}.`,
      confidence: 0.7,
    };
  }

  return null;
}
