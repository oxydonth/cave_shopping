import type { LexiconEntry } from '../../domain/types.ts';
import { baking } from './baking.ts';
import { bakery } from './bakery.ts';
import { breakfast } from './breakfast.ts';
import { cans } from './cans.ts';
import { dairy } from './dairy.ts';
import { drinks } from './drinks.ts';
import { fish } from './fish.ts';
import { frozen } from './frozen.ts';
import { grains } from './grains.ts';
import { meat } from './meat.ts';
import { nuts } from './nuts.ts';
import { oils } from './oils.ts';
import { produce } from './produce.ts';
import { speciality } from './speciality.ts';
import { spices } from './spices.ts';

const ordinary: LexiconEntry[] = [
  ...produce,
  ...bakery,
  ...meat,
  ...fish,
  ...dairy,
  ...grains,
  ...cans,
  ...baking,
  ...breakfast,
  ...nuts,
  ...oils,
  ...spices,
  ...frozen,
  ...drinks,
  ...speciality,
];

/** The ids that also exist as a lactose-free product of their own. */
export const HAS_LACTOSE_FREE = [
  'milk-1-5',
  'milk-3-5',
  'yoghurt-1-5',
  'yoghurt-3-5',
  'greek-yoghurt',
  'quark-low-fat',
  'cream',
  'sour-cream',
  'creme-fraiche',
  'butter',
  'mozzarella',
  'cream-cheese',
];

export const LACTOSE_FREE = '-lactose-free';

// A version is found like its food, by a title that says "laktosefrei".
export const lexicon: readonly LexiconEntry[] = [
  ...ordinary,
  ...ordinary
    .filter((e) => HAS_LACTOSE_FREE.includes(e.id))
    .map((e) => ({ ...e, id: e.id + LACTOSE_FREE, needs: ['laktosefrei'] })),
];
