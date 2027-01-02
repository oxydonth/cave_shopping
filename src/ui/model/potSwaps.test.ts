// The rule for what a pot holds (lactose-free.md, "The rule"), case by case.
import { describe, expect, it } from 'vitest';
import type { Batch, Id, Meal, Person, WeekPlan } from '../../domain/types.ts';
import { person } from '../../logic/test/mini.ts';
import { ingredients, recipes } from '../fake/data.ts';
import { swapsPrint } from './logic.ts';
import { tookOrdinary } from './ordinary.ts';
import { asBought, potWrites, type Pots } from './potSwaps.ts';

const TODAY = '2027-01-04';
const LATER = '2027-01-06';
const VERSION = 'yoghurt-lactose-free';

const dish = [...recipes.values()].find((r) => r.items.some((row) => row.ingredientId === 'yoghurt'))!.id;
const plain = [...recipes.values()].find((r) => !r.items.some((row) => row.ingredientId === 'yoghurt'))!.id;

const free = person('a', { lactoseFree: { fine: [] } });
const other = person('b');

const eats = (personId: Id): Meal => ({
  personId,
  date: LATER,
  slot: 'dinner',
  kind: 'batch',
  batchId: 'pot',
});

/** One pot that both eat from, unless said otherwise. */
function week(pot: Partial<Batch> = {}, people: Person[] = [free, other], eaters = ['a', 'b']): Pots {
  const batch: Batch = { id: 'pot', recipeId: dish, scale: 2, cookDate: LATER, ...pot };
  const plan: WeekPlan = {
    id: 'week',
    weekStart: '2027-01-03',
    shoppingDay: '2027-01-02',
    batches: [batch],
    meals: eaters.map(eats),
    guests: [],
  };
  return {
    plans: [plan],
    planInfo: new Map([['week', { chains: [], chosen: true, chosenAt: null }]]),
    people,
  };
}

const writes = (now: Pots, before?: Pots, catalogue = { recipes, ingredients }) =>
  potWrites(now, catalogue, TODAY, before);
const now = swapsPrint(dish, [free]);
const written = { id: 'pot', swaps: { yoghurt: VERSION }, swapsFor: now };
/** Food data of an app in which the product is gone. */
const without = new Map(ingredients).set(VERSION, { ...ingredients.get(VERSION)!, retired: true });

describe('a pot that is seen', () => {
  it('is worked out once where nothing says what it was worked out from', () => {
    expect(writes(week())).toEqual([written]);
    expect(writes(week({ swaps: written.swaps, swapsFor: now }))).toEqual([]);
  });

  it('stays as it is for the same input, whatever this phone’s food data say', () => {
    expect(writes(week({ swapsFor: now }))).toEqual([]);
    const pot = week({ swaps: written.swaps, swapsFor: now });
    expect(writes(pot, undefined, { recipes, ingredients: without })).toEqual([]);
  });

  it('is worked out for another input', () => {
    expect(writes(week({ swapsFor: swapsPrint(dish, []) }))).toEqual([written]);
  });

  it('is left to the phone that knows a higher version in front, and of a lower one worked out', () => {
    expect(writes(week({ swapsFor: '2:abc' }))).toEqual([]);
    expect(writes(week({ swapsFor: '12:abc' }))).toEqual([]);
    expect(writes(week({ swapsFor: '0:abc' }))).toEqual([written]);
  });

  it('is not worked out from entries that the server refused', () => {
    const refused = (table: 'people' | 'avoids' | 'stock_lots', row: Record<string, string>) =>
      potWrites(week(), { recipes, ingredients }, TODAY, undefined, [{ table, row: { id: 'x', ...row } }]);
    expect(refused('people', { id: 'a' })).toEqual([]);
    expect(refused('people', { id: 'b' })).toEqual([]);
    expect(refused('avoids', { personId: 'a' })).toEqual([]);
    expect(refused('people', { id: 'nobody' })).toEqual([written]);
    expect(refused('stock_lots', { id: 'a' })).toEqual([written]);
  });

  it('keeps its products on its day where nothing says what they were worked out from', () => {
    expect(writes(week({ cookDate: TODAY, swaps: written.swaps }, [other]))).toEqual([]);
  });

  it('keeps what it has when it is due or cooked', () => {
    expect(writes(week({ cookDate: TODAY }))).toEqual([]);
    expect(writes(week({ cooked: true }))).toEqual([]);
  });

  it('is left alone where this phone does not know all of it', () => {
    expect(writes(week({ recipeId: 'from-a-newer-app' }))).toEqual([]);
    expect(writes(week({ swaps: { yoghurt: 'from-a-newer-app' } }))).toEqual([]);
  });
});

