// The rules that need nothing but the ingredient, for the build and for the app's
// forms. Pure, and it imports only types and lists.ts, so the app can bundle it.
// `Finding.values` holds numbers and field names, never a sentence.
import { AISLES, FAMILIES } from './lists.ts';
import type { Finding, Id, Ingredient, Label, RuleName } from '../../domain/types.ts';

export type { Finding, RuleName };

export interface CheckOptions {
  quality: 'published' | 'label'; // how exact the source of the numbers is
  otherKcal?: number; // energy of organic acids and polyols, which per100g does not list
  fibreKnown?: boolean; // false: a label without fibre, so kcal may be higher than the sum
  only?: RuleName[];
}

const TOLERANCE = {
  published: { kcal: 1, share: 0.01 },
  label: { kcal: 5, share: 0.05 },
} as const;
const MAX_MASS = 102; // grams in 100 g, with room for rounding
const MAX_KCAL = 902;
const MAX_KEEPS = 730;
// Far beyond anything a household buys or pours: these catch a slip of units.
const MAX_PACK_GRAMS = 50_000;
const MAX_GRAMS_PER_ML = 2;
const MAX_UNKNOWN_FIBRE = 40;

// A record, so that the compiler reports a label that is added to the type.
const LABELS: Record<Label, true> = {
  pork: true,
  alcohol: true,
  meat: true,
  fish: true,
  nuts: true,
  gluten: true,
  lactose: true,
  egg: true,
};

const LACTOSE: Record<NonNullable<Ingredient['lactose']>, true> = {
  butter: true,
  ripened: true,
  hidden: true,
  free: true,
};

type Values = Finding['values'];
const finding = (i: Ingredient, rule: RuleName, values: Values): Finding => ({
  id: i.id,
  rule,
  level: 'error',
  values,
});

// The comparisons are written so that NaN is a finding too.
function energy(i: Ingredient, o: CheckOptions): Finding[] {
  const { kcal, protein, fat, carbs, fibre, alcohol } = i.per100g;
  const expected = 4 * protein + 9 * fat + 4 * carbs + 2 * fibre + 7 * alcohol + (o.otherKcal ?? 0);
  const tolerance = TOLERANCE[o.quality];
  const allowed = Math.max(tolerance.kcal, tolerance.share * Math.abs(expected));
  const unknownFibre =
    o.fibreKnown === false
      ? 2 * Math.max(0, Math.min(MAX_UNKNOWN_FIBRE, 100 - protein - fat - carbs - alcohol))
      : 0;
  const difference = kcal - expected;
  if (difference >= -allowed && difference <= allowed + unknownFibre) return [];
  return [finding(i, 'energy', { field: 'kcal', kcal, expected, allowed })];
}

function mass(i: Ingredient): Finding[] {
  const { protein, fat, carbs, fibre, alcohol } = i.per100g;
  const sum = protein + fat + carbs + fibre + alcohol;
  return sum <= MAX_MASS ? [] : [finding(i, 'mass', { sum, max: MAX_MASS })];
}

function range(i: Ingredient): Finding[] {
  return (['kcal', 'protein', 'fat', 'carbs', 'fibre', 'alcohol'] as const).flatMap((field) => {
    const value = i.per100g[field];
    const max = field === 'kcal' ? MAX_KCAL : 100;
    return value >= 0 && value <= max ? [] : [finding(i, 'range', { field, value, min: 0, max })];
  });
}

function shape(i: Ingredient): Finding[] {
  const found: Finding[] = [];
  const wrong = (field: string, values: Values = {}) => found.push(finding(i, 'shape', { field, ...values }));
  const positive = (n: number) => n > 0 && Number.isFinite(n);

  if (!(i.edibleShare > 0 && i.edibleShare <= 1)) wrong('edibleShare', { value: i.edibleShare });
  for (const field of ['gramsPerPiece', 'pieceStep', 'gramsPerMl', 'cookedFactor'] as const) {
    const value = i[field];
    if (value !== undefined && !positive(value)) wrong(field, { value });
  }
  if (i.gramsPerMl !== undefined && i.gramsPerMl > MAX_GRAMS_PER_ML)
    wrong('gramsPerMl', { value: i.gramsPerMl, max: MAX_GRAMS_PER_ML });
  if (i.pieceStep !== undefined && i.gramsPerPiece === undefined) wrong('pieceStep');

  if (i.packs.length === 0) wrong('packs');
  for (const pack of i.packs)
    if (!(positive(pack.grams) && pack.grams <= MAX_PACK_GRAMS)) wrong('packs', { value: pack.grams });
  const first = i.packs[0];
  if (first?.label === 'lose' && first.grams !== i.gramsPerPiece) wrong('packs', { value: first.grams });

  if (!AISLES.some((a) => a.id === i.aisle)) wrong('aisle');
  if (i.labels.some((l) => !Object.hasOwn(LABELS, l))) wrong('labels');
  if (new Set(i.labels).size !== i.labels.length) wrong('labels');
  if (i.labels.includes('pork') && !i.labels.includes('meat')) wrong('labels');
  if (i.family !== undefined && !FAMILIES.some((f) => f.id === i.family)) wrong('family');
  // Made from milk even without lactose: "No milk at all" leaves it out by the label.
  if (i.lactose !== undefined && !(Object.hasOwn(LACTOSE, i.lactose) && i.labels.includes('lactose')))
    wrong('lactose');
  if (i.versionOf === i.id) wrong('versionOf');
  if (i.rawAnimal && !i.labels.includes('meat') && !i.labels.includes('fish')) wrong('rawAnimal');
  if (i.name.de.trim() === '') wrong('name.de');
  if (i.name.en.trim() === '') wrong('name.en');

  for (const state of ['closed', 'opened', 'frozen'] as const) {
    const days = i.keepsDays[state];
    if (days === undefined) {
      if (state !== 'frozen') wrong(`keepsDays.${state}`);
      continue;
    }
    if (!(Number.isInteger(days) && days >= 0 && days <= MAX_KEEPS))
      wrong(`keepsDays.${state}`, { value: days });
  }
  const { closed, opened, frozen } = i.keepsDays;
  if (opened > closed) wrong('keepsDays.opened', { value: opened, max: closed });
  // In the frozen aisle `closed` and `opened` already mean "in the freezer".
  if (i.aisle === 'frozen' && frozen !== undefined) wrong('keepsDays.frozen', { value: frozen });
  return found;
}

export const rules: Record<RuleName, (i: Ingredient, o: CheckOptions) => Finding[]> = {
  energy,
  mass,
  range,
  shape,
};

export function checkIngredient(i: Ingredient, o: CheckOptions): Finding[] {
  return (o.only ?? (Object.keys(rules) as RuleName[])).flatMap((name) => rules[name](i, o));
}

/**
 * A version against the food it replaces: that food exists and is no version itself,
 * and whoever avoids one of the two by its family avoids both.
 */
export function checkVersion(i: Ingredient, ingredients: ReadonlyMap<Id, Ingredient>): Finding[] {
  if (i.versionOf === undefined) return [];
  const ordinary = ingredients.get(i.versionOf);
  if (!ordinary || ordinary.versionOf !== undefined) return [finding(i, 'shape', { field: 'versionOf' })];
  return ordinary.family === i.family ? [] : [finding(i, 'shape', { field: 'family' })];
}
