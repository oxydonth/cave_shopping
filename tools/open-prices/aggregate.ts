// The part of the renewal that needs neither network nor files.
import { ingredients } from '../../src/data/ingredients/index.ts';
import type { OpenPrice } from '../../src/domain/types.ts';
import { matchOffer } from '../../src/prices/match.ts';
import { starterPrices } from '../../src/prices/starter/index.ts';
import { packGrams } from '../../src/prices/units.ts';

export interface Row {
  type: 'CATEGORY' | 'PRODUCT';
  product_name: string | null;
  product_product_name: string | null;
  product_quantity: string | null;
  product_categories_tags: string[] | null;
  category_tag: string | null;
  labels_tags: string[] | null;
  price: string | number;
  price_per: string | null;
  date: string;
  duplicate_of: number | null;
  location_osm_brand: string | null;
}

export interface Seen {
  id: string;
  chain: string;
  date: string;
  centsPerKg: number;
  priceCents: number;
  packGrams: number;
  loose: boolean;
}

/** Fresh food that is sold without a barcode: the category says which food it is. */
export const CATEGORY_FOODS: Readonly<Record<string, string>> = {
  'en:apples': 'apple',
  'en:aubergines': 'aubergine',
  'en:avocados': 'avocado',
  'en:bananas': 'banana',
  'en:beetroot': 'beetroot',
  'en:carrots': 'carrot',
  'en:cauliflowers': 'cauliflower',
  'en:chili-peppers': 'chilli',
  'en:cucumbers': 'cucumber',
  'en:garlic': 'garlic',
  'en:kohlrabi': 'kohlrabi',
  'en:onions': 'onion',
  'en:oranges': 'orange',
  'en:pomegranates': 'pomegranate',
  'en:pork-tenderloin': 'pork-tenderloin',
  'en:red-bell-peppers': 'bell-pepper',
  'en:sweet-peppers': 'bell-pepper',
  'en:tomatoes': 'tomato',
  'en:wholemeal-breads': 'wholemeal-bread',
  'en:zucchini': 'courgette',
};

// A product's name alone can mislead ("Banane" on a juice, "Hähnchenbrust" on cold cuts), so
// one of its categories has to say the same as the food.
const PRODUCT_TAGS: Readonly<Record<string, RegExp>> = {
  almonds: /almonds/,
  apple: /apples|tafeläpfel/,
  avocado: /avocados/,
  bacon: /bacon|speck/,
  'bell-pepper': /peppers/,
  broccoli: /broccoli/,
  'brown-lentils-dry': /linsen|lentils/,
  'brussels-sprouts': /brussels/,
  butter: /butters$/,
  carrot: /carrots/,
  'chilli-flakes': /chil/,
  'chopped-tomatoes': /tomatoes/,
  cream: /creams/,
  'cream-cheese': /cream-cheeses/,
  'dry-yeast': /hefe|yeast/,
  egg: /eggs/,
  emmental: /emmental/,
  gherkins: /gherkins/,
  gouda: /gouda/,
  honey: /honeys/,
  mayonnaise: /mayonnaises/,
  'milk-1-5': /milks/,
  'milk-3-5': /milks|milch/,
  mozzarella: /mozzarella|käse/,
  mushrooms: /mushroom|champignon/,
  'oat-drink': /oat|milk-substitutes/,
  'olive-oil': /olive-oils|pflanzliche lebensmittel/,
  olives: /olives|oliven/,
  'peanut-butter': /nut-butters|peanut-butters/,
  'potato-waxy': /potatoes/,
  'rapeseed-oil': /rapeseed/,
  'red-onion': /onions/,
  'rolled-oats': /oats/,
  salt: /salz|salts/,
  sauerkraut: /sauerkraut/,
  'short-pasta': /pasta|fusilli|penne/,
  skyr: /skyr|milchprodukt|cream-cheeses/,
  'smoked-salmon': /salmon/,
  'salmon-fillet': /salmon|lachs/,
  'sour-cream': /sour-cream|saure-sahne|smetana/,
  spaghetti: /spaghetti|pasta/,
  'sunflower-oil': /sunflower|öle/,
  'sweetcorn-can': /corn/,
  tomato: /(?<!cherry-)tomatoes$/,
  'tomato-paste': /tomato-pastes/,
  'tuna-can': /tunas/,
  'vanilla-sugar': /vanille/,
  walnuts: /walnut/,
  'wiener-sausage': /sausages/,
  'yoghurt-1-5': /yogurts/,
  'yoghurt-3-5': /yogurts|milchprodukte|^de:5$/,
};
const NEVER = /cooked-|nectar|juice|pickled-beet|cherry-tomatoes|chips|plant-based-(milk|cream)/i;

export function productFits(id: string, tags: string[]): boolean {
  const wanted = PRODUCT_TAGS[id];
  const lower = tags.map((tag) => tag.toLowerCase());
  if (!wanted || (id !== 'oat-drink' && lower.some((tag) => NEVER.test(tag)))) return false;
  return lower.some((tag) => wanted.test(tag));
}

