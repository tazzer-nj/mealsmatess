import { answerFoodSafety } from "./food-safety";
import { answerMmiFaq, type MmiFaqAnswer } from "./faq";
import { runSpecialistCapability } from "./specialists.server";
import {
  answerMmiRetrieval,
  retrieveMmiRecipesScored,
  type MmiRetrievalContext,
  type MmiRetrievalSafety,
} from "./retrieval.server";

export type MmiRouterTask =
  | "recipe.search"
  | "recipe.generate"
  | "ingredient.identify"
  | "ingredient.substitute"
  | "nutrition.estimate"
  | "dietary.compatibility"
  | "allergen.check"
  | "meal.plan"
  | "pantry.prioritise"
  | "expiry.recommend"
  | "cooking.instructions"
  | "cooking.troubleshoot"
  | "food.safety"
  | "cuisine.identify"
  | "cooking.time"
  | "recipe.scale"
  | "shopping.list"
  | "food.product.identify"
  | "food.image.understand"
  | "recipe.image.relevance"
  | "mia.conversation";

export type MmiRouterResult = {
  task: MmiRouterTask;
  status: "answered" | "fallback" | "blocked";
  intercept: boolean;
  reply?: string;
  recipeIds: string[];
  confidence: number;
  safety?: MmiRetrievalSafety;
  warnings: string[];
  citations: string[];
  engine: "deterministic" | "retrieval";
  latencyMs: number;
};

export function classifyMmiTask(message: string): MmiRouterTask {
  const lower = message.toLowerCase();
  if (/\b(image|photo|picture|scan|barcode|label)\b/.test(lower)) {
    return /\b(barcode|product|label)\b/.test(lower)
      ? "food.product.identify"
      : "food.image.understand";
  }
  if (/\b(calorie|calories|nutrition|macros?)\b/.test(lower)) return "nutrition.estimate";
  if (/\b(allerg|gluten[- ]free|dairy[- ]free|egg[- ]free|nut[- ]free|safe for)\b/.test(lower)) {
    return "allergen.check";
  }
  if (/\b(substitut|substitute|replace|replacement|swap|instead of)\b/.test(lower)) {
    return "ingredient.substitute";
  }
  if (/\b(meal plan|weekly plan|seven[- ]day|7[- ]day|plan my meals)\b/.test(lower)) {
    return "meal.plan";
  }
  if (/\b(shopping list|grocery|groceries)\b/.test(lower)) return "shopping.list";
  if (/\b(expir|use up|before .* goes off|waste)\b/.test(lower)) return "expiry.recommend";
  if (
    /\b(pantry|fridge|i have|using what i have|what can i (cook|make)|what should i (cook|make))\b/.test(
      lower,
    )
  ) {
    return "pantry.prioritise";
  }
  if (
    /\b(safe to eat|food safety|internal temperature|leftover|reheat|freez(e|ing|er)?|refrigerat|storage|store|room temperature)\b/.test(
      lower,
    )
  ) {
    return "food.safety";
  }
  if (
    /\b(burn(t|ing)?|too salty|too sweet|too dry|too thick|too thin|soggy|stuck|curdl(e|ed|ing)?)\b/.test(
      lower,
    )
  ) {
    return "cooking.troubleshoot";
  }
  if (/\b(scale|double|halve|half|servings?|portions?)\b/.test(lower)) return "recipe.scale";
  if (/^\s*(what is|identify)\s+\d/.test(lower)) return "ingredient.identify";
  if (/\bingredient/.test(lower)) return "recipe.search";
  if (/\b(which cuisine|what cuisine|where .* from)\b/.test(lower)) return "cuisine.identify";
  if (/\b(how long|take to cook|cooking time|prep time)\b/.test(lower)) return "cooking.time";
  if (/\b(create|generate|invent|make up)\b.*\brecipe\b/.test(lower)) return "recipe.generate";
  if (/\b(how (do|can) i|steps|instructions|method)\b/.test(lower)) {
    return "cooking.instructions";
  }
  if (/\b(recipe|recipes|show me|find|dish|dinner|lunch|breakfast)\b/.test(lower)) {
    return "recipe.search";
  }
  return "mia.conversation";
}

function retrievalResult(
  task: MmiRouterTask,
  answer: ReturnType<typeof answerMmiRetrieval>,
  started: number,
): MmiRouterResult {
  if (!answer) {
    return {
      task,
      status: "fallback",
      intercept: false,
      recipeIds: [],
      confidence: 0,
      warnings: ["No high-confidence MMI match; Mia's AI provider will answer."],
      citations: [],
      engine: "retrieval",
      latencyMs: Date.now() - started,
    };
  }
  return {
    task,
    status: answer.safety.safe ? "answered" : "blocked",
    intercept: true,
    reply: answer.reply,
    recipeIds: answer.recipeIds,
    confidence: answer.confidence,
    safety: answer.safety,
    warnings: answer.warnings,
    citations: answer.citations,
    engine: "retrieval",
    latencyMs: Date.now() - started,
  };
}

function faqResult(task: MmiRouterTask, faq: MmiFaqAnswer, started: number): MmiRouterResult {
  return {
    task,
    status: "answered",
    intercept: true,
    reply: faq.reply,
    recipeIds: [],
    confidence: faq.confidence,
    warnings: ["General kitchen guidance; check labels and local food-safety advice."],
    citations: faq.citations,
    engine: "deterministic",
    latencyMs: Date.now() - started,
  };
}

function fallbackResult(task: MmiRouterTask, started: number, warning: string): MmiRouterResult {
  return {
    task,
    status: "fallback",
    intercept: false,
    recipeIds: [],
    confidence: 0,
    warnings: [warning],
    citations: [],
    engine: "deterministic",
    latencyMs: Date.now() - started,
  };
}

