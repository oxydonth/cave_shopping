// privacy: sample-data
// Invented shops, prices, offers, stock and people on the real dishes and foods, for tests and
// measurements. Seeds 1 to 99 were used while writing the search; tests take others.
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { addDays } from '../../domain/dates.ts';
import { rng } from '../../domain/random.ts';
import type {
  Id,
  Ingredient,
  Offer,
  OfferCoverage,
  OptimiseInput,
  Person,
  PriceQuote,
  StockItem,
} from '../../domain/types.ts';
import { person, weekInput } from '../../logic/test/inputs.ts';
import { isLoose } from '../../logic/packs.ts';
import { defaultPlace, isFrozenGoods } from '../../logic/place.ts';
import { starterPrices } from '../../prices/starter/index.ts';
import { PRICE_MARGIN, SPOIL_WEIGHT, THRESHOLD_CENTS } from '../limits.ts';

export const TRIP = '2027-01-09';
export const SHOPS = ['shop-a', 'shop-b', 'shop-c', 'shop-d', 'shop-e'] as const;

export interface Setting {
  shops?: number;
  /** For each shop the part of its prices that is known; the others are estimates. */
  known?: readonly number[];
  /** For each shop its price level; otherwise between 0.9 and 1.1. */
  level?: readonly number[];
  /** Offers in each shop. */
  offers?: number;
  /** Part of the foods that is at home; speciality items have their own. */
  home?: number;
  speciality?: number;
  more?: Partial<OptimiseInput>;
}
export interface Invented {
  input: OptimiseInput;
  /** What everything really costs, where the input may only hold an estimate. */
  truth: PriceQuote[];
}

const USED = [...new Set([...recipes.values()].flatMap((one) => one.items.map((row) => row.ingredientId)))]
  .sort()
  .map((id) => ingredients.get(id)!);
const STARTER = new Map(starterPrices.map((price) => [price.ingredientId, price.centsPerKg]));
const PAIRS: readonly (readonly [number, number])[] = [
  [1450, 2150],
  [1650, 2450],
  [1750, 2350],
  [2250, 2850],
];

const quoteOf = (
  food: Ingredient,
  chain: string,
  grams: number,
  centsPerKg: number,
  more: Partial<PriceQuote>,
): PriceQuote => {
  const loose = isLoose(food);
  const packGrams = loose ? 1000 : grams;
  const packCount = more.packCount ?? 1;
  return {
    ingredientId: food.id,
    chain,
    packGrams,
    loose,
    priceCents: Math.max(1, Math.round((centsPerKg * packGrams * packCount) / 1000)),
    basis: 'known',
    asOf: TRIP,
    organic: false,
    ...more,
    packCount,
  };
};

export function invented(seed: number, setting: Setting = {}): Invented {
  const { shops = 3, offers: offerCount = 45, home = 0.25, speciality = 0.7, more = {} } = setting;
  const random = rng(Math.imul(seed, 7919));
  const between = (low: number, high: number) => low + (high - low) * random();
  const chains = SHOPS.slice(0, shops);

  const quotes: PriceQuote[] = [];
  const truth: PriceQuote[] = [];
  const offers: Offer[] = [];
  const real = new Map(USED.map((food) => [food.id, STARTER.get(food.id)! * between(0.8, 1.25)]));
  chains.forEach((chain, at) => {
    const level = setting.level?.[at] ?? between(0.9, 1.1);
    const known = setting.known?.[at] ?? 0.8;
    const price = new Map(USED.map((food) => [food.id, real.get(food.id)! * level * between(0.88, 1.12)]));
    for (const food of USED) {
      const isKnown = random() < known;
      const sizes = isLoose(food) ? [1000] : food.packs.map((pack) => pack.grams);
      const largest = Math.max(...sizes);
      for (const grams of sizes) {
        // Smaller packs cost a little more for each gram.
        const factor = 1 + 0.12 * (1 - grams / largest);
        const exact = quoteOf(food, chain, grams, price.get(food.id)! * factor, {});
        truth.push(exact);
        quotes.push(
          isKnown ? exact : quoteOf(food, chain, grams, STARTER.get(food.id)!, { basis: 'estimate' }),
        );
      }
    }
    const buyable = USED.filter((food) => !food.stockUp && food.aisle !== 'spices');
    for (let n = 0; n < offerCount; n++) {
      const food = buyable[Math.floor(random() * buyable.length)]!;
      const size = isLoose(food) ? 1000 : food.packs[Math.floor(random() * food.packs.length)]!.grams;
      const isMulti = !isLoose(food) && random() < 0.12;
      const id = `offer-${chain}-${n}`;
      const quote = quoteOf(food, chain, size, price.get(food.id)! * between(0.5, 0.85), {
        basis: 'offer',
        offerId: id,
        packCount: isMulti ? 2 : 1,
      });
      quotes.push(quote);
      truth.push(quote);
      offers.push({
        id,
        chain,
        title: food.name.de,
        priceCents: quote.priceCents,
        usualCents: null,
        pack: { amount: size, unit: 'g', loose: isLoose(food) },
        packCount: quote.packCount,
        packText: '',
        hints: [],
        validFrom: addDays(TRIP, -2),
        validTo: addDays(TRIP, 2),
        validToAssumed: random() < 0.1,
        condition: isMulti ? 'multiBuy' : 'none',
        source: 'auto',
        fetchedAt: `${TRIP}T06:00:00Z`,
      });
    }
  });

  const stock: StockItem[] = [];
  for (const food of USED) {
    if (random() > (food.stockUp ? speciality : home)) continue;
    const { closed, opened, frozen } = food.keepsDays;
    const inFreezer = isFrozenGoods(food) || (frozen !== undefined && random() < 0.15);
    const isOpened = !inFreezer && random() < 0.4;
    const life = inFreezer ? (frozen ?? closed) : isOpened ? opened : closed;
    const pack = isLoose(food) ? (food.gramsPerPiece ?? 250) * 3 : food.packs[0]!.grams;
    stock.push({
      id: `home-${food.id}`,
      ingredientId: food.id,
      grams: Math.round(pack * between(0.2, 1.2) * 100) / 100,
      opened: isOpened,
      useBy: addDays(TRIP, Math.floor(random() * (life + 1))),
      place: inFreezer ? 'freezer' : defaultPlace(food, isOpened),
      level: 'exact',
    });
  }

  const pair = PAIRS[Math.floor(random() * PAIRS.length)]!;
  const people: Person[] = pair.map((kcal, at) => person(`person-${'ab'[at]}`, kcal));
  const ids: Id[] = [...recipes.keys()];
  const input: OptimiseInput = {
    ...weekInput(seed, people, {
      recipes,
      ingredients,
      shoppingDay: TRIP,
      today: TRIP,
      stock,
      recentRecipes: ids.filter(() => random() < 0.15),
      ratings: Object.fromEntries(
        ids.filter(() => random() < 0.3).map((id) => [id, Math.round(between(-1, 1) * 10) / 10]),
      ),
    }),
    tripDay: TRIP,
    chains: [...chains],
    usualChain: chains[0] ?? null,
    quotes,
    offers,
    coverage: chains.map((chain): OfferCoverage => ({
      chain,
      validOn: TRIP,
      status: 'complete',
      checkedAt: `${TRIP}T06:00:00Z`,
    })),
    notSold: [],
    thresholdCents: THRESHOLD_CENTS,
    priceMargin: PRICE_MARGIN,
    spoilWeight: SPOIL_WEIGHT,
    ...more,
  };
  return { input, truth };
}
