// WP2's foods from its seed files, as far as they go without the nutrition values:
// `per100g` is all zero until ingredients.json is generated (step 5 of WP-3).
import type { Id, Ingredient } from '../../../domain/types.ts';
import { IDS_BY_AISLE } from '../../ingredients/ids.ts';
import type { Aisle } from '../../ingredients/lists.ts';

type Seed = Omit<Ingredient, 'source' | 'per100g' | 'aisle' | 'stockUp'>;

const files = import.meta.glob<Seed[]>('../../../../tools/nutrition/seed/*.json', {
  eager: true,
  import: 'default',
});
const aisleOf = new Map<Id, Aisle>(
  Object.entries(IDS_BY_AISLE).flatMap(([aisle, ids]) => ids.map((id) => [id, aisle as Aisle])),
);

export const foods: ReadonlyMap<Id, Ingredient> = new Map(
  Object.values(files)
    .flat()
    .map((seed) => [
      seed.id,
      {
        ...seed,
        source: { kind: 'other', ref: 'seed' },
        per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0, alcohol: 0 },
        aisle: aisleOf.get(seed.id)!,
        stockUp: aisleOf.get(seed.id) === 'speciality',
      },
    ]),
);
