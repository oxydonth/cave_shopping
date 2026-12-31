// The built-in recipes, one file each. An id is never renamed or reused.
import type { Id, Recipe } from '../../domain/types.ts';

/** Sorted by id. The keys are file paths; a recipe's id is its file name. */
export function collect(files: Record<string, Recipe>): ReadonlyMap<Id, Recipe> {
  const byId = new Map<Id, Recipe>();
  for (const [path, recipe] of Object.entries(files)) {
    const name = path.slice(path.lastIndexOf('/') + 1, -'.ts'.length);
    if (recipe.id !== name) throw new Error(`Recipe ${recipe.id} is in the file ${path}`);
    if (byId.has(recipe.id)) throw new Error(`Two recipes are called ${recipe.id}`);
    byId.set(recipe.id, recipe);
  }
  return new Map([...byId].sort(([a], [b]) => (a < b ? -1 : 1)));
}

export const recipes: ReadonlyMap<Id, Recipe> = collect(
  import.meta.glob<Recipe>(['./german/*.ts', './persian/*.ts', './quick/*.ts'], {
    eager: true,
    import: 'default',
  }),
);
