// A household's own food is found by the last word of its German name and by the
// whole name. Such an entry never makes a match certain (match.ts).
import type { Id, Ingredient, LexiconEntry } from '../domain/types.ts';
import { lexicon } from './lexicon/index.ts';

const BUILT_IN: ReadonlySet<Id> = new Set(lexicon.map((entry) => entry.id));

export function ownEntries(ingredients: Iterable<Ingredient>): LexiconEntry[] {
  const entries: LexiconEntry[] = [];
  for (const { id, name } of ingredients) {
    if (BUILT_IN.has(id)) continue;
    const words =
      (name.de ?? '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/(\p{L})-(?=\p{L})/gu, '$1')
        .match(/\p{L}+/gu) ?? [];
    const last = words.at(-1);
    if (last === undefined) continue; // a name in other letters only
    entries.push({
      id,
      heads: [last],
      prefixes: [],
      ...(words.length > 1 ? { phrases: [words.join(' ')] } : {}),
      state: 'dry',
      sold: ['g', 'ml', 'piece'],
    });
  }
  return entries;
}
