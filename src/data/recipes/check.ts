// The rules for a recipe. Pure, without data or expected values, so the app can
// bundle it; WP12 runs it on own recipes with its own words and classes.
// `RecipeFinding.params` holds numbers and field names, never a sentence.
import { IDS_BY_AISLE } from '../ingredients/ids.ts';
import type { Id, Ingredient, Label, Recipe, Slot } from '../../domain/types.ts';

export type RecipeRuleName =
  | 'ids'
  | 'items'
  | 'title'
  | 'slots'
  | 'stepRefs'
  | 'typedAmount'
  | 'unusedItem'
  | 'stepShape'
  | 'groups'
  | 'pieces'
  | 'rawHeated'
  | 'rawMissing'
  | 'plateStep'
  | 'plateCore'
  | 'plateNamed'
  | 'plateTwice'
  | 'fatMissing'
  | 'fatHigh'
  | 'fatTooHigh'
  | 'dryBeans'
  | 'riceDays'
  | 'doneness'
  | 'eggSet'
  | 'proseFood'
  | 'cookEarly'
  | 'plateWeight'
  | 'extraField'
  | 'band'
  | 'table';
export type Level = 'error' | 'warning';
export interface RecipeFinding {
  recipeId: Id;
  rule: RecipeRuleName;
  level: Level;
  params: Record<string, string | number>;
}
export interface Words {
  heat: string[];
  mix: string[];
  serve: string[];
  fat: string[];
  soak: string[];
  boil: string[];
  done: string[];
  units: string[];
  with: string[];
  numbers: string[];
  measures: string[];
  sizes: string[];
  /** Take a sign back: "no need to wait until …". */
  negations: string[];
  /** Take "runny" back: "no longer runny". */
  nots: string[];
  runny: string[];
  set: string[];
  /** A food after these is a likeness, not an ingredient: "turns to cream". */
  likeness: string[];
  /** A food before these is a shape, not an amount: "two tomato halves". */
  shapes: string[];
}
export interface Classes {
  canBeRaw: Set<Id>;
  seasoning: Set<Id>;
  fat: Set<Id>;
  rice: Set<Id>;
  dryBeans: Set<Id>;
  egg: Set<Id>;
}
/** `r` = raw, `p` = plate. */
export type Mark = 'r' | 'p' | 'rp';
export interface ExpectedRow {
  folder: 'german' | 'persian' | 'quick';
  cuisine: Recipe['cuisine'];
  title: Recipe['title'];
  slots: Slot[];
  items: [ingredientId: Id, grams: number, mark?: Mark][]; // draft grams for two servings
  band: [min: number, max: number]; // kcal per standard serving
  minutes: Recipe['minutes'];
  leftovers: Recipe['leftovers'];
  labels: Label[];
  cookEarly: boolean;
  prepAheadHours?: number;
}
export type Expected = Record<Id, ExpectedRow>;
export interface RuleContext {
  ingredients: ReadonlyMap<Id, Ingredient>;
  words: Words;
  classes: Classes;
  expected?: Expected;
}
export interface Rule {
  level: Level;
  run(recipe: Recipe, ctx: RuleContext): Omit<RecipeFinding, 'level'>[];
}

