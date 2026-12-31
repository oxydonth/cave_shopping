import { describe, expect, it } from 'vitest';
import { checkIngredient, checkVersion, type CheckOptions } from './check.ts';
import checkSource from './check.ts?raw';
import listsSource from './lists.ts?raw';
import type { Ingredient } from '../../domain/types.ts';

// Invented values, not copied from any table.
const food = (over: Partial<Ingredient> = {}): Ingredient => ({
  id: 'test-food',
  name: { de: 'Testessen', en: 'Test food' },
  source: { kind: 'other', ref: 'invented' },
  per100g: { kcal: 168, protein: 8, fat: 4, carbs: 24, fibre: 2, alcohol: 0 },
  edibleShare: 1,
  packs: [{ grams: 500, label: 'Packung' }],
  keepsDays: { closed: 30, opened: 5 },
  aisle: 'grains',
  stockUp: false,
  labels: [],
  ...over,
});
const per100g = (over: Partial<Ingredient['per100g']>): Partial<Ingredient> => ({
  per100g: { ...food().per100g, ...over },
});
const published: CheckOptions = { quality: 'published' };
const found = (over: Partial<Ingredient>, o: CheckOptions = published) =>
  checkIngredient(food(over), o).map((f) => `${f.rule} ${String(f.values['field'] ?? 'sum')}`);

