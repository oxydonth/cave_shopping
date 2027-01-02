// privacy: sample-data
// Invented households of ten kinds, each with something that is easy to get wrong: a small freezer, meals
// out, kept dishes, a week that has begun, shops that are closed, another plan that is still open.
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { addDays } from '../../domain/dates.ts';
import { rng } from '../../domain/random.ts';
import type {
  Avoid,
  Id,
  Ingredient,
  Label,
  Meal,
  OptimiseInput,
  Person,
  StockItem,
  WeekPlan,
} from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { defaultPlace } from '../../logic/place.ts';
import { person } from '../../logic/test/inputs.ts';
import { invented, TRIP } from './data.ts';

export const KINDS = [
  'freezer',
  'allergy',
  'out',
  'kept',
  'full',
  'begun',
  'open',
  'closed',
  'one',
  'levels',
] as const;
export type Kind = (typeof KINDS)[number];

const LABELS: Label[] = ['gluten', 'lactose', 'pork', 'egg', 'nuts', 'fish', 'alcohol', 'meat'];
const AVOIDABLE = [...ingredients.values()].filter(
  (food) => !['spices', 'baking'].includes(food.aisle) && !food.id.endsWith('oil'),
);
const WEEK_START = '2027-01-10';
const HOME: Partial<Record<Kind, number>> = { full: 0.85, begun: 0.6, closed: 0.6 };