describe('a person’s edit', () => {
  const stored = { swaps: written.swaps, swapsFor: now };
  const asWritten = (more: Partial<Batch> = {}) => week({ ...stored, ...more });

  it('works the pot out where who eats from it changes', () => {
    const alone = week(stored, [free, other], ['b']);
    expect(writes(alone, asWritten())).toEqual([{ id: 'pot', swaps: null, swapsFor: swapsPrint(dish, []) }]);
    expect(writes(asWritten(), alone)).toEqual([]);
    const without = week({ swapsFor: swapsPrint(dish, []) });
    expect(writes(without, week({ swapsFor: swapsPrint(dish, []) }, [free, other], ['b']))).toEqual([
      written,
    ]);
  });

  it('works the pot out where the avoided food changes', () => {
    const avoiding = { ...free, avoids: [{ what: { family: 'rice' }, when: 'always' as const }] };
    const [write] = writes(week(stored, [avoiding, other]), asWritten());
    expect(write!.swapsFor).toBe(swapsPrint(dish, [avoiding]));
    expect(write!.swapsFor).not.toBe(now);
  });

  it('leaves a pot alone that the change does not touch, worked out for it or not', () => {
    const stale = { swapsFor: swapsPrint(dish, []) };
    expect(writes(week(stale), week(stale))).toEqual([]);
  });

  it('puts back products that only the food data of a proposal changed', () => {
    const newer = { recipes, ingredients: without };
    expect(writes(week({ swapsFor: now }), asWritten(), newer)).toEqual([
      { id: 'pot', swaps: written.swaps },
    ]);
  });

  it('takes a product that a person chose, and works the rest out', () => {
    const food = recipes.get(dish)!.items.find((row) => row.ingredientId !== 'yoghurt')!.ingredientId;
    const picked = week({ swaps: { [food]: 'barley' }, swapsFor: now });
    expect(writes(picked, asWritten())).toEqual([
      { id: 'pot', swaps: { yoghurt: VERSION, [food]: 'barley' }, swapsFor: now },
    ]);
  });

  it('works out a due pot only when its dish is picked anew', () => {
    const due = { cookDate: TODAY };
    expect(writes(week({ ...due, swapsFor: swapsPrint(dish, []) }, [free]), week(due, [other]))).toEqual([]);
    expect(writes(week(due), week({ ...due, recipeId: plain }))).toEqual([written]);
  });
});

describe('a pot for which the ordinary one was bought', () => {
  const bought = { ordinary: ['yoghurt'] };
  const held = { yoghurt: VERSION };
  const print = swapsPrint(dish, [free], ['yoghurt']);

  it('holds no version of it, whatever another phone wrote over it', () => {
    expect(writes(week({ ...bought, swaps: held, swapsFor: now }))).toEqual([
      // Said, so that it is never held back as the same write done before.
      { id: 'pot', swaps: null, swapsFor: print, takesBack: true },
    ]);
  });

  it('holds none also on its day and after cooking, where nothing else is worked out', () => {
    for (const pot of [{ cookDate: TODAY }, { cooked: true }]) {
      const seen = week({ ...bought, ...pot, swaps: held, swapsFor: now });
      expect(writes(seen), JSON.stringify(pot)).toEqual([{ id: 'pot', swaps: null, takesBack: true }]);
    }
  });

  it('rests once it holds the ordinary one', () => {
    expect(writes(week({ ...bought, swapsFor: print }))).toEqual([]);
    expect(writes(week({ ...bought, cookDate: TODAY, swapsFor: now }))).toEqual([]);
  });

  it('gets no version where an eater or an answer changes', () => {
    const before = week({ ...bought, swapsFor: swapsPrint(dish, [], ['yoghurt']) }, [free, other], ['b']);
    expect(writes(week({ ...bought, swapsFor: swapsPrint(dish, [], ['yoghurt']) }), before)).toEqual([
      { id: 'pot', swaps: null, swapsFor: print },
    ]);
  });

  it('keeps it where a plan brings it back together with the dish', () => {
    const before = week({ recipeId: plain });
    expect(writes(week({ ...bought, swapsFor: print }), before)).toEqual([]);
  });

  it('is read without the version before anything is written', () => {
    const pots = week({ ...bought, swaps: held });
    const [plan] = asBought(pots.plans, { recipes, ingredients });
    expect(plan!.batches[0]!.swaps).toEqual({});
    // A cooked one too: the other phone may have cooked it before it heard of the ordinary one.
    const cooked = week({ ...bought, swaps: held, cooked: true, marked: [] });
    expect(asBought(cooked.plans, { recipes, ingredients })[0]!.batches[0]!.swaps).toEqual({});
    // Nothing to take out: the very same, so that nothing is derived again.
    const fine = week({ ...bought });
    expect(asBought(fine.plans, { recipes, ingredients })).toBe(fine.plans);
    const other = week({ swaps: held });
    expect(asBought(other.plans, { recipes, ingredients })).toBe(other.plans);
  });

  it('leaves the rows of a pot alone that is shown from the record of its cooking', () => {
    expect(writes(week({ ...bought, swaps: held, cooked: true, marked: [] }))).toEqual([]);
  });

  it('keeps that where a cooking is taken back and the dish is another one than the cooked', () => {
    const cooked = week({ ...bought, cooked: true, marked: [] });
    const print = swapsPrint(plain, [free], ['yoghurt']);
    expect(writes(week({ ...bought, recipeId: plain, cookDate: TODAY }), cooked)).toEqual([
      { id: 'pot', swaps: null, swapsFor: print },
    ]);
  });

  it('leaves the rows as they are where a cooking with the ordinary one is taken back', () => {
    // The record showed the ordinary one; the rows were worked out since, and their fingerprint holds.
    const cooked = week({ cooked: true, marked: [] });
    expect(writes(week({ swaps: written.swaps, swapsFor: now }), cooked)).toEqual([]);
    // Where it does not, they are worked out as after a sync.
    expect(writes(week({ swapsFor: '1:ab' }), cooked)).toEqual([written]);
  });

  it('ends that when its dish is picked anew, also on its day', () => {
    for (const pot of [{}, { cookDate: TODAY }]) {
      const before = week({ ...bought, ...pot, recipeId: plain });
      expect(writes(week({ ...bought, ...pot }), before)).toEqual([{ ...written, ordinary: null }]);
    }
    // Also a dish that takes no dairy at all: a later one must not be held by it.
    const after = week({ ...bought, recipeId: plain });
    expect(writes(after, week(bought))).toEqual([
      { id: 'pot', swaps: null, swapsFor: swapsPrint(plain, [free]), ordinary: null },
    ]);
  });
});