describe('checkIngredient', () => {
  it('passes a sound food', () => {
    expect(found({})).toEqual([]);
  });

  it('allows the larger of 1 kcal and 1% for published values', () => {
    expect(found(per100g({ kcal: 169.6 }))).toEqual([]);
    expect(found(per100g({ kcal: 166.4 }))).toEqual([]);
    expect(found(per100g({ kcal: 169.7 }))).toEqual(['energy kcal']);
    expect(found(per100g({ kcal: 166.3 }))).toEqual(['energy kcal']);
    const small = { protein: 1, fat: 0, carbs: 4, fibre: 0, alcohol: 0 };
    expect(found(per100g({ ...small, kcal: 21 }))).toEqual([]);
    expect(found(per100g({ ...small, kcal: 21.1 }))).toEqual(['energy kcal']);
  });

  it('allows 5 kcal or 5% for label values', () => {
    const label: CheckOptions = { quality: 'label' };
    expect(found(per100g({ kcal: 176 }), label)).toEqual([]);
    expect(found(per100g({ kcal: 177 }), label)).toEqual(['energy kcal']);
    expect(found(per100g({ kcal: 159 }), label)).toEqual(['energy kcal']);
  });

  it('catches a fat value times ten', () => {
    expect(found(per100g({ fat: 40 }))).toEqual(['energy kcal']);
  });

  it('catches kJ stored as kcal', () => {
    expect(found(per100g({ kcal: 720 }))).toEqual(['energy kcal']);
    const fat = { protein: 0, fat: 100, carbs: 0, fibre: 0 };
    expect(found(per100g({ ...fat, kcal: 3700 }))).toEqual(['energy kcal', 'range kcal']);
  });

  it('catches protein and carbs swapped with fat', () => {
    expect(found(per100g({ protein: 4, fat: 8, carbs: 24 }))).toEqual(['energy kcal']);
    expect(found(per100g({ fat: 24, carbs: 4 }))).toEqual(['energy kcal']);
  });

  it('passes vinegar with its acids, wine with alcohol and a corrected vegetable', () => {
    const none = { protein: 0, fat: 0, carbs: 0, fibre: 0, alcohol: 0 };
    const vinegar = per100g({ ...none, carbs: 0.5, kcal: 20 });
    expect(found(vinegar, { quality: 'published', otherKcal: 18 })).toEqual([]);
    expect(found(vinegar)).toEqual(['energy kcal']);
    expect(found(per100g({ ...none, carbs: 2, alcohol: 9, kcal: 71 }))).toEqual([]);
    expect(found(per100g({ ...none, protein: 2, carbs: 4, fibre: 2, kcal: 28 }))).toEqual([]);
  });

  it('accepts a label without fibre only when fibre is marked unknown', () => {
    const noFibre = per100g({ fibre: 0, kcal: 190 });
    expect(found(noFibre, { quality: 'label' })).toEqual(['energy kcal']);
    expect(found(noFibre, { quality: 'label', fibreKnown: false })).toEqual([]);
    // Fibre can only add energy, and at most 40 g of it.
    expect(found(per100g({ fibre: 0, kcal: 150 }), { quality: 'label', fibreKnown: false })).toEqual([
      'energy kcal',
    ]);
    expect(found(per100g({ fibre: 0, kcal: 260 }), { quality: 'label', fibreKnown: false })).toEqual([
      'energy kcal',
    ]);
  });

  it('adds up the mass', () => {
    const heavy = { protein: 40, fat: 30, carbs: 30, fibre: 3, alcohol: 0, kcal: 556 };
    expect(found(per100g(heavy))).toEqual(['mass sum']);
    expect(found(per100g({ ...heavy, fibre: 2, kcal: 554 }))).toEqual([]);
  });

  it('keeps nutrients in their range', () => {
    expect(found(per100g({ fibre: -1, kcal: 162 }))).toEqual(['range fibre']);
    expect(found(per100g({ protein: NaN }))).toEqual(['energy kcal', 'mass sum', 'range protein']);
  });

  it.each<[string, Partial<Ingredient>, string]>([
    ['share of 0', { edibleShare: 0 }, 'edibleShare'],
    ['share over 1', { edibleShare: 1.1 }, 'edibleShare'],
    ['no pack', { packs: [] }, 'packs'],
    ['a pack of 500 kg', { packs: [{ grams: 500_000, label: 'Packung' }] }, 'packs'],
    ['a density of 1030 g per ml', { gramsPerMl: 1030 }, 'gramsPerMl'],
    ['a label listed twice', { labels: ['egg', 'egg'] }, 'labels'],
    ['no days closed', { keepsDays: { opened: 1 } as Ingredient['keepsDays'] }, 'keepsDays.closed'],
    ['no days opened', { keepsDays: { closed: 5 } as Ingredient['keepsDays'] }, 'keepsDays.opened'],
    ['a pack of 0 g', { packs: [{ grams: 0, label: 'Packung' }] }, 'packs'],
    ['a piece of 0 g', { gramsPerPiece: 0 }, 'gramsPerPiece'],
    ['an unknown aisle', { aisle: 'garden' as Ingredient['aisle'] }, 'aisle'],
    ['an unknown label', { labels: ['soy' as 'egg'] }, 'labels'],
    ['pork that is not meat', { labels: ['pork'] }, 'labels'],
    ['an unknown family', { family: 'cabbage' }, 'family'],
    ['an empty German name', { name: { de: ' ', en: 'x' } }, 'name.de'],
    ['an empty English name', { name: { de: 'x', en: '' } }, 'name.en'],
    ['raw animal food without meat or fish', { rawAnimal: true, labels: ['egg'] }, 'rawAnimal'],
    ['a loose pack unlike the piece', { gramsPerPiece: 90, packs: [{ grams: 100, label: 'lose' }] }, 'packs'],
    ['a loose pack without a piece', { packs: [{ grams: 100, label: 'lose' }] }, 'packs'],
    ['a piece step without a piece', { pieceStep: 1 }, 'pieceStep'],
    ['days that are not whole', { keepsDays: { closed: 2.5, opened: 1 } }, 'keepsDays.closed'],
    ['negative days', { keepsDays: { closed: 5, opened: -1 } }, 'keepsDays.opened'],
    ['more than 730 days', { keepsDays: { closed: 5, opened: 1, frozen: 731 } }, 'keepsDays.frozen'],
    ['opened longer than closed', { keepsDays: { closed: 5, opened: 6 } }, 'keepsDays.opened'],
    [
      'a freezing time in the frozen aisle',
      { aisle: 'frozen', keepsDays: { closed: 90, opened: 90, frozen: 90 } },
      'keepsDays.frozen',
    ],
  ])('reports %s', (_, over, field) => {
    expect(found(over)).toEqual([`shape ${field}`]);
  });

  it('passes a loose food sold by the piece and an own ingredient with a UUID', () => {
    const own = food({
      id: '00000000-0000-4000-8000-000000000001',
      source: { kind: 'label', ref: 'pack' },
      gramsPerPiece: 90,
      pieceStep: 1,
      packs: [{ grams: 90, label: 'lose' }],
      family: 'rice',
    });
    expect(checkIngredient(own, { quality: 'label' })).toEqual([]);
    const kilojoule = { ...own, per100g: { ...own.per100g, kcal: 720 } };
    expect(checkIngredient(kilojoule, { quality: 'label' }).map((f) => f.rule)).toEqual(['energy']);
  });

  it('runs only the rules asked for and returns numbers and field names', () => {
    const bad = food({ edibleShare: 2, ...per100g({ fat: 40 }) });
    expect(checkIngredient(bad, { quality: 'published', only: ['shape'] })).toEqual([
      { id: 'test-food', rule: 'shape', level: 'error', values: { field: 'edibleShare', value: 2 } },
    ]);
    expect(checkIngredient(bad, { quality: 'published', only: ['energy'] })[0]?.values).toEqual({
      field: 'kcal',
      kcal: 168,
      expected: 492,
      allowed: 4.92,
    });
  });

  it('bundles without data, seeds or Node modules', () => {
    const imports = (source: string) =>
      [...source.matchAll(/^import (type )?[^;]*? from '([^']+)';/gm)].map((m) => [m[1] ?? '', m[2]]);
    expect(imports(listsSource)).toEqual([['type ', '../../domain/types.ts']]);
    expect(imports(checkSource)).toEqual([
      ['', './lists.ts'],
      ['type ', '../../domain/types.ts'],
    ]);
  });
});

