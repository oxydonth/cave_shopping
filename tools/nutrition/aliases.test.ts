// The committed alias list against the committed seeds and the accepted words.
import { describe, expect, it } from 'vitest';
import { ASK_FIRST, aliases, foldWord, sharedAliases, sureId } from '../../src/data/ingredients/aliases.ts';
import { INGREDIENT_IDS } from '../../src/data/ingredients/ids.ts';
import type { Ingredient } from '../../src/domain/types.ts';
import { build, readInput } from './build.mjs';

const input = await readInput(new URL('.', import.meta.url).pathname);
const seeds = input.seeds as { id: string; name: { de: string; en: string } }[];
const names = new Map(seeds.map((s) => [s.id, { name: s.name } as Ingredient]));

const lookup = (word: string) =>
  seeds
    .filter((s) => [s.name.de, s.name.en, ...(aliases[s.id] ?? [])].map(foldWord).includes(foldWord(word)))
    .map((s) => s.id)
    .sort();

describe('the alias list', () => {
  it('has an entry for every id and no other', () => {
    expect(Object.keys(aliases).sort()).toEqual([...INGREDIENT_IDS].sort());
  });

  it('passes the build rules', () => {
    const result = build({ ...input, matches: {}, extract: { foods: {} }, aliases });
    expect(result.findings.filter((f) => f.rule === 'aliases')).toEqual([]);
  });

  it('lists exactly the shared words that are accepted', () => {
    const found = Object.fromEntries(
      sharedAliases(aliases, names).map(({ word, ids }) => [word, [...ids].sort()]),
    );
    const accepted = Object.fromEntries(
      Object.entries(input.accepted.shared!).map(([word, ids]) => [word, [...ids].sort()]),
    );
    expect(found).toEqual(accepted);
  });

  it('holds no Persian or Arabic script', () => {
    expect(
      Object.values(aliases)
        .flat()
        .filter((w) => /\p{Script=Arabic}/u.test(w)),
    ).toEqual([]);
  });

  it.each<[string, ...string[]]>([
    // German
    ['Möhren', 'carrot'],
    ['Karotte', 'carrot'],
    ['Porree', 'leek'],
    ['Schmand', 'creme-fraiche', 'sour-cream'],
    ['Faschiertes', 'beef-mince', 'mixed-mince'],
    ['Semmel', 'wheat-roll'],
    ['Magertopfen', 'quark-low-fat'],
    ['Zwiebel', 'onion', 'red-onion', 'spring-onion'],
    ['Weiße Bohnen', 'white-beans-can', 'white-beans-dry'],
    ['Sellerie', 'celeriac', 'celery'],
    // British and American English
    ['courgettes', 'courgette'],
    ['zucchini', 'courgette'],
    ['eggplant', 'aubergine'],
    ['cilantro', 'coriander-leaf'],
    ['scallion', 'spring-onion'],
    ['garbanzo beans', 'chickpeas-can', 'chickpeas-dry'],
    ['ground lamb', 'lamb-mince'],
    ['whipping cream', 'cream'],
    ['Rice', 'basmati-rice', 'parboiled-rice', 'round-rice'],
    ['dill', 'dill', 'dried-dill'],
    // Persian in Latin letters
    ['piaz', 'onion', 'red-onion', 'spring-onion'],
    ['sib zamini', 'potato-floury', 'potato-waxy'],
    ['limoo amani', 'dried-lime'],
    ['gojeh farangi', 'chopped-tomatoes', 'tomato'],
    ['zireh', 'caraway', 'cumin'],
    ['rob', 'pomegranate-molasses', 'tomato-paste'],
    ['shambalileh', 'dried-fenugreek-leaf'],
    ['zereshk', 'barberries'],
    ['nana', 'dried-mint', 'mint'],
    ['berenj', 'basmati-rice', 'parboiled-rice', 'round-rice'],
    // The plain word is the ordinary food, never the version
    ['Milch', 'milk-1-5', 'milk-3-5'],
    ['yoghurt', 'greek-yoghurt', 'yoghurt-1-5', 'yoghurt-3-5'],
    ['laktosefreie Milch', 'milk-1-5-lactose-free', 'milk-3-5-lactose-free'],
    ['laktosefreie Butter', 'butter-lactose-free'],
    // Words for two foods that differ much: the user is asked
    ['rote Bohnen', 'kidney-beans-can', 'kidney-beans-dry'],
    ['haricot beans', 'white-beans-can', 'white-beans-dry'],
    ['Schinkenwürfel', 'bacon', 'ham-cooked'],
    ['tareh', 'chives', 'leek'],
    ['tomato puree', 'passata', 'tomato-paste'],
    ['cannellini beans', 'white-beans-can', 'white-beans-dry'],
    ['kadu', 'courgette', 'hokkaido-squash'],
  ])('finds %s', (word, ...ids) => {
    expect(lookup(word)).toEqual(ids.sort());
  });

  // A single hit counts as sure, so a word for a food the list lacks finds nothing.
  it.each(
    [
      ['chicken thighs', 'trout', 'Quark', 'Topfen', 'Schinken', 'Brühe', 'vegetable stock'],
      ['Gemüsebrühe, flüssig', 'Hefe', 'yeast', 'Apfelmus', 'apple sauce puree', 'Kakao', 'Pistazien'],
      ['Koriander', 'coriander', 'orange peel', 'neshasteh'],
    ].flat(),
  )('does not guess at %s', (word) => {
    expect(lookup(word)).toEqual([]);
  });

  it.each<[string, string]>([
    ['Hähnchenschenkel', 'chicken-thigh'],
    ['Hühnerschenkel', 'chicken-thigh'],
    ['ran morgh', 'chicken-thigh'],
    ['Speisequark', 'quark-low-fat'],
    ['Germ', 'dry-yeast'],
    ['broth', 'vegetable-broth-powder'],
    ['double cream', 'cream'],
    ['heavy cream', 'cream'],
    ['Krabben', 'prawns-frozen'],
    ['Suppenfleisch', 'beef-stewing'],
    ['apple puree', 'apple-sauce'],
    ['Pintobohnen', 'pinto-beans-dry'],
    ['Wachtelbohnen', 'pinto-beans-dry'],
    ['pinto beans', 'pinto-beans-dry'],
    ['loobia chiti', 'pinto-beans-dry'],
    ['Tellerlinsen', 'brown-lentils-dry'],
    ['brown lentils', 'brown-lentils-dry'],
    ['green lentils', 'brown-lentils-dry'],
  ])('offers %s but is never sure of it', (word, id) => {
    expect(lookup(word)).toEqual([id]);
    expect(sureId(word, aliases, names)).toBeUndefined();
    expect(sureId(` ${word.toUpperCase()} `, aliases, names)).toBeUndefined();
  });

  it('keeps no word to ask about that no food lists', () => {
    for (const word of ASK_FIRST) expect(lookup(word), word).not.toEqual([]);
  });

  it('is sure of a word for one food only', () => {
    expect(sureId('Möhren', aliases, names)).toBe('carrot');
    expect(sureId('Reis', aliases, names)).toBeUndefined();
    expect(sureId('unicorn', aliases, names)).toBeUndefined();
  });
});
