// The recipe files against the rules and the table.
import { describe, expect, it } from 'vitest';
import type { Recipe, Slot } from '../../domain/types.ts';
import { checkRecipe, CLASSES, labelsOf, RULES, WORDS_EN } from './check.ts';
import type { RecipeRuleName } from './check.ts';
import { recipes } from './index.ts';
import { allowed, expected } from './test/expected.ts';
import { foods } from './test/foods.ts';

/** Need nutrition values, which come with step 5 of WP-3. */
const NEEDS_VALUES: RecipeRuleName[] = ['band', 'pieces', 'plateWeight', 'plateCore'];
const only = (Object.keys(RULES) as RecipeRuleName[]).filter((rule) => !NEEDS_VALUES.includes(rule));
const ctx = { ingredients: foods, words: WORDS_EN, classes: CLASSES, expected };
const all = [...recipes.values()];

describe('recipes', () => {
  it.skip(`skipped, not passed, until there are nutrition values: ${NEEDS_VALUES.join(', ')}`);

  it('pass every rule, or have the reason in the table', () => {
    const wrong = all.flatMap((recipe) =>
      checkRecipe(recipe, ctx, { only }).filter(
        (f) =>
          !(
            (f.level === 'warning' || f.rule === 'rawMissing') &&
            allowed[f.recipeId]?.some((a) => a.rule === f.rule)
          ),
      ),
    );
    expect(wrong).toEqual([]);
  });

  it('have no reason in the table that nothing needs', () => {
    const stale = Object.entries(allowed).flatMap(([id, list]) => {
      const recipe = recipes.get(id);
      const found = recipe ? checkRecipe(recipe, ctx, { only }).map((f) => f.rule) : [];
      return list
        .filter((a) => !NEEDS_VALUES.includes(a.rule) && (!a.reason || !found.includes(a.rule)))
        .map((a) => `${id} ${a.rule}`);
    });
    expect(stale).toEqual([]);
  });

  it('hold the foods of their row and lie in its folder', () => {
    const files = Object.keys(import.meta.glob(['./german/*.ts', './persian/*.ts', './quick/*.ts']));
    for (const path of files) {
      const [, folder, id] = path.split(/[/]/);
      expect(expected[id!.slice(0, -3)]?.folder, path).toBe(folder);
    }
    for (const recipe of all) {
      const row = expected[recipe.id]!;
      expect(recipe.items.map((i) => i.ingredientId).sort(), recipe.id).toEqual(
        row.items.map(([id]) => id).sort(),
      );
      expect(recipe.cuisine, recipe.id).toBe(row.cuisine);
      expect(recipe.cookEarly, recipe.id).toBe(row.cookEarly);
      expect(recipe.prepAhead?.hours, recipe.id).toBe(row.prepAheadHours);
      if (recipe.prepAhead) expect(recipe.prepAhead.text, recipe.id).not.toBe('');
    }
  });
});

const having = (slot: Slot) => all.filter((r) => r.slots.includes(slot));
const ids = (list: Recipe[]) => list.map((r) => r.id);