describe('a cooked pot with records of its cooking', () => {
  const held = { yoghurt: VERSION };
  const known = { recipes, ingredients };
  type Said = NonNullable<Batch['records']>['said'][number];
  const free: Said = { recipeId: dish, swaps: held };
  /** The pot as shown from a record that says the version. */
  const pots = (said: Said[], tapped: Id[] = [], pot: Partial<Batch> = {}) =>
    week({
      ...{ swaps: held, cooked: true, marked: [] },
      ...(tapped.length > 0 && { ordinary: tapped }),
      ...{ records: { tapped, said }, ...pot },
    });
  const shown = (said: Said[]) => asBought(pots(said).plans, known)[0]!.batches[0]!;

  it('is lactose-free where every record says so', () => {
    const seen = pots([free, { ...free, ordinary: [] }, { ...free, swaps: { ...held, rice: 'bulgur' } }]);
    expect(asBought(seen.plans, known)).toBe(seen.plans);
  });

  // What is missing in a record counts as the ordinary one.
  it.each(
    Object.entries<Said>({
      'no swaps': { recipeId: dish },
      'empty swaps': { recipeId: dish, swaps: {} },
      'swaps without this food': { recipeId: dish, swaps: { rice: 'bulgur' } },
      'the food among its ordinary ones': { ...free, ordinary: ['yoghurt'] },
      'no dish': { swaps: held },
      'nothing at all': {},
      'a dish that this phone does not know': { recipeId: 'a-new-dish', swaps: held },
      'a dish without this food': { recipeId: plain, swaps: held },
      'a product that this phone does not know': { recipeId: dish, swaps: { yoghurt: 'a-new-yoghurt' } },
      'a product that is not lactose-free here': { recipeId: dish, swaps: { yoghurt: 'greek-yoghurt' } },
    }),
  )('is not where one record has %s', (_, said) => {
    for (const records of [
      [free, said],
      [said, free],
    ])
      expect(shown(records)).toMatchObject({ swaps: {}, ordinary: ['yoghurt'] });
  });

  it('is not where the product is lactose-free only on another phone', () => {
    const food = { ...ingredients.get(VERSION)!, id: 'other', lactose: 'hidden' as const };
    const other = { recipes, ingredients: new Map(ingredients).set('other', food) };
    const seen = pots([free, { recipeId: dish, swaps: { yoghurt: 'other' } }]);
    expect(asBought(seen.plans, other)[0]!.batches[0]!.ordinary).toEqual(['yoghurt']);
  });

  describe('"after all"', () => {
    const offered = (now: Pots, today = TODAY) =>
      tookOrdinary({ ...now, recipes, ingredients }, 'yoghurt', today).length > 0;
    const ordinary = ['yoghurt'];

    it('takes back a tap of which no record knows, while somebody eats from the pot', () => {
      expect(offered(pots([free], ordinary))).toBe(true);
      expect(offered(pots([free], ordinary), LATER)).toBe(true);
      expect(offered(pots([free], ordinary), '2027-01-07')).toBe(false);
    });

    it('is not for a pot that a record says was cooked with the ordinary one', () => {
      expect(offered(pots([free, { ...free, ordinary }], ordinary))).toBe(false);
      expect(offered(pots([free, { recipeId: dish }], ordinary))).toBe(false);
      // Nor for one that only a record calls so: nobody has tapped anything here.
      expect(offered(pots([{ ...free, ordinary }], [], { ordinary }))).toBe(false);
    });

    it('is for a pot that is not cooked, also long after its day', () => {
      expect(offered(week({ ordinary }), '2027-03-01')).toBe(true);
    });

    it('is not for a pot that an app from before cooked, which has no record', () => {
      expect(offered(week({ ordinary, cooked: true }))).toBe(false);
    });
  });
});
