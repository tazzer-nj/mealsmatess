import reference from "../../../data/mmi/reference/food-safety.json";

export type MmiFoodSafetyAnswer = {
  reply: string;
  citations: string[];
  warnings: string[];
};

const PROTEIN_RULES: Array<[RegExp, keyof typeof reference.temperatures_c, string]> = [
  [/\b(chicken|turkey|poultry|duck)\b/i, "poultry", "poultry"],
  [/\b(mince|minced|ground meat|ground beef|burger)\b/i, "ground_meat", "ground meat"],
  [/\b(steak|beef|lamb|pork|roast|whole cut)\b/i, "whole_cuts", "whole cuts of meat"],
  [/\b(fish|salmon|tuna|hake|snoek)\b/i, "fish", "fish"],
  [/\b(egg|eggs|omelette|frittata)\b/i, "eggs", "egg dishes"],
];

export function answerFoodSafety(message: string): MmiFoodSafetyAnswer | null {
  const text = message.toLowerCase();
  const lines: string[] = [];
  const citations = reference.sources.map((source) => source.url);
  const warnings = [
    "Food-safety rules are general USDA FSIS guidance. Use a food thermometer and follow local authority advice.",
  ];

  const protein = PROTEIN_RULES.find(([pattern]) => pattern.test(text));
  if (protein) {
    const [, key, label] = protein;
    lines.push(
      `Cook ${label} to a safe minimum internal temperature of ${reference.temperatures_c[key]} °C.`,
    );
  }

  if (/\b(reheat|reheating|leftover|leftovers)\b/.test(text)) {
    lines.push(
      `Reheat leftovers to ${reference.temperatures_c.leftovers} °C and bring sauces, soups and gravy to a rolling boil.`,
    );
  }

  if (/\b(freez(e|ing)?|frozen)\b/.test(text)) {
    lines.push(
      `Freeze at ${reference.storage.freezer_max_c} °C or colder. Cool cooked food quickly, then freeze; thaw in the fridge, not on the counter.`,
    );
  }

  if (/\b(fridge|refrigerat|storage|store)\b/.test(text)) {
    lines.push(
      `Keep the fridge at ${reference.storage.refrigerator_max_c} °C or colder and refrigerate cooked food within ${reference.storage.room_temperature_max_hours} hours (${reference.storage.room_temperature_max_hours_above_32c} hour above 32 °C).`,
    );
  }

  if (/\b(room temperature|left out|counter)\b/.test(text)) {
    lines.push(
      `Do not leave perishable food at room temperature for more than ${reference.storage.room_temperature_max_hours} hours (${reference.storage.room_temperature_max_hours_above_32c} hour above 32 °C).`,
    );
  }

  if (lines.length === 0) return null;
  lines.push("When in doubt, throw it out rather than risk food poisoning.");
  return { reply: lines.join("\n"), citations, warnings };
}