describe('the set', () => {
  it('is complete: 31 German, 27 Persian, 10 breakfasts and 8 snacks, one file per row', () => {
    expect(ids(all).sort()).toEqual(Object.keys(expected).sort());
    const rows = Object.values(expected);
    expect(rows.filter((r) => r.folder === 'german')).toHaveLength(31);
    expect(rows.filter((r) => r.folder === 'persian')).toHaveLength(27);
    expect(rows.filter((r) => r.folder === 'quick')).toHaveLength(18);
    expect(having('dinner')).toHaveLength(57);
    expect(having('breakfast')).toHaveLength(12);
    expect(having('snack')).toHaveLength(13);
  });

  it('names Persian dishes in Latin letters, without Persian script', () => {
    for (const recipe of all) {
      expect(!!recipe.title.faLatin, recipe.id).toBe(recipe.cuisine === 'persian');
      expect(JSON.stringify(recipe), recipe.id).not.toMatch(/\p{Script=Arabic}/u);
    }
  });

  // The table of WP-3, section 1. No number may fall.
  it.each([
    ['pork', 53, 57, 13, 12, 13],
    ['meat', 28, 32, 11, 12, 13],
    ['fish', 52, 56, 12, 12, 13],
    ['nuts', 55, 58, 15, 8, 8],
    ['gluten', 26, 26, 4, 4, 10],
    ['lactose', 18, 19, 2, 4, 5],
    ['egg', 30, 30, 4, 6, 10],
  ] as const)('leaves enough without %s', (label, dinners, lunches, quick, breakfasts, snacks) => {
    const without = (list: Recipe[]) => list.filter((r) => !labelsOf(r, foods).includes(label)).length;
    expect(without(having('dinner'))).toBeGreaterThanOrEqual(dinners);
    expect(without(having('lunch'))).toBeGreaterThanOrEqual(lunches);
    expect(without(having('dinner').filter((r) => r.minutes.total <= 25))).toBeGreaterThanOrEqual(quick);
    expect(without(having('breakfast'))).toBeGreaterThanOrEqual(breakfasts);
    expect(without(having('snack'))).toBeGreaterThanOrEqual(snacks);
  });

  it('has enough quick dishes and dishes that keep for lunch', () => {
    const quick = having('dinner').filter((r) => r.minutes.total <= 25);
    expect(quick.length).toBeGreaterThanOrEqual(13);
    expect(quick.filter((r) => r.slots.includes('lunch')).length).toBeGreaterThanOrEqual(8);
    const keeps = having('dinner').filter((r) => r.slots.includes('lunch') && r.leftovers.days >= 1);
    expect(keeps.length).toBeGreaterThanOrEqual(55);
    expect(keeps.filter((r) => r.leftovers.days >= 2).length).toBeGreaterThanOrEqual(24);
  });

  it('has its late-week dishes: long-keeping food, no dairy, no gluten, 30 minutes', () => {
    for (const id of [
      ...['bratkartoffeln-spiegelei', 'bohneneintopf-weisse-bohnen', 'kartoffelgulasch-bohnen'],
      ...['weisskohl-moehren-reis', 'dal-adas', 'pamador', 'yeralma-yumurta', 'apfelreis-mandeln'],
    ]) {
      const recipe = recipes.get(id)!;
      expect(recipe.minutes.total, id).toBeLessThanOrEqual(30);
      expect(labelsOf(recipe, foods), id).not.toContain('lactose');
      expect(labelsOf(recipe, foods), id).not.toContain('gluten');
      for (const item of recipe.items)
        expect(
          foods.get(item.ingredientId)!.keepsDays.closed,
          `${id} ${item.ingredientId}`,
        ).toBeGreaterThanOrEqual(14);
    }
  });
});

/** Stands in for WP4's `fitFor`: may this dish be eaten by someone who avoids these foods? */
function fits(recipe: Recipe, avoided: string[], when: 'raw' | 'always') {
  return recipe.items.every(
    (i) => !avoided.includes(i.ingredientId) || i.plate || (when === 'raw' && !i.raw),
  );
}

