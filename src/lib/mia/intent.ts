export type MiaIntent =
  | "substitution"
  | "food_safety"
  | "meal_plan"
  | "pantry"
  | "technique"
  | "nutrition"
  | "recipe"
  | "general";

const INTENT_PATTERNS: { intent: MiaIntent; pattern: RegExp }[] = [
  {
    intent: "food_safety",
    pattern:
      /\b(safe|safety|leftover|leftovers|reheat|reheating|freeze|freezing|thaw|thawing|raw|undercook|food poisoning|storage|store|fridge|refrigerat|use by|expiry|expired|cross[- ]contamination)\b/i,
  },
  {
    intent: "substitution",
    pattern:
      /\b(substitut|substitute|instead of|replace|replacement|swap|alternative|allergic|allergy|intoleran|dairy[- ]free|gluten[- ]free|egg[- ]free|vegan)\b/i,
  },
  {
    intent: "meal_plan",
    pattern:
      /\b(meal plan|meal prep|weekly|week|plan my|planning|budget|shopping list|grocery|groceries|family meals|batch cook)\b/i,
  },
  {
    intent: "pantry",
    pattern: /\b(pantry|fridge|freezer|what can i (cook|make)|use up|left in my)\b/i,
  },
  {
    intent: "technique",
    pattern:
      /\b(how (do|can) i|technique|temperature|oven|air fryer|slow cooker|pressure cooker|braise|roast|grill|fry|boil|steam|bake|knead|thicken|reduce|sear|deglaze)\b/i,
  },
  {
    intent: "nutrition",
    pattern:
      /\b(calorie|calories|protein|carb|carbs|fat|nutrition|healthy|weight loss|weight gain|diabetic|blood sugar|cholesterol|fiber|fibre)\b/i,
  },
  {
    intent: "recipe",
    pattern:
      /\b(recipe|recipes|dish|dishes|cook|cooking|dinner|lunch|breakfast|dessert|snack|drink|bake|make)\b/i,
  },
];

export function detectMiaIntent(question: string): MiaIntent {
  const text = question.trim();
  if (!text) return "general";
  for (const { intent, pattern } of INTENT_PATTERNS) {
    if (pattern.test(text)) return intent;
  }
  return "general";
}

const GUIDANCE: Record<MiaIntent, string> = {
  substitution:
    "Intent: ingredient substitution. Give 2-3 safe options, the exact ratio, and the taste/texture change. Never suggest an allergen.",
  "food_safety":
    "Intent: food safety or storage. Give the safe temperature, time limit, or storage window, and state when to throw food away rather than risk it.",
  meal_plan:
    "Intent: meal planning or shopping. Give a realistic plan that reuses ingredients, fits the stated budget and time, and ends with a consolidated shopping list.",
  pantry:
    "Intent: cook from what the user has. Use only the pantry items listed in context where possible; name any small extras clearly. Suggest a specific dish, not a generic list.",
  technique:
    "Intent: cooking technique. Give the exact heat, time, pan or equipment, a doneness cue, and the most common mistake to avoid.",
  nutrition:
    "Intent: nutrition. Give practical food choices and clearly label numbers as estimates. Do not diagnose or prescribe.",
  recipe:
    "Intent: recipe request. Give one specific dish with time, servings, ingredients and quantities, numbered steps, and one tip. Do not dump several unrelated recipes.",
  general: "Answer the actual question first. Keep it practical and concise.",
};

export function miaIntentGuidance(intent: MiaIntent): string {
  return GUIDANCE[intent];
}