/** Null if nobody finds a first week for it. The same seed always gives the same household. */
export function household(seed: number, kind: Kind): OptimiseInput | null {
  const random = rng(seed * 104729 + 17);
  const some = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  const between = (low: number, high: number): number => low + (high - low) * random();
  const avoids = (count: number): Avoid[] =>
    Array.from({ length: count }, () => {
      const food = some(AVOIDABLE);
      const what = food.family && random() < 0.5 ? { family: food.family } : { ingredientId: food.id };
      return { what, when: some(['always', 'raw', 'cooked'] as const) };
    });

  const names = kind === 'one' ? ['person-a'] : ['person-a', 'person-b'];
  const people = names.map((id): Person => {
    const dailyKcal = Math.round(between(1400, 3200));
    const bufferKcal = random() < 0.4 ? Math.round(dailyKcal * 0.1 * random()) : 0;
    const breakfast = between(0.18, 0.28);
    const lunch = between(0.25, 0.35);
    const snack = random() < 0.15 ? 0 : 0.05 + 0.1 * random();
    return person(id, dailyKcal, {
      bufferKcal,
      proteinMinG: Math.round(((dailyKcal - bufferKcal) * (0.11 + 0.06 * random())) / 4),
      slotShares: { breakfast, lunch, snack, dinner: 1 - breakfast - lunch - snack },
      excludedLabels: kind === 'allergy' ? [...new Set([some(LABELS), some(LABELS)])] : [],
      avoids: avoids(kind === 'allergy' ? 6 : Math.floor(random() * 4)),
      excludedRecipes: kind === 'allergy' ? [...recipes.keys()].filter(() => random() < 0.15) : [],
      ...(random() < 0.3 && { lactoseFree: { fine: random() < 0.5 ? ['butter', 'ripened'] : [] } }),
    });
  });
  const freezerGrams = kind === 'freezer' ? some([0, 150, 300, 500]) : some([0, 500, 1000, 1500, 3000]);
  const timeLimits: OptimiseInput['timeLimits'] = {};
  for (const day of [1, 2, 3, 4, 5] as const)
    if (random() < 0.3) timeLimits[day] = 30 + Math.floor(random() * 30);

  const meals: Meal[] = [];
  const notEatenHere = kind === 'out' ? 2 + Math.floor(random() * 6) : random() < 0.3 ? 1 : 0;
  for (let n = 0; n < notEatenHere; n++) {
    const who = some(people);
    const slot = some(['lunch', 'dinner', 'breakfast'] as const);
    const date = addDays(WEEK_START, Math.floor(random() * 7));
    const at = { personId: who.id, date, slot };
    if (meals.some((meal) => meal.personId === who.id && meal.date === date && meal.slot === slot)) continue;
    if (random() < 0.25) meals.push({ ...at, kind: 'skipped' });
    else {
      const kcal = (who.dailyKcal - who.bufferKcal) * who.slotShares[slot] * some([0.8, 1, 1.3]);
      meals.push({ ...at, kind: 'eatenOut', kcalAssumed: Math.round(kcal) });
    }
  }
  const guests: OptimiseInput['guests'] = [];
  if (kind === 'out' || random() < 0.2)
    for (let n = 0; n < (kind === 'out' ? 2 : 1); n++) {
      const date = addDays(WEEK_START, Math.floor(random() * 7));
      const slot = some(['dinner', 'dinner', 'lunch'] as const);
      if (guests.some((guest) => guest.date === date && guest.slot === slot)) continue;
      guests.push({ date, slot, batchId: '', servings: 1 + Math.floor(random() * 6) });
    }

  const { input } = invented(seed, {
    shops: 2 + (seed % 2),
    known: [random(), random(), random()],
    home: HOME[kind] ?? some([0, 0.2, 0.5]),
    speciality: some([0.4, 0.9]),
    offers: 60,
  });
  // Products that stand for another, such as milk without lactose, cost a little more.
  for (const { id, versionOf } of ingredients.values())
    if (versionOf !== undefined && !input.quotes.some((quote) => quote.ingredientId === id))
      for (const quote of input.quotes.filter((one) => one.ingredientId === versionOf))
        if (quote.basis !== 'offer')
          input.quotes.push({ ...quote, ingredientId: id, priceCents: Math.round(quote.priceCents * 1.3) });

  const cookDays = 3 + Math.floor(random() * 5);
  const given: OptimiseInput = {
    ...input,
    people,
    freezerGrams,
    timeLimits,
    guests,
    cookDays,
    keep: { batches: [], meals },
  };
  if (random() < 0.3)
    given.notSold = [...recipes.values()]
      .flatMap((recipe) => recipe.items.map((row) => row.ingredientId))
      .filter((_, n) => n % 97 === seed % 97)
      .map((ingredientId) => ({ chain: some(given.chains), ingredientId }));
  if (random() < 0.3)
    given.stockUpTrip = [...ingredients.values()]
      .filter((food) => food.stockUp && random() < 0.5)
      .map((food) => food.id);
  if (kind === 'levels')
    given.stock = given.stock.map((item) => ({
      ...item,
      level: some(['exact', 'plenty', 'some', 'low'] as const),
    }));

  const weekOf = (one: OptimiseInput): WeekPlan | null => {
    const built = buildWeek(one);
    return 'plan' in built ? built.plan : null;
  };
  /** The trip on a later day, for which the offers hold as well. */
  const shopOn = (day: string): Partial<OptimiseInput> => ({
    tripDay: day,
    coverage: given.coverage.map((row) => ({ ...row, validOn: day })),
    offers: given.offers.map((offer) => ({ ...offer, validTo: addDays(day, 1) })),
  });
  if (kind === 'kept') {
    const plan = weekOf(given);
    if (!plan) return null;
    const ids = new Set(plan.batches.filter(() => random() < 0.35).map((batch) => batch.id));
    const keep = {
      batches: plan.batches.filter((batch) => ids.has(batch.id)),
      meals: plan.meals.filter((meal) => meal.kind !== 'batch' || ids.has(meal.batchId!)),
    };
    return { ...given, keep, current: plan };
  }
  if (kind === 'begun') {
    const plan = weekOf(given);
    if (!plan) return null;
    const today = addDays(WEEK_START, 1 + Math.floor(random() * 4));
    const isClosed = random() < 0.5;
    const trip = addDays(today, isClosed ? 1 : 0);
    const batches = plan.batches.map((batch) =>
      batch.cookDate < today ? { ...batch, cooked: true } : batch,
    );
    const cooked = new Set(batches.filter((batch) => batch.cooked).map((batch) => batch.id));
    return {
      ...given,
      ...shopOn(trip),
      id: plan.id,
      today,
      shoppingDay: plan.shoppingDay,
      ...(isClosed && { nextOpenDay: trip }),
      current: { ...plan, batches },
      guests: plan.guests,
      stock: given.stock.filter((item) => item.useBy === null || item.useBy >= today),
      keep: {
        batches: batches.filter((batch) => batch.cooked),
        meals: plan.meals.filter(
          (meal) => meal.date < today || meal.kind !== 'batch' || cooked.has(meal.batchId ?? ''),
        ),
      },
    };
  }
  if (kind === 'closed') {
    const trip = addDays(WEEK_START, 1 + Math.floor(random() * 2));
    return { ...given, ...shopOn(trip), nextOpenDay: trip };
  }
  if (kind === 'open') {
    const day = addDays(TRIP, -7);
    const before = weekOf({
      ...given,
      id: 'before',
      weekStart: addDays(WEEK_START, -7),
      shoppingDay: day,
      tripDay: day,
      today: day,
      keep: { batches: [], meals: [] },
      guests: [],
    });
    if (!before) return null;
    const isDone = (cookDate: string) => cookDate < addDays(TRIP, -1);
    const batches = before.batches.map((batch) =>
      isDone(batch.cookDate) ? { ...batch, cooked: true } : batch,
    );
    return { ...given, open: [{ ...before, batches }] };
  }
  return given;
}

/**
 * The same household with much at home that is good for a few days only, and a small freezer: dishes share
 * packs, and not everything can be frozen.
 */
export function crowded(input: OptimiseInput, seed: number, freezerGrams: number): OptimiseInput {
  const random = rng(seed + 5);
  const isThere = new Set<Id>(input.stock.map((item) => item.ingredientId));
  const isShort = ({ id, stockUp, keepsDays, versionOf }: Ingredient): boolean =>
    !isThere.has(id) && !stockUp && keepsDays.closed <= 14 && !versionOf;
  const more = [...input.ingredients.values()]
    .filter((food) => isShort(food) && random() < 0.6)
    .map((food): StockItem => ({
      id: `more-${food.id}`,
      ingredientId: food.id,
      grams: (food.packs[0]?.grams || 400) * (0.3 + random() * 1.5),
      opened: random() < 0.3,
      useBy: addDays(input.today, Math.floor(random() * 7)),
      place: defaultPlace(food, false),
      level: 'exact',
    }));
  return { ...input, stock: [...input.stock, ...more], freezerGrams };
}
