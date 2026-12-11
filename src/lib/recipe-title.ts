export function recipeTitleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function recipeDocumentTitle(name: string): string {
  return `${name} | MealMate`;
}
