const UNITS = new Set([
  "g",
  "kg",
  "mg",
  "ml",
  "l",
  "tsp",
  "tbsp",
  "cup",
  "cups",
  "slice",
  "slices",
  "clove",
  "cloves",
  "can",
  "cans",
  "tin",
  "tins",
  "piece",
  "pieces",
  "whole",
  "pinch",
  "bunch",
  "packet",
  "pack",
  "sachet",
]);

const FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "¼": 0.25,
  "¾": 0.75,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
};

export type ParsedIngredient = {
  raw: string;
  quantity: number | null;
  unit: string | null;
  item: string;
};

function parseQuantity(token: string): number | null {
  const value = FRACTIONS[token] ?? Number(token);
  return Number.isFinite(value) ? value : null;
}

/** Parse a practical ingredient line without inventing missing quantities. */
export function parseIngredient(raw: string): ParsedIngredient {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return { raw, quantity: null, unit: null, item: "" };
  const match = text.match(
    /^(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+|[½¼¾⅓⅔])(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?\s*([a-zA-Z]+)?\s*(.*)$/,
  );
  if (!match) return { raw: text, quantity: null, unit: null, item: text };

  const first = match[1]!.includes("/")
    ? (() => {
        const [a, b] = match[1]!.split("/").map((part) => Number(part.trim()));
        return a && b ? a / b : null;
      })()
    : parseQuantity(match[1]!);
  const second = match[2] ? Number(match[2].replace(",", ".")) : null;
  const quantity = first === null ? null : second !== null ? (first + second) / 2 : first;
  const candidateUnit = match[3]?.toLowerCase() ?? null;
  const unit = candidateUnit && UNITS.has(candidateUnit) ? candidateUnit : null;
  const item = (unit ? match[4] : [match[3], match[4]].filter(Boolean).join(" ")).trim();
  return { raw: text, quantity, unit, item: item || text };
}

function formatQuantity(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(2)).toString();
}

export function scaleIngredient(ingredient: ParsedIngredient, factor: number): ParsedIngredient {
  if (!Number.isFinite(factor) || factor <= 0) return ingredient;
  return {
    ...ingredient,
    quantity: ingredient.quantity === null ? null : ingredient.quantity * factor,
  };
}

export function formatIngredient(ingredient: ParsedIngredient): string {
  return [
    ingredient.quantity === null ? "" : formatQuantity(ingredient.quantity),
    ingredient.unit ?? "",
    ingredient.item,
  ]
    .filter(Boolean)
    .join(" ");
}

export function scaleIngredientLines(lines: string[], factor: number): string[] {
  return lines.map((line) => formatIngredient(scaleIngredient(parseIngredient(line), factor)));
}

export type ShoppingListItem = {
  item: string;
  quantities: Array<{ quantity: number; unit: string | null }>;
  unquantified: boolean;
};

/** Consolidate identical items; never sum incompatible units. */
export function buildShoppingList(ingredientLines: string[]): ShoppingListItem[] {
  const grouped = new Map<string, ShoppingListItem>();
  for (const line of ingredientLines) {
    const parsed = parseIngredient(line);
    const key = parsed.item.toLowerCase();
    if (!key) continue;
    const current = grouped.get(key) ?? {
      item: parsed.item,
      quantities: [],
      unquantified: false,
    };
    if (parsed.quantity === null) current.unquantified = true;
    else current.quantities.push({ quantity: parsed.quantity, unit: parsed.unit });
    grouped.set(key, current);
  }
  return Array.from(grouped.values()).sort((a, b) => a.item.localeCompare(b.item));
}

export function formatShoppingList(items: ShoppingListItem[]): string[] {
  return items.map((entry) => {
    const totals = new Map<string, number>();
    for (const quantity of entry.quantities) {
      const key = quantity.unit ?? "";
      totals.set(key, (totals.get(key) ?? 0) + quantity.quantity);
    }
    const quantities = Array.from(totals.entries())
      .map(([unit, total]) => `${formatQuantity(total)}${unit ? ` ${unit}` : ""}`)
      .join(" + ");
    return [quantities, entry.unquantified ? "as needed" : "", entry.item]
      .filter(Boolean)
      .join(" ");
  });
}
