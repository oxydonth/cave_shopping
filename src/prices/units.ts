// What a pack weighs. Volumes and pieces need a factor of the food.
import type { Id, Ingredient, Offer } from '../domain/types.ts';
import { lexicon } from './lexicon/index.ts';

const pieceWords = new Map<Id, Record<string, number>>(
  lexicon.flatMap((e) => (e.pieceGrams ? [[e.id, e.pieceGrams]] : [])),
);

// what a shop sells by the millilitre and the nutrition data has no density for; for prices only
const SOLD_BY_ML: Partial<Record<Id, number>> = { passata: 1.04, mayonnaise: 0.95, mustard: 1.05 };

/** Grams of one pack, or `null` where a factor is missing. `title` may name a smaller piece ("mini"). */
export function packGrams(
  ingredient: Ingredient,
  pack: NonNullable<Offer['pack']>,
  title = '',
): number | null {
  if (pack.unit === 'g') return pack.amount;
  let factor = ingredient.gramsPerMl ?? SOLD_BY_ML[ingredient.id];
  if (pack.unit === 'piece') {
    const lower = title.toLowerCase();
    const special = Object.entries(pieceWords.get(ingredient.id) ?? {}).find(([word]) =>
      lower.includes(word),
    );
    factor = special?.[1] ?? ingredient.gramsPerPiece;
  }
  return factor === undefined ? null : pack.amount * factor;
}
