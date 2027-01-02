import type { Aisle } from '../data/ingredients/index.ts';

/**
 * What a maker's name may stand beside: ids, aisles, or everything. A brand is
 * passed over only there; beside any other food the offer is asked about, as
 * the maker may sell another thing under that food's name (a vegan one, a meal
 * kit, margarine). Each entry names what the saved offer page shows of the
 * maker that is a food of ours as it is. "all" and aisles are for shops' own
 * brands of plain food, never for their special lines.
 */
export const KNOWN_BRANDS: Readonly<Record<string, 'all' | readonly (Aisle | string)[]>> = {
  Almette: ['cream-cheese'],
  Barilla: ['spaghetti', 'short-pasta'],
  Berida: ['prawns-frozen', 'tuna-can'],
  Bonduelle: ['sweetcorn-can'],
  'Food for Future': ['oat-drink'],
  Gervais: ['cottage-cheese'],
  Heinz: ['mayonnaise'],
  Herta: ['ham-cooked'],
  Iglo: ['spinach-frozen'],
  Kiri: ['cream-cheese'],
  Kölln: ['rolled-oats'],
  Kühne: ['gherkins'],
  Meica: ['wiener-sausage'],
  Milprima: ['dairy'],
  Miree: ['cream-cheese'],
  Mühlenhof: ['meat'],
  Naturgut: 'all',
  'Tillman’s': ['pork-tenderloin'],
  Wiltmann: ['salami'],
  Zentis: ['jam'],
};
