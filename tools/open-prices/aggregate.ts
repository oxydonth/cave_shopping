// The part of the renewal that needs neither network nor files.
import type { OpenPrice } from '../../src/domain/types.ts';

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

/** Per food the middle price over all shops, and what each of our shops asked last. */
export function aggregate(seen: Seen[]): OpenPrice[] {
  const ids = [...new Set(seen.map((s) => s.id))].sort();
  return ids.map((id) => {
    const of = seen
      .filter((s) => s.id === id)
      // the newest first, of one day the cheapest
      .sort((a, b) => b.date.localeCompare(a.date) || a.centsPerKg - b.centsPerKg);
    const shops: OpenPrice['shops'] = {};
    for (const s of of) {
      const chain = CHAINS[s.chain];
      if (chain)
        shops[chain] ??= {
          priceCents: s.priceCents,
          packGrams: s.packGrams,
          loose: s.loose,
          seenOn: s.date,
        };
    }
    return {
      ingredientId: id,
      centsPerKg: Math.round(median(of.map((s) => s.centsPerKg))),
      count: of.length,
      newest: of[0]!.date,
      shops,
    };
  });
}
