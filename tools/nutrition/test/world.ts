// A small invented world for the build: a few ids of the list with made-up values.
import type { BuildInput } from '../build.mjs';
import { ARCHIVE_SHA256 } from '../lib/bls.mjs';

export interface Seed {
  id: string;
  name: { de: string; en: string };
  state: string;
  search: { de: string; en: string };
  edibleShare: number;
  gramsPerPiece?: number;
  pieceStep?: number;
  gramsPerMl?: number;
  cookedFactor?: number;
  packs: { grams: number; label: string }[];
  keepsDays: { closed: number; opened: number; frozen?: number };
  labels: string[];
  family?: string;
  rawAnimal?: true;
  versionOf?: string;
  lactose?: string;
  infusion?: boolean;
  noCookedRow?: string;
  other?: Record<string, unknown>;
  sources: Record<string, { key: string; quality: string } | undefined>;
}
interface Entry {
  de: string;
  en: string;
  values: Record<string, number | null>;
}
export interface World extends BuildInput {
  seeds: Seed[];
  matches: Record<
    string,
    {
      code: string;
      blsName: string;
      cookedCode?: string;
      checkedBy?: string;
      analogue?: boolean;
      note?: string;
      excuses?: Record<string, string>;
    }
  >;
  extract: { sha256: string; foods: Record<string, Entry> };
  ranges: Record<string, Record<string, [number, number] | string>>;
}

const given = { key: 'invented', quality: 'assumed' };

// protein, fat, carbs, fibre, water; further columns by name
type Row = [number, number, number, number, number, Record<string, number>?];
const values = ([protein, fat, carbs, fibre, water, more = {}]: Row) => {
  const base = { ALC: 0, OA: 0, POLYL: 0, OLSAC: 0, ASH: 1, ...more };
  const kcal = 4 * protein + 9 * fat + 4 * carbs + 2 * fibre + 7 * base.ALC + 3 * base.OA + 2 * base.OLSAC;
  return { ENERCC: kcal, PROT625: protein, FAT: fat, CHO: carbs, FIBT: fibre, WATER: water, ...base };
};

type Food = Omit<Partial<Seed>, 'name'> & { name: [string, string]; bls: [string, string, Row] };
const food = (id: string, over: Food): [Seed, Entry] => {
  const { name, bls, ...rest } = over;
  const seed: Seed = {
    id,
    state: 'ready',
    search: { de: bls[0], en: bls[1] },
    edibleShare: 1,
    packs: [{ grams: 500, label: 'Packung' }],
    keepsDays: { closed: 365, opened: 30 },
    labels: [],
    ...rest,
    name: { de: name[0], en: name[1] },
    sources: {},
  };
  seed.sources = { edibleShare: given, packs: given, keepsDays: given };
  for (const field of ['gramsPerPiece', 'gramsPerMl', 'cookedFactor'] as const)
    if (seed[field] !== undefined) seed.sources[field] = given;
  return [seed, { de: bls[0], en: bls[1], values: values(bls[2]) }];
};

