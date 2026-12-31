// privacy: sample-data
// Random invented households with every input buildWeek takes: guests, stock, time limits, meals out.
import { addDays } from '../../domain/dates.ts';
import { rng } from '../../domain/random.ts';
import type {
  Avoid,
  Id,
  Ingredient,
  Label,
  Meal,
  Person,
  Slot,
  StockItem,
  WeekInput,
} from '../../domain/types.ts';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { SLOTS, plannedKcal } from '../limits.ts';
import { defaultPlace, isFrozenGoods } from '../place.ts';
import { WEEK_START, person, weekInput } from './inputs.ts';

export interface Setting {
  /** Fixed targets; otherwise random between 1500 and 3000. */
  kcal?: readonly [number, number];
  shares?: Person['slotShares'];
  /** Random foods that each person avoids. */
  avoided?: number;
  avoids?: readonly [Avoid[], Avoid[]];
  labels?: readonly [Label[], Label[]];
  usual?: readonly [Person['usual'], Person['usual']];
  weekdayMinutes?: number;
  cookDays?: number;
  freezerGrams?: number;
  /** Days between the trip and the week. */
  early?: number;
}

const usedFoods = new Set([...recipes.values()].flatMap((one) => one.items.map((row) => row.ingredientId)));
/** Salt, spices and oil are in too many dishes for anybody to go without. */
const SEASONING: ReadonlySet<string> = new Set(['spices', 'baking']);
const FOODS = [...ingredients.values()].filter(
  (food) => usedFoods.has(food.id) && !SEASONING.has(food.aisle) && !food.id.endsWith('oil'),
);

const some = <T>(random: () => number, all: readonly T[]): T => all[Math.floor(random() * all.length)]!;

function randomAvoids(random: () => number, count: number): Avoid[] {
  return Array.from({ length: count }, () => {
    const food = some(random, FOODS);
    const when = random();
    return {
      what: food.family && random() < 0.5 ? { family: food.family } : { ingredientId: food.id },
      when: when < 0.5 ? 'always' : when < 0.8 ? 'raw' : 'cooked',
    };
  });
}

function randomPerson(random: () => number, at: 0 | 1, setting: Setting): Person {
  const { kcal, shares, avoids, labels, usual, avoided = 0 } = setting;
  const dailyKcal = kcal?.[at] ?? Math.round(1500 + 1500 * random());
  const bufferKcal = kcal || random() < 0.5 ? 0 : Math.round(dailyKcal * (0.03 + 0.12 * random()));
  const breakfast = 0.2 + 0.1 * random();
  const lunch = 0.25 + 0.1 * random();
  const snack = random() < 0.15 ? 0 : 0.05 + 0.1 * random();
  return person(`person-${'ab'[at]}`, dailyKcal, {
    bufferKcal,
    proteinMinG: Math.round(((dailyKcal - bufferKcal) * (kcal ? 0.15 : 0.1 + 0.07 * random())) / 4),
    slotShares: shares ?? { breakfast, lunch, snack, dinner: 1 - breakfast - lunch - snack },
    excludedLabels: labels?.[at] ?? [],
    avoids: avoids?.[at] ?? randomAvoids(random, avoided),
    usual: usual?.[at] ?? {},
  });
}

function randomStock(random: () => number, today: string): StockItem[] {
  const packOf = (food: Ingredient) => food.packs[0]?.grams || 500;
  return [...ingredients.values()].flatMap((food): StockItem[] => {
    if (!usedFoods.has(food.id) || random() > (food.stockUp ? 0.7 : 0.3)) return [];
    const { closed, opened, frozen } = food.keepsDays;
    const isFrozen = isFrozenGoods(food) || (random() < 0.15 && frozen !== undefined);
    const isOpened = !isFrozen && random() < 0.4;
    const life = isFrozen ? (frozen ?? closed) : isOpened ? opened : closed;
    return [
      {
        id: `home-${food.id}`,
        ingredientId: food.id,
        grams: Math.round(packOf(food) * (0.2 + random())),
        opened: isOpened,
        useBy: addDays(today, Math.floor(random() * (life + 1))),
        place: isFrozen ? 'freezer' : defaultPlace(food, isOpened),
        level: 'exact',
      },
    ];
  });
}