export const WORDS_EN: Words = {
  heat: [
    ...['fry', 'fries', 'fried', 'frying', 'boil', 'boils', 'boiled', 'boiling'],
    ...['simmer', 'simmers', 'simmered', 'simmering', 'bake', 'bakes', 'baked', 'baking'],
    ...['grill', 'grills', 'grilled', 'grilling', 'roast', 'roasts', 'roasted', 'roasting'],
    ...['sauté', 'sautéed', 'sautéing', 'steam', 'steams', 'steamed', 'steaming'],
    ...['heat', 'heats', 'heated', 'heating', 'cook', 'cooks', 'cooked', 'cooking'],
    ...['toast', 'toasts', 'toasted', 'toasting', 'braise', 'braises', 'braised', 'braising'],
    ...['poach', 'poached', 'sear', 'seared', 'melt', 'melts', 'melted', 'oven'],
  ],
  mix: [
    'stir in',
    'stirred in',
    'stir into',
    'fold in',
    'folded in',
    'fold into',
    'toss',
    'tossed',
    'mix',
    'mixed',
  ],
  serve: [
    'serve',
    'serves',
    'served',
    'serving',
    'bowl',
    'bowls',
    'plate',
    'plates',
    'on top',
    'at the table',
    'to the table',
  ],
  fat: [
    'oil',
    'oiled',
    'butter',
    'buttered',
    'fry',
    'fries',
    'fried',
    'frying',
    'brush',
    'brushed',
    'grease',
    'greased',
  ],
  soak: ['soak', 'soaks', 'soaked', 'soaking'],
  boil: ['boil', 'boils', 'boiled', 'boiling'],
  done: [
    ...['no pink', 'no longer pink', 'not pink', 'juice runs clear', 'juices run clear'],
    ...['flakes', 'flake apart', 'falls apart', 'fall apart', 'as hot inside as outside'],
  ],
  units: [
    ...['g', 'kg', 'gram', 'grams', 'ml', 'l', 'litre', 'litres', 'liter', 'liters'],
    ...['tbsp', 'tsp', 'tablespoon', 'tablespoons', 'teaspoon', 'teaspoons', 'cup', 'cups'],
    ...['pinch', 'pinches', 'clove', 'cloves', 'can', 'cans', 'tin', 'tins', 'slice', 'slices'],
    ...['piece', 'pieces', 'handful', 'handfuls', 'bunch', 'bunches'],
  ],
  with: ['with', 'mit'],
  // Amounts in words. Cups are not measures: a cup of water is how a step says it.
  numbers: [
    ...['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
    ...['fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'hundred', 'thousand', 'dozen'],
  ],
  measures: [
    ...['g', 'kg', 'gram', 'grams', 'kilo', 'kilos', 'ml', 'litre', 'litres', 'liter', 'liters'],
    ...['tbsp', 'tsp', 'tablespoon', 'tablespoons', 'teaspoon', 'teaspoons'],
  ],
  sizes: ['small', 'large', 'big', 'medium', 'whole', 'more'],
  negations: [
    ...['no need', 'need not', 'not necessary', 'not have to', "don't have to", 'do not wait', "don't wait"],
    ...['never wait', 'not wait', 'without waiting', 'skip waiting'],
  ],
  nots: ['not', 'no longer', 'never', 'no', "don't"],
  set: ['set', 'firm'],
  likeness: ['turns to', 'turn to', 'turns into', 'turn into', 'to a', 'into a', 'like', 'like a'],
  shapes: ['halves', 'quarters', 'wedges'],
  runny: [
    ...['runny', 'soft-boiled', 'soft boiled', 'soft yolk', 'soft yolks', 'jammy', 'barely set', 'half set'],
    ...[
      'still liquid',
      'liquid yolk',
      'liquid yolks',
      'yolk is liquid',
      'yolks are liquid',
      'still soft inside',
    ],
  ],
};

const NOT_EATEN_RAW = new Set<Id>(['egg', 'spaetzle-fresh', 'potato-dumpling-dough']);

export const CLASSES: Classes = {
  canBeRaw: new Set(
    [...IDS_BY_AISLE.produce, ...IDS_BY_AISLE.dairy, ...IDS_BY_AISLE.nuts, 'rolled-oats'].filter(
      (id) => !NOT_EATEN_RAW.has(id),
    ),
  ),
  seasoning: new Set([...IDS_BY_AISLE.spices, 'saffron', 'dried-lime', 'dried-mint', 'dried-fenugreek-leaf']),
  fat: new Set(['rapeseed-oil', 'olive-oil', 'sunflower-oil', 'ghee', 'butter']),
  rice: new Set(['basmati-rice', 'parboiled-rice', 'round-rice']),
  dryBeans: new Set([
    'chickpeas-dry',
    'kidney-beans-dry',
    'white-beans-dry',
    'mung-beans-dry',
    'pinto-beans-dry',
    'broad-beans-dry',
  ]),
  egg: new Set(['egg']),
};

const SERVINGS = 2; // at scale 1
const MAX_SHARE_OF_PLATE = 0.4;
const FAT_HIGH = 12;
const FAT_TOO_HIGH = 16;
const MAX_STEP_LENGTH = 300;
const MIN_BOILED_EGG = 8; // minutes
const PIECE_TOLERANCE = 0.02;
const MAX_PLATE: Record<Slot, number> = { breakfast: 440, lunch: 760, dinner: 760, snack: 320 };

type Item = Recipe['items'][number];
type Part = Omit<RecipeFinding, 'level' | 'recipeId' | 'rule'>['params'];

const REF = /\{([^{}]*)\}/g;
const PARTS = /^([a-z0-9-]+)(?::(\d*\.?\d+))?$/;

function refs(step: string): { id: Id; part: number }[] {
  return [...step.matchAll(REF)].map((m) => {
    const parsed = PARTS.exec(m[1]!);
    return parsed ? { id: parsed[1]!, part: Number(parsed[2] ?? 1) } : { id: m[1]!, part: Number.NaN };
  });
}
const names = (step: string, id: Id) => refs(step).some((r) => r.id === id);
const prose = (step: string) => step.replace(REF, ' ');
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const anyOf = (words: string[]) => `(?<![\\p{L}])(?:${words.map(escape).join('|')})(?![\\p{L}])`;
const has = (text: string, words: string[]) =>
  words.length > 0 && new RegExp(anyOf(words), 'iu').test(prose(text));
/** Sentences, with their references kept. A decimal point does not end one. */
const sentences = (step: string) => step.split(/(?<=[.!?;])\s+/);

/** The words of the sign, and whether a sentence takes them back ("no need to wait until …"). */
function signs(steps: string[], sign: string[], negations: string[]): { said: boolean; denied: boolean } {
  const found = { said: false, denied: false };
  if (sign.length === 0) return found;
  for (const sentence of steps.flatMap(sentences)) {
    const text = prose(sentence);
    const at = text.search(new RegExp(anyOf(sign), 'iu'));
    if (at < 0) continue;
    const clause = text
      .slice(0, at)
      .split(/[,:;(]/)
      .at(-1)!;
    if (has(clause, negations)) found.denied = true;
    else found.said = true;
  }
  return found;
}

/** The head noun of a food's name in one language, with its plural and singular. */
function nouns(full: string): string[] {
  const head = (
    full
      .split(/[,(]/)[0]!
      .toLowerCase()
      .match(/\p{L}{2,}/gu) ?? []
  ).at(-1);
  if (!head) return [];
  const forms = [head, `${head}s`, `${head}es`, `${head}n`, head.replace(/s$/, ''), head.replace(/es$/, '')];
  return [...new Set(forms.filter((f) => f.length > 2 || f === head))];
}
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** A food's whole name, with its plural and singular. */
function phrases(full: string): string[] {
  const name = full.split(/[,(]/)[0]!.trim().toLowerCase();
  const forms = [name, `${name}s`, `${name}es`, `${name}n`, name.replace(/s$/, ''), name.replace(/es$/, '')];
  return [...new Set(forms.filter((f) => f.length > 2 || f === name))];
}
const nounsOf = (ingredient: Ingredient) => [...nouns(ingredient.name.en), ...nouns(ingredient.name.de)];

/**
 * Stands in for WP4's `nutrition` at scale 1 until that exists: foods with a
 * `pieceStep` come in whole steps, as in WP-4.
 */
function grams(item: Item, ingredient: Ingredient): number {
  const step = ingredient.pieceStep;
  const piece = (ingredient.gramsPerPiece ?? 0) * ingredient.edibleShare;
  if (!step || !piece) return item.grams;
  return Math.max(step, Math.floor(item.grams / piece / step + 0.5) * step) * piece;
}
function kcalOf(item: Item, ctx: RuleContext): number {
  const ingredient = ctx.ingredients.get(item.ingredientId);
  return ingredient ? (ingredient.per100g.kcal * grams(item, ingredient)) / 100 : 0;
}
const total = (values: number[]) => values.reduce((sum, v) => sum + v, 0);

/** Stands in for WP4's `recipeLabels`. */
export function labelsOf(recipe: Recipe, ingredients: ReadonlyMap<Id, Ingredient>): Label[] {
  return [...new Set(recipe.items.flatMap((i) => ingredients.get(i.ingredientId)?.labels ?? []))].sort();
}

function rule(name: RecipeRuleName, level: Level, run: (recipe: Recipe, ctx: RuleContext) => Part[]): Rule {
  return {
    level,
    run: (recipe, ctx) => run(recipe, ctx).map((params) => ({ recipeId: recipe.id, rule: name, params })),
  };
}
const error = (name: RecipeRuleName, run: Parameters<typeof rule>[2]) => rule(name, 'error', run);
const warning = (name: RecipeRuleName, run: Parameters<typeof rule>[2]) => rule(name, 'warning', run);
const perItem = (items: Item[], wrong: (item: Item) => boolean): Part[] =>
  items.filter(wrong).map((i) => ({ ingredientId: i.ingredientId }));

const FIELDS = {
  recipe: [
    'id',
    'title',
    'cuisine',
    'slots',
    'items',
    'steps',
    'prepAhead',
    'minutes',
    'leftovers',
    'cookEarly',
    'retired',
    'rootId',
  ],
  title: ['en', 'de', 'fa', 'faLatin'],
  item: ['ingredientId', 'grams', 'group', 'raw', 'plate'],
  prepAhead: ['hours', 'text'],
  minutes: ['active', 'total'],
  leftovers: ['days', 'freezable'],
};

const sorted = (values: string[]) => [...values].sort().join(',');
const markOf = (i: Item) => `${i.raw ? 'r' : ''}${i.plate ? 'p' : ''}`;

/** Which fields of the row in the table the recipe no longer matches. */
function differences(recipe: Recipe, row: ExpectedRow, ctx: RuleContext): string[] {
  const marks = (pairs: [Id, string][]) => sorted(pairs.filter(([, m]) => m).map(([id, m]) => `${id}:${m}`));
  const wrong = {
    title: (['en', 'de', 'fa', 'faLatin'] as const).some((l) => recipe.title[l] !== row.title[l]),
    slots: sorted(recipe.slots) !== sorted(row.slots),
    minutes: recipe.minutes.active !== row.minutes.active || recipe.minutes.total !== row.minutes.total,
    leftovers:
      recipe.leftovers.days !== row.leftovers.days || recipe.leftovers.freezable !== row.leftovers.freezable,
    grams:
      sorted(recipe.items.map((i) => `${i.ingredientId}:${i.grams}`)) !==
      sorted(row.items.map(([id, grams]) => `${id}:${grams}`)),
    labels: sorted(labelsOf(recipe, ctx.ingredients)) !== sorted(row.labels),
    marks:
      marks(recipe.items.map((i) => [i.ingredientId, markOf(i)])) !==
      marks(row.items.map(([id, , mark]) => [id, mark ?? ''])),
  };
  return Object.entries(wrong).flatMap(([field, is]) => (is ? [field] : []));
}

export const RULES: Record<RecipeRuleName, Rule> = {
  ids: error('ids', (r, ctx) => perItem(r.items, (i) => !ctx.ingredients.has(i.ingredientId))),
  items: error('items', (r) => {
    if (r.items.length === 0) return [{ reason: 'none' }];
    const seen = new Set<Id>();
    return r.items.flatMap((i) => {
      const twice = seen.has(i.ingredientId);
      seen.add(i.ingredientId);
      if (!(i.grams > 0)) return [{ ingredientId: i.ingredientId, reason: 'grams' }];
      return twice ? [{ ingredientId: i.ingredientId, reason: 'twice' }] : [];
    });
  }),
  title: error('title', (r) => (Object.values(r.title).some((t) => t?.trim()) ? [] : [{}])),
  slots: error('slots', (r) => (r.slots.length > 0 ? [] : [{}])),
  stepRefs: error('stepRefs', (r) => {
    const items = new Set(r.items.map((i) => i.ingredientId));
    const used = new Map<Id, number>();
    const found: Part[] = [];
    for (const { id, part } of r.steps.flatMap(refs)) {
      if (!items.has(id) || !(part > 0)) found.push({ ingredientId: id, reason: 'unknown' });
      else used.set(id, (used.get(id) ?? 0) + part);
    }
    for (const [ingredientId, parts] of used)
      if (parts > 1 + 1e-9) found.push({ ingredientId, reason: 'parts', parts });
    return found;
  }),
  typedAmount: error('typedAmount', (r, ctx) => {
    const digits = '(?:\\d+(?:[.,/]\\d+)?|[½¼¾])';
    const numbers = `(?:${digits}|${anyOf(ctx.words.numbers)})`;
    const foods = [...ctx.ingredients.values()].flatMap(nounsOf);
    const typed = [
      new RegExp(`${digits}\\s*${anyOf(ctx.words.units)}`, 'iu'),
      new RegExp(`${numbers}[\\s-]+${anyOf(ctx.words.measures)}`, 'iu'),
      new RegExp(
        `${numbers}\\s+(?:${anyOf(ctx.words.sizes)}\\s+)?${anyOf(foods)}(?!\\s+${anyOf(ctx.words.shapes)})`,
        'iu',
      ),
    ];
    return r.steps.flatMap((s, step) => (typed.some((t) => t.test(prose(s))) ? [{ step: step + 1 }] : []));
  }),
  unusedItem: error('unusedItem', (r, ctx) =>
    perItem(
      r.items,
      (i) => !ctx.classes.seasoning.has(i.ingredientId) && !r.steps.some((s) => names(s, i.ingredientId)),
    ),
  ),
  stepShape: error('stepShape', (r) => {
    const short = !r.slots.includes('dinner') && (r.slots.includes('breakfast') || r.slots.includes('snack'));
    const [min, max] = short ? [1, 5] : [4, 10];
    const found: Part[] = [];
    if (r.steps.length < min || r.steps.length > max) found.push({ steps: r.steps.length, min, max });
    r.steps.forEach((s, step) => {
      if (s.length > MAX_STEP_LENGTH || !s.trim()) found.push({ step: step + 1, length: s.length });
    });
    return found;
  }),
  groups: error('groups', (r) => {
    const pot = r.items.filter((i) => !i.plate);
    const some = pot.some((i) => i.group !== undefined);
    return [
      ...perItem(pot, (i) => some && i.group === undefined),
      ...perItem(r.items, (i) => i.plate === true && i.group !== undefined),
    ];
  }),
  pieces: warning('pieces', (r, ctx) =>
    perItem(r.items, (i) => {
      const ingredient = ctx.ingredients.get(i.ingredientId);
      return !!ingredient && Math.abs(grams(i, ingredient) - i.grams) > PIECE_TOLERANCE * i.grams;
    }),
  ),
  rawHeated: error('rawHeated', (r, ctx) =>
    r.items
      .filter((i) => i.raw)
      .flatMap((i) =>
        r.steps.flatMap((s, step) =>
          names(s, i.ingredientId) && has(s, ctx.words.heat)
            ? [{ ingredientId: i.ingredientId, step: step + 1 }]
            : [],
        ),
      ),
  ),
  rawMissing: error('rawMissing', (r, ctx) =>
    perItem(
      r.items,
      (i) =>
        ctx.classes.canBeRaw.has(i.ingredientId) &&
        !i.raw &&
        !r.steps.some((s) => names(s, i.ingredientId) && has(s, ctx.words.heat)),
    ),
  ),
  plateStep: error('plateStep', (r, ctx) =>
    perItem(r.items, (i) => {
      if (!i.plate) return false;
      const naming = r.steps.filter((s) => names(s, i.ingredientId));
      if (!naming.some((s) => has(s, ctx.words.serve)) || naming.some((s) => has(s, ctx.words.mix)))
        return true;
      // Named in words or by reference, it may not go into another bowl either.
      const food = ctx.ingredients.get(i.ingredientId);
      const called = food ? nounsOf(food) : [];
      return r.steps
        .flatMap(sentences)
        .some((s) => (names(s, i.ingredientId) || has(s, called)) && intoBowl(prose(s), ctx));
    }),
  ),
  plateCore: error('plateCore', (r, ctx) => {
    if (r.items.length > 0 && r.items.every((i) => i.plate)) return [{ reason: 'all' }];
    const whole = total(r.items.map((i) => kcalOf(i, ctx)));
    return perItem(r.items, (i) => !!i.plate && kcalOf(i, ctx) > MAX_SHARE_OF_PLATE * whole);
  }),
  plateNamed: error('plateNamed', (r, ctx) => {
    const before = [r.title.en, r.title.de].map((t) => {
      const words = t.toLowerCase().match(/\p{L}+/gu) ?? [];
      const end = words.findIndex((w) => ctx.words.with.includes(w));
      return end < 0 ? words : words.slice(0, end);
    });
    return perItem(r.items, (i) => {
      const name = ctx.ingredients.get(i.ingredientId)?.name;
      if (!i.plate || !name) return false;
      // Only the head noun counts: pumpkin seeds beside pumpkin soup are not the soup.
      return [name.en, name.de].some((full, language) => {
        const w = (
          full
            .split(/[,(]/)[0]!
            .toLowerCase()
            .match(/\p{L}{2,}/gu) ?? []
        ).at(-1);
        return before[language]!.some((t) =>
          ['', 's', 'es', 'n'].some((end) => t === w + end || w === t + end),
        );
      });
    });
  }),
  plateTwice: error('plateTwice', (r) => {
    const seen = new Set<Id>();
    return r.items
      .filter((i) => i.plate)
      .flatMap((i) => {
        if (seen.has(i.ingredientId)) return [{ ingredientId: i.ingredientId }];
        seen.add(i.ingredientId);
        return [];
      });
  }),
  fatMissing: error('fatMissing', (r, ctx) => {
    if (r.items.some((i) => ctx.classes.fat.has(i.ingredientId))) return [];
    return r.steps.flatMap((s, step) => (has(s, ctx.words.fat) ? [{ step: step + 1 }] : []));
  }),
  fatHigh: warning('fatHigh', (r, ctx) => {
    const fat = addedFat(r, ctx);
    return fat > FAT_HIGH && fat <= FAT_TOO_HIGH ? [{ grams: fat }] : [];
  }),
  fatTooHigh: error('fatTooHigh', (r, ctx) => {
    const fat = addedFat(r, ctx);
    return fat > FAT_TOO_HIGH ? [{ grams: fat }] : [];
  }),
  dryBeans: error('dryBeans', (r, ctx) => {
    const safe =
      (r.prepAhead?.hours ?? 0) >= 5 &&
      r.steps.some((s) => has(s, ctx.words.soak)) &&
      r.steps.some((s) => has(s, ctx.words.boil));
    return safe ? [] : perItem(r.items, (i) => ctx.classes.dryBeans.has(i.ingredientId));
  }),
  riceDays: error('riceDays', (r, ctx) =>
    r.leftovers.days > 1 && r.items.some((i) => ctx.classes.rice.has(i.ingredientId))
      ? [{ days: r.leftovers.days }]
      : [],
  ),
  doneness: error('doneness', (r, ctx) => {
    const sign = signs(r.steps, ctx.words.done, ctx.words.negations);
    return sign.said && !sign.denied
      ? []
      : perItem(r.items, (i) => ctx.ingredients.get(i.ingredientId)?.rawAnimal === true);
  }),
  // A warning, so that own recipes (WP12) are told and not refused.
  eggSet: warning('eggSet', (r, ctx) => {
    const eggs = r.items.filter((i) => ctx.classes.egg.has(i.ingredientId));
    if (eggs.length === 0) return [];
    const runny =
      signs(r.steps, ctx.words.runny, ctx.words.nots).said ||
      signs(r.steps, ctx.words.set, ctx.words.negations).denied;
    // "six minutes" counts like "6 minutes": the words for numbers start at one.
    const counted = ctx.words.numbers.slice(0, MIN_BOILED_EGG - 1);
    const duration = new RegExp(`(\\d+|${counted.map(escape).join('|')})[\\s-]*(?:minutes?|Minuten)`, 'i');
    const short = r.steps.some(
      (s) =>
        eggs.some((i) => names(s, i.ingredientId)) &&
        sentences(s).some((part) => {
          const minutes = duration.exec(part)?.[1]?.toLowerCase();
          if (!minutes || !has(part, ctx.words.boil)) return false;
          return (/\d/.test(minutes) ? Number(minutes) : counted.indexOf(minutes) + 1) < MIN_BOILED_EGG;
        }),
    );
    return runny || short ? eggs.map((i) => ({ ingredientId: i.ingredientId })) : [];
  }),
  // A food that a step speaks of and the list lacks would be neither bought nor counted.
  // Only the whole name counts: "water" alone is not rose water.
  proseFood: warning('proseFood', (r, ctx) => {
    const listed = r.items.flatMap((i) => {
      const name = ctx.ingredients.get(i.ingredientId)?.name;
      const id = i.ingredientId.replaceAll('-', ' ');
      return name ? [id, name.en.toLowerCase(), name.de.toLowerCase()] : [id];
    });
    const unlisted = new Map<string, Id>();
    for (const food of ctx.ingredients.values()) {
      if (r.items.some((i) => i.ingredientId === food.id)) continue;
      // The id is the everyday word where the name is a longer one (parmesan).
      for (const phrase of [food.name.en, food.name.de, food.id.replaceAll('-', ' ')].flatMap(phrases))
        if (!listed.some((name) => name.includes(phrase))) unlisted.set(wordsOf(phrase).join(' '), food.id);
    }
    if (unlisted.size === 0) return [];
    // Each step is read once, word by word, and runs of words are looked up among the names.
    const longest = Math.max(...[...unlisted.keys()].map((phrase) => wordsOf(phrase).length));
    const found = new Map<Id, number>();
    r.steps.forEach((s, step) => {
      const words = wordsOf(prose(s));
      for (let at = 0; at < words.length; at++)
        for (let length = longest; length > 0; length--) {
          const id = unlisted.get(words.slice(at, at + length).join(' '));
          if (!id) continue;
          const before = ` ${words.slice(Math.max(0, at - 2), at).join(' ')}`;
          if (ctx.words.likeness.some((l) => before.endsWith(` ${l}`))) continue;
          if (!found.has(id)) found.set(id, step + 1);
          at += length - 1;
          break;
        }
    });
    return [...found].map(([ingredientId, step]) => ({ ingredientId, step }));
  }),
  cookEarly: error('cookEarly', (r, ctx) =>
    perItem(r.items, (i) => {
      const food = ctx.ingredients.get(i.ingredientId);
      return !r.cookEarly && !!food?.rawAnimal && food.aisle !== 'frozen' && food.keepsDays.closed <= 2;
    }),
  ),
  plateWeight: warning('plateWeight', (r, ctx) => {
    const cooked = total(
      r.items.map((i) => {
        const food = ctx.ingredients.get(i.ingredientId);
        return food ? grams(i, food) * (food.cookedFactor ?? 1) : i.grams;
      }),
    );
    const max = Math.min(...r.slots.map((s) => MAX_PLATE[s]));
    return cooked / SERVINGS > max ? [{ grams: Math.round(cooked / SERVINGS), max }] : [];
  }),
  extraField: error('extraField', (r) => {
    const extra = (object: object | undefined, allowed: string[], at: string) =>
      Object.keys(object ?? {})
        .filter((k) => !allowed.includes(k))
        .map((k) => ({ field: `${at}${k}` }));
    return [
      ...extra(r, FIELDS.recipe, ''),
      ...extra(r.title, FIELDS.title, 'title.'),
      ...r.items.flatMap((i) => extra(i, FIELDS.item, 'items.')),
      ...extra(r.prepAhead, FIELDS.prepAhead, 'prepAhead.'),
      ...extra(r.minutes, FIELDS.minutes, 'minutes.'),
      ...extra(r.leftovers, FIELDS.leftovers, 'leftovers.'),
    ];
  }),
  band: error('band', (r, ctx) => {
    const row = ctx.expected?.[r.id];
    if (!row) return [];
    const [min, max] = row.band;
    const kcal = total(r.items.map((i) => kcalOf(i, ctx))) / SERVINGS;
    return kcal >= min && kcal <= max ? [] : [{ kcal, min, max }];
  }),
  table: error('table', (r, ctx) => {
    if (!ctx.expected) return [];
    const row = ctx.expected[r.id];
    if (!row) return [{ field: 'row' }];
    return differences(r, row, ctx).map((field) => ({ field }));
  }),
};

/** Does the sentence put something into or over another bowl? */
function intoBowl(sentence: string, ctx: RuleContext): boolean {
  return (
    has(sentence, ctx.words.mix) ||
    /(?<![\p{L}])(?:stir|stirred|spoon|spooned)(?![\p{L}])[^.]*?(?<![\p{L}])(?:into|over)(?![\p{L}])(?!\s+(?:a |its own |their own )?(?:small )?bowl)/iu.test(
      sentence,
    )
  );
}

/** Added fat per standard serving. */
function addedFat(recipe: Recipe, ctx: RuleContext): number {
  return (
    total(recipe.items.filter((i) => ctx.classes.fat.has(i.ingredientId)).map((i) => i.grams)) / SERVINGS
  );
}

export function checkRecipe(
  recipe: Recipe,
  ctx: RuleContext,
  opts: { only?: RecipeRuleName[]; levels?: Partial<Record<RecipeRuleName, Level>> } = {},
): RecipeFinding[] {
  return (opts.only ?? (Object.keys(RULES) as RecipeRuleName[])).flatMap((name) =>
    RULES[name].run(recipe, ctx).map((f) => ({ ...f, level: opts.levels?.[name] ?? RULES[name].level })),
  );
}