const FOODS: [Seed, Entry][] = [
  food('carrot', {
    name: ['Möhre', 'Carrot'],
    state: 'raw',
    edibleShare: 0.8,
    gramsPerPiece: 90,
    packs: [{ grams: 90, label: 'lose' }],
    keepsDays: { closed: 21, opened: 7 },
    bls: ['Möhre roh', 'Carrot raw', [1, 0.2, 6, 3, 89]],
  }),
  food('kohlrabi', {
    name: ['Kohlrabi', 'Kohlrabi'],
    state: 'raw',
    edibleShare: 0.7,
    keepsDays: { closed: 14, opened: 3 },
    bls: ['Kohlrabi roh', 'Kohlrabi raw', [2, 0.1, 4, 1.4, 91, { OLSAC: 1 }]],
  }),
  food('wholemeal-bread', {
    name: ['Vollkornbrot (ohne Milch)', 'Wholemeal bread (without milk)'],
    labels: ['gluten'],
    keepsDays: { closed: 7, opened: 4, frozen: 60 },
    bls: ['Roggenvollkornbrot', 'Wholemeal rye bread', [8, 4, 48, 3, 35]],
  }),
  food('beef-mince', {
    name: ['Rinderhackfleisch', 'Beef mince'],
    state: 'raw',
    labels: ['meat'],
    family: 'beef',
    rawAnimal: true,
    keepsDays: { closed: 1, opened: 1, frozen: 60 },
    bls: ['Rind Hackfleisch roh', 'Beef mince raw', [20, 14, 0, 0, 65]],
  }),
  food('chicken-breast', {
    name: ['Hähnchenbrustfilet, natur', 'Chicken breast fillet, plain'],
    state: 'raw',
    labels: ['meat'],
    family: 'chicken',
    rawAnimal: true,
    keepsDays: { closed: 2, opened: 2, frozen: 180 },
    bls: ['Hähnchen Brustfilet roh', 'Chicken breast raw', [23, 1, 0, 0, 74]],
  }),
  food('trout', {
    name: ['Forelle, ganz, ausgenommen', 'Trout, whole, gutted'],
    state: 'raw',
    labels: ['fish'],
    rawAnimal: true,
    edibleShare: 0.55,
    gramsPerPiece: 300,
    pieceStep: 1,
    packs: [{ grams: 300, label: 'lose' }],
    keepsDays: { closed: 1, opened: 1, frozen: 60 },
    bls: ['Forelle roh', 'Trout raw', [20, 3, 0, 0, 76]],
  }),
  food('egg', {
    name: ['Ei', 'Egg'],
    state: 'raw',
    labels: ['egg'],
    edibleShare: 0.9,
    gramsPerPiece: 61,
    pieceStep: 1,
    packs: [{ grams: 610, label: '10 Stück' }],
    keepsDays: { closed: 28, opened: 14 },
    bls: ['Hühnerei roh', 'Egg raw', [12, 10, 1, 0, 75]],
  }),
  food('milk-1-5', {
    name: ['Milch 1,5 % Fett', 'Milk 1.5 % fat'],
    labels: ['lactose'],
    family: 'milk',
    gramsPerMl: 1.03,
    keepsDays: { closed: 7, opened: 3 },
    bls: ['Milch fettarm', 'Semi-skimmed milk', [3.4, 1.5, 4.9, 0, 89]],
  }),
  food('milk-3-5', {
    name: ['Milch 3,5 % Fett', 'Milk 3.5 % fat'],
    labels: ['lactose'],
    family: 'milk',
    gramsPerMl: 1.03,
    keepsDays: { closed: 7, opened: 3 },
    bls: ['Vollmilch', 'Whole milk', [3.4, 3.5, 4.8, 0, 87]],
  }),
  food('basmati-rice', {
    name: ['Basmatireis', 'Basmati rice'],
    state: 'dry',
    family: 'rice',
    cookedFactor: 2.98,
    bls: ['Reis poliert roh', 'Rice polished raw', [7, 1, 78, 1, 12]],
  }),
  food('tuna-can', {
    name: ['Thunfisch in eigenem Saft', 'Tuna in its own juice'],
    state: 'drained',
    labels: ['fish'],
    keepsDays: { closed: 730, opened: 2 },
    bls: ['Thunfisch Konserve abgetropft', 'Tuna canned drained', [25, 1, 0, 0, 72]],
  }),
  food('wine-vinegar', {
    name: ['Weinessig', 'Wine vinegar'],
    gramsPerMl: 1.01,
    bls: ['Weinessig', 'Wine vinegar', [0, 0, 0.5, 0, 93, { OA: 6 }]],
  }),
  food('white-wine', {
    name: ['Weißwein', 'White wine'],
    labels: ['alcohol'],
    gramsPerMl: 0.99,
    keepsDays: { closed: 730, opened: 60 },
    bls: ['Weißwein trocken', 'White wine dry', [0.1, 0, 2, 0, 88, { ALC: 9, OA: 0.7 }]],
  }),
];

export const COOKED_RICE: Entry = {
  de: 'Reis poliert gekocht',
  en: 'Rice polished boiled',
  values: values([2.4, 0.3, 26, 0.4, 70]),
};

export function world(): World {
  const seeds = FOODS.map(([seed]) => seed);
  const matches: World['matches'] = {};
  const foods: World['extract']['foods'] = { C2: COOKED_RICE };
  const ranges: World['ranges'] = {};
  const aliases: World['aliases'] = {};
  FOODS.forEach(([seed, entry], i) => {
    matches[seed.id] = { code: `T${i}`, blsName: entry.de, checkedBy: 'opus' };
    foods[`T${i}`] = entry;
    const kcal = entry.values['ENERCC']!;
    ranges[seed.id] = {
      kcal: [Math.max(0, kcal - 12), kcal + 12],
      edibleShare: [seed.edibleShare - 0.05, Math.min(1, seed.edibleShare + 0.05)],
      ...(seed.gramsPerPiece ? { gramsPerPiece: [seed.gramsPerPiece * 0.8, seed.gramsPerPiece * 1.2] } : {}),
    };
    aliases[seed.id] = [`word for ${seed.id}`];
  });
  for (const id of ['milk-1-5', 'milk-3-5']) aliases[id] = ['Milch', 'milk'];
  matches['basmati-rice']!.cookedCode = 'C2';
  matches['wine-vinegar']!.excuses = { 'other-energy': 'the acid is the energy' };
  return structuredClone({
    seeds,
    matches,
    extract: { sha256: ARCHIVE_SHA256, foods },
    ranges,
    lock: ranges,
    aliases,
    accepted: { shared: { milch: ['milk-1-5', 'milk-3-5'], milk: ['milk-1-5', 'milk-3-5'] } },
    ids: seeds.map((s) => s.id),
    families: [{ id: 'milk', de: 'Milch', en: 'Milk' }],
    vinegar: { itself: [{ ingredientId: 'wine-vinegar' }], contains: [] },
  });
}