export function randomInput(seed: number, setting: Setting = {}): WeekInput {
  const random = rng(seed * 7919);
  const people = [randomPerson(random, 0, setting), randomPerson(random, 1, setting)];
  const { weekdayMinutes, early = 1 } = setting;
  const shoppingDay = addDays(WEEK_START, -early);
  const meals = new Map<string, Meal>();
  for (let left = Math.floor(random() * 4); left > 0; left--) {
    const one = some(random, people);
    const slot: Slot = random() < 0.5 ? 'lunch' : 'dinner';
    const at = { personId: one.id, date: addDays(WEEK_START, Math.floor(random() * 7)), slot };
    const kcalAssumed = Math.round(plannedKcal(one) * one.slotShares[slot] * some(random, [0.75, 1, 1.4]));
    meals.set(
      `${at.personId}|${at.date}|${slot}`,
      random() < 0.2 ? { ...at, kind: 'skipped' } : { ...at, kind: 'eatenOut', kcalAssumed },
    );
  }
  const timeLimits: WeekInput['timeLimits'] = {};
  for (const day of [1, 2, 3, 4, 5, 6, 7] as const)
    if (weekdayMinutes !== undefined) {
      if (day <= 5) timeLimits[day] = weekdayMinutes;
    } else if (random() < 0.3) timeLimits[day] = 25 + Math.floor(random() * 35);
  const guests =
    random() < 0.4
      ? [
          {
            date: addDays(WEEK_START, Math.floor(random() * 7)),
            slot: random() < 0.75 ? ('dinner' as const) : some(random, SLOTS),
            batchId: '',
            servings: 1 + Math.floor(random() * 4),
          },
        ]
      : [];
  const ids: Id[] = [...recipes.keys()];
  return weekInput(seed, people, {
    recipes,
    ingredients,
    shoppingDay,
    today: shoppingDay,
    timeLimits,
    guests,
    stock: randomStock(random, shoppingDay),
    keep: { batches: [], meals: [...meals.values()] },
    recentRecipes: ids.filter(() => random() < 0.2),
    prefer: Object.fromEntries(ids.map((id) => [id, random()])),
    cookDays: setting.cookDays ?? 3 + Math.floor(random() * 5),
    freezerGrams: setting.freezerGrams ?? 1500,
  });
}

const FOUR = { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 };
const base: Setting = { kcal: [1450, 2650], shares: FOUR, cookDays: 5 };
const always = (...ids: Id[]): Avoid[] =>
  ids.map((ingredientId) => ({ what: { ingredientId }, when: 'always' }));
const NOT_RAW =
  'tomato cucumber radish bell-pepper lettuce onion white-cabbage carrot kohlrabi parsley chives dill mint lemon'
    .split(' ')
    .map((ingredientId): Avoid => ({ what: { ingredientId }, when: 'raw' }));
const noOnion: Avoid = { what: { family: 'onion' }, when: 'always' };
const PAIRS: readonly (readonly [number, number])[] = [
  [1450, 1450],
  [1450, 2150],
  [1450, 2950],
  [1750, 2350],
  [1950, 2650],
  [2250, 2850],
  [2450, 2950],
  [3000, 3000],
];
/** Invented breakfasts of every day. */
const porridge = (servings: number): Person['usual'] => ({
  breakfast: { recipeId: 'haferbrei-apfel-walnuss', servings },
});
const bread: Person['usual'] = { breakfast: { recipeId: 'brot-kaese-paprika', servings: 0.9 } };
/** The rows of WP-4, section 1. */
export const SETTINGS: Readonly<Record<string, readonly Setting[]>> = {
  'nothing avoided': [{}],
  '3 avoided each': [{ avoided: 3 }],
  '8 avoided each': [{ avoided: 8 }],
  'eight pairs': PAIRS.map((kcal) => ({ ...base, kcal })),
  'one eats 14 foods not raw': [{ ...base, avoids: [NOT_RAW, []] }],
  'one without lactose': [{ ...base, labels: [['lactose'], []] }],
  'both without lactose': [{ ...base, labels: [['lactose'], ['lactose']] }],
  'one without alcohol': [{ ...base, labels: [['alcohol'], []] }],
  'one without gluten': [{ ...base, labels: [['gluten'], []] }],
  'one never onion': [{ ...base, avoids: [[noOnion], []] }],
  'one never onion or garlic': [{ ...base, avoids: [[noOnion, ...always('garlic')], []] }],
  'one without lactose and egg': [{ ...base, labels: [['lactose', 'egg'], []] }],
  'lactose, 3 foods and 30 minutes': [
    {
      ...base,
      labels: [['lactose'], []],
      avoids: [[], always('mushrooms', 'aubergine', 'celeriac')],
      weekdayMinutes: 30,
    },
  ],
  'usual breakfast, one': [{ ...base, usual: [porridge(0.9), {}] }],
  'the same usual breakfast': [{ ...base, usual: [porridge(0.9), porridge(1.4)] }],
  'two usual breakfasts': [{ ...base, usual: [bread, porridge(1.4)] }],
};