/**
 * Central deterministic MMI router. It only intercepts tasks it can answer from
 * accepted recipe data; everything else falls through to Mia's existing AI
 * providers instead of returning a generic recipe list.
 */
export function routeMmiRequest(
  message: string,
  context: MmiRetrievalContext = {},
): MmiRouterResult {
  const started = Date.now();
  const task = classifyMmiTask(message);
  const faq = answerMmiFaq(message);
  const faqFirst = new Set<MmiRouterTask>([
    "mia.conversation",
    "cooking.troubleshoot",
    "nutrition.estimate",
    "ingredient.substitute",
    "cooking.time",
    "pantry.prioritise",
    "expiry.recommend",
  ]);
  try {
    if (faq && faqFirst.has(task)) return faqResult(task, faq, started);
    switch (task) {
      case "recipe.search":
      case "cooking.instructions":
      case "cuisine.identify":
      case "cooking.time":
      case "allergen.check":
      case "dietary.compatibility": {
        const answer = answerMmiRetrieval(message, context);
        if (answer) return retrievalResult(task, answer, started);
        if (faq) return faqResult(task, faq, started);
        return retrievalResult(task, null, started);
      }

      case "food.safety": {
        if (faq) return faqResult(task, faq, started);
        const answer = answerFoodSafety(message);
        if (!answer) {
          if (faq) return faqResult(task, faq, started);
          return fallbackResult(
            task,
            started,
            "No authoritative MMI food-safety rule matched; Mia's AI provider will answer.",
          );
        }
        return {
          task,
          status: "answered",
          intercept: true,
          reply: answer.reply,
          recipeIds: [],
          confidence: 0.9,
          warnings: answer.warnings,
          citations: answer.citations,
          engine: "deterministic",
          latencyMs: Date.now() - started,
        };
      }

      case "pantry.prioritise":
      case "expiry.recommend": {
        const refersToSavedPantry = /\b(pantry|fridge)\b/i.test(message);
        if (refersToSavedPantry && !context.pantry?.length) {
          const reply =
            task === "expiry.recommend"
              ? "I can't see any pantry items yet. Add what you have on the Pantry page and I'll tell you what to use first."
              : "I can't see any pantry items yet. Open Pantry to add what you have, or tell me a few ingredients and I'll find a recipe.";
          return {
            task,
            status: "answered",
            intercept: true,
            reply,
            recipeIds: [],
            confidence: 0.9,
            warnings: [],
            citations: [],
            engine: "deterministic",
            latencyMs: Date.now() - started,
          };
        }
        const answer = answerMmiRetrieval(message, context);
        if (answer) return retrievalResult(task, answer, started);
        const matches = retrieveMmiRecipesScored(message, 5, context);
        if (matches.length === 0) {
          return fallbackResult(
            task,
            started,
            "No accepted recipe matched the pantry request; Mia's AI provider will answer.",
          );
        }
        const names = matches
          .filter((entry) => entry.safety.safe)
          .map((entry) => `- ${entry.recipe.name} (${entry.recipe.cuisine ?? "International"})`);
        return {
          task,
          status: "answered",
          intercept: true,
          reply: `I found these accepted recipes using your ingredients:\n${names.join("\n")}\n\nCheck which extra ingredients you still need before cooking.`,
          recipeIds: matches.map((entry) => entry.recipe.id),
          confidence: matches[0]?.confidence ?? 0,
          safety: matches[0]?.safety,
          warnings: ["Recipe data is generated and not human-verified."],
          citations: matches[0]?.recipe.source_url ? [matches[0].recipe.source_url] : [],
          engine: "retrieval",
          latencyMs: Date.now() - started,
        };
      }

      case "recipe.scale":
      case "shopping.list":
      case "ingredient.identify": {
        const answer = runSpecialistCapability(task, message, context);
        if (!answer) {
          return fallbackResult(
            task,
            started,
            "No recipe ingredient context was supplied for this deterministic task; Mia's AI provider will answer.",
          );
        }
        return {
          task,
          status: "answered",
          intercept: true,
          reply: answer.reply,
          recipeIds: [],
          confidence: answer.confidence,
          warnings: ["Calculated from the recipe ingredients supplied by the user."],
          citations: [],
          engine: "deterministic",
          latencyMs: Date.now() - started,
        };
      }

      case "recipe.generate":
        return fallbackResult(
          task,
          started,
          "No approved owned generator is promoted; Mia's existing AI provider will generate the recipe.",
        );
      case "nutrition.estimate":
        return fallbackResult(
          task,
          started,
          "No sourced nutrition record matched; Mia's AI provider will answer and must label values as estimates.",
        );
      case "ingredient.substitute":
        return fallbackResult(
          task,
          started,
          "No source-backed substitution graph matched; Mia's AI provider will answer with safety caveats.",
        );
      case "meal.plan":
        return fallbackResult(
          task,
          started,
          "No approved deterministic meal planner is promoted; Mia's AI provider will answer.",
        );
      case "cooking.troubleshoot":
      case "food.product.identify":
      case "food.image.understand":
      case "recipe.image.relevance":
      case "mia.conversation":
        return faq
          ? faqResult(task, faq, started)
          : fallbackResult(
              task,
              started,
              "No deterministic MMI capability; Mia's AI provider will answer.",
            );
      default:
        return fallbackResult(
          task,
          started,
          "No deterministic MMI capability; Mia's AI provider will answer.",
        );
    }
  } catch (error) {
    console.warn("[MMI router] deterministic route failed", {
      task,
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return fallbackResult(
      task,
      started,
      "MMI deterministic route failed; Mia's AI provider will answer.",
    );
  }
}