describe('a lactose-free version', () => {
  const milk = food({ id: 'milk', labels: ['lactose'], family: 'milk' });
  const version = food({
    id: 'milk-free',
    labels: ['lactose'],
    family: 'milk',
    versionOf: 'milk',
    lactose: 'free',
  });
  const against = (one: Ingredient, ...others: Ingredient[]) =>
    checkVersion(one, new Map([one, ...others].map((i) => [i.id, i]))).map((f) => String(f.values['field']));

  it('is sound beside the food it replaces', () => {
    expect(checkIngredient(version, published)).toEqual([]);
    expect(against(version, milk)).toEqual([]);
    expect(against(milk, version)).toEqual([]);
  });

  it('is no version of a version, of itself or of nothing', () => {
    expect(against({ ...version, id: 'third', versionOf: 'milk-free' }, version, milk)).toEqual([
      'versionOf',
    ]);
    expect(against(version)).toEqual(['versionOf']);
    expect(against({ ...version, versionOf: 'milk-free' })).toEqual(['versionOf']);
    expect(found({ versionOf: 'test-food' })).toEqual(['shape versionOf']);
  });

  it('belongs to the same family, so that avoiding one avoids both', () => {
    const { family, ...alone } = version;
    expect(family).toBe('milk');
    expect(against(alone, milk)).toEqual(['family']);
  });

  it('says something about lactose only when made from milk', () => {
    for (const lactose of ['butter', 'ripened', 'hidden', 'free'] as const) {
      expect(found({ lactose, labels: ['lactose'] })).toEqual([]);
      expect(found({ lactose })).toEqual(['shape lactose']);
    }
    expect(found({ lactose: 'none' as 'free', labels: ['lactose'] })).toEqual(['shape lactose']);
  });
});
