// The text of a new recipe file, from a row of the table.
import type { ExpectedRow } from '../check.ts';

/** Steps and groups are left for the author. */
export function renderRecipe(id: string, row: ExpectedRow): string {
  const recipe = {
    id,
    title: row.title,
    cuisine: row.cuisine,
    slots: row.slots,
    items: row.items.map(([ingredientId, grams, mark]) => ({
      ingredientId,
      grams,
      ...(mark?.includes('r') ? { raw: true } : {}),
      ...(mark?.includes('p') ? { plate: true } : {}),
    })),
    steps: [],
    ...(row.prepAheadHours ? { prepAhead: { hours: row.prepAheadHours, text: '' } } : {}),
    minutes: row.minutes,
    leftovers: row.leftovers,
    cookEarly: row.cookEarly,
  };
  return [
    "import type { Recipe } from '../../../domain/types.ts';",
    '',
    `export default ${JSON.stringify(recipe, null, 2)} satisfies Recipe;`,
    '',
  ].join('\n');
}