describe('the food selector', () => {
  const raw = [
    ...['carrot', 'kohlrabi', 'bell-pepper', 'cucumber', 'tomato'],
    ...['radish', 'lettuce', 'white-cabbage', 'onion'],
  ];
  const herbs = ['parsley', 'coriander-leaf', 'dill', 'mint', 'chives'];

  // The invented choices of WP-3, section 1: the lowest number of each. No number may fall.
  it.each([
    ['all nine raw', raw, 'raw', 55, 59, 12, 11],
    ['all nine, herbs and lemon raw', [...raw, ...herbs, 'lemon'], 'raw', 53, 56, 11, 10],
    ['celeriac', ['celeriac'], 'always', 54, 58, 12, 13],
    ['yoghurt raw', ['yoghurt-3-5'], 'raw', 55, 59, 10, 10],
    ['fresh herbs', herbs, 'always', 49, 52, 11, 11],
    ['garlic', ['garlic'], 'always', 31, 35, 12, 13],
    ['onion', ['onion'], 'always', 14, 17, 11, 13],
  ] as const)('leaves enough for: %s', (_name, avoided, when, dinners, lunches, breakfasts, snacks) => {
    const count = (slot: Slot) => having(slot).filter((r) => fits(r, [...avoided], when)).length;
    expect(count('dinner')).toBeGreaterThanOrEqual(dinners);
    expect(count('lunch')).toBeGreaterThanOrEqual(lunches);
    expect(count('breakfast')).toBeGreaterThanOrEqual(breakfasts);
    expect(count('snack')).toBeGreaterThanOrEqual(snacks);
  });

  it('leaves enough with any one, or any three, of the nine raw vegetables avoided', () => {
    const three = raw.flatMap((a, i) =>
      raw.slice(i + 1).flatMap((b, j) => raw.slice(i + j + 2).map((c) => [a, b, c])),
    );
    for (const avoided of [...raw.map((v) => [v]), ...three]) {
      expect(having('dinner').filter((r) => fits(r, avoided, 'raw')).length).toBeGreaterThanOrEqual(55);
      expect(having('snack').filter((r) => fits(r, avoided, 'raw')).length).toBeGreaterThanOrEqual(11);
    }
  });
});

// Section 4 of WP-3. These look for the words of each rule; a reviewer still reads the steps.
describe('food safety', () => {
  const text = (r: Recipe) => r.steps.join(' ');
  const using = (...food: string[]) => all.filter((r) => r.items.some((i) => food.includes(i.ingredientId)));
  const expectAll = (list: Recipe[], patterns: RegExp[]) => {
    expect(list.length).toBeGreaterThan(0);
    for (const r of list) for (const p of patterns) expect(text(r), r.id).toMatch(p);
  };

  it('cools, keeps and reheats rice as it must', () => {
    const rice = using('basmati-rice', 'parboiled-rice', 'round-rice').filter((r) => r.leftovers.days > 0);
    expectAll(rice, [
      /never leave them in the pot/,
      /within 1 hour/,
      /within 24 hours/,
      /only once, until steaming/,
    ]);
    expectAll(
      rice.filter((r) => r.leftovers.freezable),
      [/freeze, do it within that same hour/],
    );
  });

  it('gets every other leftover into the fridge in time', () => {
    expectAll(
      all.filter((r) => r.leftovers.days > 0),
      [/(within|in) (1|2) hours?|fridge/],
    );
    const hot = all.filter((r) => r.leftovers.days > 0 && r.slots.includes('dinner'));
    expectAll(hot, [/within (1|2) hours?/]);
  });

  it('cooks poultry and mince through, and keeps raw meat apart', () => {
    const meat = using('beef-mince', 'chicken-breast', 'chicken-thigh', 'turkey-breast');
    expect(meat).toHaveLength(19);
    expectAll(meat, [
      /70 °C/,
      /2 minutes/,
      /no pink/,
      /(juices run clear|clear juices)/,
      /board and knife|board/,
    ]);
    expectAll(using('chicken-breast', 'chicken-thigh', 'turkey-breast'), [/Do not wash/]);
    expect(text(recipes.get('joojeh-kabab')!)).toMatch(/Throw away the leftover marinade/);
  });

  it('sets eggs all the way through', () => {
    const eggs = using('egg').filter((r) => !r.items.some((i) => i.ingredientId === 'beef-mince'));
    const coated = ['haehnchenschnitzel-krautsalat'];
    expectAll(
      eggs.filter((r) => !coated.includes(r.id)),
      [/set all the way through/],
    );
  });

  it('boils frozen berries, cooks kashk, and warns about beans', () => {
    expectAll(using('berries-frozen'), [
      /until the whole amount bubbles, then 3 (more )?minutes/,
      /microwave/,
    ]);
    expectAll(using('kashk'), [/own small pan for 5 minutes/, /small bowl/]);
    expectAll(using('green-beans-frozen'), [/never raw/]);
    expectAll(using('broad-beans-frozen'), [/G6PD/]);
    expect(using('kidney-beans-dry', 'white-beans-dry', 'pinto-beans-dry')).toEqual([]);
  });
});
