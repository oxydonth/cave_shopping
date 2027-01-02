// A matching context from the real foods, for tests. Brands here are invented.
import { aliases, sharedAliases } from '../data/ingredients/aliases.ts';
import { ingredients } from '../data/ingredients/index.ts';
import type { Decision, Id, Ingredient, MatchContext } from '../domain/types.ts';

export const shared: [string, Id[]][] = sharedAliases(aliases, ingredients).map((s) => [s.word, s.ids]);

export function context(
  changes: {
    decisions?: [string, Decision][];
    typical?: Record<Id, number>;
    own?: Ingredient[];
  } = {},
): MatchContext {
  return {
    decisions: new Map(changes.decisions),
    brands: new Set(['Musterhof', 'Gut Beispiel']),
    typicalCentsPerKg: (id) => changes.typical?.[id] ?? null,
    ingredients: changes.own
      ? new Map([...ingredients, ...changes.own.map((i) => [i.id, i] as const)])
      : ingredients,
    shared: new Map(shared),
  };
}
