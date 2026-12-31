// The one list of other names for the foods, for WP8, WP11 and WP12: German,
// English and Persian in Latin letters. Hand-written.
import type { Id, Ingredient } from '../../domain/types.ts';

export const aliases: Record<Id, string[]> = {};

/** The form in which two words count as the same. */
export const foldWord = (word: string): string =>
  word
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('\u064a', '\u06cc') // Arabic yeh to Persian
    .replaceAll('\u0643', '\u06a9') // Arabic kaf to Persian
    .replaceAll('\u200c', ' ') // half-space
    .trim();

/** The words, names included, that fit more than one id. */
export function sharedAliases(
  a: Record<Id, string[]>,
  i: ReadonlyMap<Id, Ingredient>,
): { word: string; ids: Id[] }[] {
  const byWord = new Map<string, Set<Id>>();
  const add = (word: string, id: Id) => {
    const folded = foldWord(word);
    if (folded !== '') byWord.set(folded, (byWord.get(folded) ?? new Set()).add(id));
  };
  for (const [id, ingredient] of i)
    for (const name of [ingredient.name.de, ingredient.name.en, ingredient.name.fa]) if (name) add(name, id);
  for (const [id, words] of Object.entries(a)) for (const word of words) add(word, id);
  return [...byWord].filter(([, ids]) => ids.size > 1).map(([word, ids]) => ({ word, ids: [...ids] }));
}
