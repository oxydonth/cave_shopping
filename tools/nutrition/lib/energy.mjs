// Our own energy values. The published ones count available oligosaccharides
// twice for some foods, and labels and USDA count carbohydrate differently.

/** kcal that organic acids and sugar alcohols add to the five listed nutrients. */
export const otherKcal = ({ OA, POLYL }) => 3 * (OA ?? 0) - 1.6 * (POLYL ?? 0);

export const kcalOf = ({ protein, fat, carbs, fibre, alcohol }, other = 0) =>
  4 * protein + 9 * fat + 4 * carbs + 2 * fibre + 7 * alcohol + other;

const tidy = (n) => Math.round(n * 1000) / 1000; // drops floating point noise only

const MAIN = ['PROT625', 'FAT', 'CHO', 'FIBT'];

/** per100g from a BLS row, or the columns that keep the food out. */
export function fromBls(values) {
  const missing = MAIN.filter((name) => values[name] === null || values[name] === undefined);
  if (missing.length > 0) return { missing };
  const per100g = {
    protein: values.PROT625,
    fat: values.FAT,
    carbs: values.CHO,
    fibre: values.FIBT,
    alcohol: values.ALC ?? 0,
  };
  const other = tidy(otherKcal(values));
  return {
    per100g: { kcal: tidy(kcalOf(per100g, other)), ...per100g },
    otherKcal: other,
    assumedZero: ['ALC', 'OA', 'POLYL', 'OLSAC'].filter((name) => values[name] === null),
  };
}

/** per100g from a source that is not the BLS: an EU label (`available`) or USDA (`byDifference`). */
export function fromOther(row) {
  const { carbMethod, protein, fat, carbohydrate, fibre, alcohol = 0, organicAcids = 0 } = row;
  if (carbMethod !== 'available' && carbMethod !== 'byDifference')
    throw new Error('a row without a known carbMethod');
  const numbers = { protein, fat, carbohydrate, fibre, alcohol, organicAcids };
  for (const [name, value] of Object.entries(numbers))
    if (typeof value !== 'number' || !(value >= 0)) throw new Error(`a row without ${name}`);
  const carbs = tidy(carbMethod === 'byDifference' ? Math.max(0, carbohydrate - fibre) : carbohydrate);
  const per100g = { protein, fat, carbs, fibre, alcohol };
  const other = tidy(otherKcal({ OA: organicAcids }));
  return { per100g: { kcal: tidy(kcalOf(per100g, other)), ...per100g }, otherKcal: other };
}