/** What a row leaves open that would change the price per kilogram. */
function unclear(id: string, title: string, tags: string[]): boolean {
  // egg pasta is another food, cured ham in cubes is no bacon
  if (id === 'spaghetti' || id === 'short-pasta') return tags.some((tag) => /uovo|egg|eier/i.test(tag));
  if (id === 'bacon') return /schinken/i.test(title);
  // of a tin the pack is what is drained: without that category it may be none
  if (id.endsWith('-can')) return !tags.some((tag) => /canned/i.test(tag));
  return false;
}

const typical = new Map(starterPrices.map((s) => [s.ingredientId, s.centsPerKg]));
const context = {
  decisions: new Map(),
  brands: new Set<string>(),
  typicalCentsPerKg: (id: string) => typical.get(id) ?? null,
  ingredients,
  shared: new Map(),
};

// an organic shop, whatever the row says of the goods
const ORGANIC_SHOP = /(?<!\p{L})bio|denns|alnatura/iu;

/** What one row says of one of our foods, or nothing. */
export function seenIn(row: Row): Seen | null {
  const price = Math.round(Number(row.price) * 100);
  if (!(price > 0) || row.duplicate_of || row.labels_tags?.includes('en:organic')) return null;
  if (ORGANIC_SHOP.test(row.location_osm_brand ?? '')) return null;
  const made = (id: string, grams: number, loose: boolean): Seen | null => {
    const centsPerKg = (price * 1000) / grams;
    const usual = typical.get(id);
    // a slip of the hand or another thing
    if (usual && (centsPerKg < usual * 0.3 || centsPerKg > usual * 4)) return null;
    return {
      id,
      chain: row.location_osm_brand ?? '',
      date: row.date,
      centsPerKg,
      priceCents: loose ? Math.round(centsPerKg) : price,
      packGrams: loose ? 1000 : grams,
      loose,
    };
  };

  if (row.type === 'CATEGORY') {
    const id = CATEGORY_FOODS[row.category_tag ?? ''];
    if (!id) return null;
    if (row.price_per === 'KILOGRAM') return made(id, 1000, true);
    const piece = ingredients.get(id)?.gramsPerPiece;
    return row.price_per === 'UNIT' && piece ? made(id, piece, false) : null;
  }

  const title = row.product_name || row.product_product_name;
  const size = /^\s*(\d+(?:[.,]\d+)?)\s*(g|kg|ml|l|stück)\s*$/i.exec(row.product_quantity ?? '');
  if (!title || !size || /(?<!\p{L})bio/iu.test(title)) return null;
  const match = matchOffer({ title, packText: row.product_quantity!, source: 'auto' }, context);
  const [id, ...more] = match.status === 'certain' && !match.organic ? match.ingredientIds : [];
  const tags = row.product_categories_tags ?? [];
  if (!id || more.length || !productFits(id, tags) || unclear(id, title, tags)) return null;
  const amount = Number(size[1]!.replace(',', '.'));
  const unit = size[2]!.toLowerCase();
  const pack = {
    amount: unit === 'kg' || unit === 'l' ? amount * 1000 : amount,
    unit: unit === 'stück' ? ('piece' as const) : unit.endsWith('l') ? ('ml' as const) : ('g' as const),
    loose: false,
  };
  const grams = packGrams(ingredients.get(id)!, pack, title);
  return grams ? made(id, grams, false) : null;
}

const CHAINS: Readonly<Record<string, string>> = {
  'ALDI Nord': 'aldi-nord',
  Lidl: 'lidl',
  Kaufland: 'kaufland',
  Penny: 'penny',
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2;
};

// With one or two reports the middle price was off by a factor of 1.5 against shelf prices we
// know, our own guess by 1.16; from three on both by 1.17.
const FEWEST_REPORTS = 3;
// A row this far from the middle is a slip, another pack or an organic shop.
const ROW_SPREAD = 1.8;
// A single report of one shop is believed only as near to the middle as those thin ones were
// far off on average; farther, it is no better than not knowing the shop.
const SHOP_SPREAD = 1.5;

const within = (value: number, middle: number, spread: number) =>
  value <= middle * spread && value >= middle / spread;

/** Per food the middle price over all shops, and what each of our shops asked last. */
export function aggregate(seen: Seen[]): OpenPrice[] {
  const ids = [...new Set(seen.map((s) => s.id))].sort();
  return ids.flatMap((id) => {
    const all = seen.filter((s) => s.id === id);
    const first = median(all.map((s) => s.centsPerKg));
    const of = all
      .filter((s) => within(s.centsPerKg, first, ROW_SPREAD))
      // the newest first, of one day the cheapest
      .sort((a, b) => b.date.localeCompare(a.date) || a.centsPerKg - b.centsPerKg);
    if (of.length < FEWEST_REPORTS) return [];
    const middle = median(of.map((s) => s.centsPerKg));
    const shops: OpenPrice['shops'] = {};
    const asked = new Set<string>();
    for (const s of of) {
      const chain = CHAINS[s.chain];
      // only the newest of a shop speaks for it
      if (!chain || asked.has(chain)) continue;
      asked.add(chain);
      if (within(s.centsPerKg, middle, SHOP_SPREAD))
        shops[chain] = {
          priceCents: s.priceCents,
          packGrams: s.packGrams,
          loose: s.loose,
          seenOn: s.date,
        };
    }
    return [
      { ingredientId: id, centsPerKg: Math.round(middle), count: of.length, newest: of[0]!.date, shops },
    ];
  });
}
