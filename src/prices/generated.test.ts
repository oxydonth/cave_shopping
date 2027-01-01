// Titles put together from a name of every food and every kind of neighbour. The
// right answer follows from how a title is made, not from the matcher: whoever
// adds something that is not packaging has made another thing, and must be asked.
// The neighbours are listed here and nowhere in the matcher's own lists.
import { describe, expect, it } from 'vitest';
import { lexicon } from './lexicon/index.ts';
import { matchOffer } from './match.ts';
import { context } from './testing.ts';

const ctx = context();
const capital = (name: string) => name[0]!.toUpperCase() + name.slice(1);
const names = lexicon.flatMap((e) =>
  [...e.heads, ...(e.phrases ?? [])].map((name) => ({ entry: e, name: capital(name) })),
);

const certainIds = (title: string, packText?: string) => {
  const result = matchOffer({ title, ...(packText ? { packText } : {}), source: 'auto' }, ctx);
  return result.status === 'certain' ? result.ingredientIds : null;
};

/** What a food may need beside its name to be certain at all. */
const QUALIFIERS = ['', ' getrocknet', ' Dose', ' Glas', ' tiefgefroren', ' 1,5% Fett', ' 3,5% Fett'];

/** How a food may have to be written: with the word it needs, and a qualifier. */
const written = (entry: (typeof lexicon)[number], name: string): string[] => {
  const free = entry.id.endsWith('-lactose-free');
  const base = lexicon.find((e) => e.id === entry.id.replace('-lactose-free', ''))!;
  const needs = base.needs ?? [];
  const named = (
    needs.length
      ? [name, ...needs.flatMap((need) => ['', 'e', 'er'].map((end) => `${capital(need)}${end} ${name}`))]
      : [name]
  ).map((n) => (free ? `${n} laktosefrei` : n));
  return named.flatMap((n) => QUALIFIERS.map((q) => n + q));
};

/** Every name of every food that is certain alone, as it is written then. */
const forms = names.flatMap(({ entry, name }) => {
  const title = written(entry, name).find((t) => certainIds(t)?.includes(entry.id));
  return title ? [{ entry, name: title }] : [];
});
/** One name of each food. */
const alone = forms.filter((f, i) => forms.findIndex((g) => g.entry === f.entry) === i);

const joined = (name: string, other: string): string[] => [
  `${name} ${other}`,
  `${other} ${name}`,
  `${name}, ${other}`,
  `${other}, ${name}`,
  `${name} & ${other}`,
  `${other} & ${name}`,
  `${name} und ${other}`,
  `${name} oder ${other}`,
  `${name} + ${other}`,
  `${name}/${other}`,
  `${other} / ${name}`,
  `${name}: ${other}`,
  `${other}: ${name}`,
  `${name} mit ${other}`,
  `${other} mit ${name}`,
  `${name} in ${other}`,
  `${name} (${other})`,
  `(${other}) ${name}`,
  `${name} - ${other}`,
];

/**
 * All places make some 700,000 titles and take minutes. The suite takes two of
 * them in turn; set `EVERY` after a change to the matcher's rules.
 */
const EVERY = false;
const places = (list: string[], turn: number): string[] =>
  EVERY ? list : [list[turn % list.length]!, list[(turn + 7) % list.length]!];

const DISHES = `Pizza Salat Suppe Eintopf Auflauf Pfanne Gratin Lasagne Kuchen Torte Sandwich Burger
  Sauce Soße Dip Aufstrich Creme Mus Saft Nektar Limonade Getränk Chips Riegel Pudding Dessert Eis
  Fertiggericht Menü Snack Spieß Bratling Knödel Pesto Dressing Likör Bonbons Futter`.split(/\s+/);
const STATE = `mariniert gewürzt geräuchert gekocht gegart gebraten gegrillt frittiert paniert gefüllt
  tafelfertig verzehrfertig servierfertig eingelegt gesalzen gezuckert gesüßt gepökelt getrocknet
  gefriergetrocknet geröstet kandiert vorgegart aromatisiert vegan vegetarisch pflanzlich`.split(/\s+/);
const FLAVOUR = `Erdbeer Vanille Schoko Karamell Zimtgeschmack Rauchgeschmack Aroma Geschmack Ersatz
  Art Typ Würzung Marinade Mischung Variation Zubereitung Xylofon`.split(/\s+/);

/** Words that are the food's own state, so nothing is another thing with them. */
const OWN: Record<string, readonly string[]> = {
  dry: ['getrocknet'],
  'dried-dill': ['getrocknet'],
  'dried-mint': ['getrocknet'],
  bacon: ['geräuchert'],
  'ham-cooked': ['geräuchert', 'gekocht', 'gegart'],
  'chicken-breast-sliced': ['geräuchert', 'gekocht', 'gegart'],
  'smoked-salmon': ['geräuchert'],
};
const own = (e: { id: string; state: string }, other: string) =>
  [...(OWN[e.state] ?? []), ...(OWN[e.id] ?? [])].includes(other);
/** The kind of a food may stand before its name. */
const KIND: Record<string, string> = {
  lavash: 'Fladenbrot',
  'basmati-rice': 'Reis',
  'round-rice': 'Reis',
  'spring-onion': 'Zwiebeln',
  'cherry-tomato': 'Tomaten',
  'creme-fraiche': 'Creme',
  'creme-fraiche-lactose-free': 'Creme',
  'chicken-breast': 'Hähnchen',
};
const shelves = Object.entries(KIND);

function wrong(titles: [string, string[], string?][]): string[] {
  const bad = titles.flatMap(([title, right, packText]) => {
    const ids = certainIds(title, packText);
    // naming every food that is in it is no mistake
    if (!ids || (right.length > 1 && right.every((id) => ids.includes(id)))) return [];
    // "Reis: Basmatireis" is basmati rice
    const shelf = shelves.some(
      ([id, kind]) =>
        id === ids.join() &&
        (title.startsWith(`${kind}: `) || title.endsWith(`(${kind})`) || title.startsWith(`(${kind}) `)),
    );
    if (shelf) return [];
    // the general name beside the exact one is the same food, but not in a list
    const general =
      (ids.join() === 'red-onion' && title.includes('Zwiebeln')) ||
      (ids.join() === 'red-lentils-dry' && title.includes('Linsen'));
    if (general && !/,| & | und | oder | \+ |\//.test(title)) return [];
    // "Dill getrocknet" is the dried dill we have
    if (title.includes('getrocknet') && ids.join() === `dried-${right[0]}`) return [];
    return [`${title}${packText ? ` | ${packText}` : ''} → ${ids.join(' ')}`];
  });
  console.log('TITLES', titles.length);
  return bad;
}

describe('a title with anything beside the food is never certain', () => {
  it('every food has a name that is certain alone, but a few', () => {
    const missing = lexicon.filter((e) => !alone.some((n) => n.entry === e)).map((e) => e.id);
    // pinto beans: both names for them are shared with white beans; drinks are always asked
    expect(missing).toEqual(['pinto-beans-dry', 'white-wine', 'red-wine', 'beer', 'black-tea']);
  });

  it('another food', () => {
    const titles = forms.flatMap((a, i) =>
      [1, 7, 31, 83].flatMap((step) => {
        const b = forms[(i + step) % forms.length]!;
        if (b.entry === a.entry) return [];
        return places(joined(a.name, b.name), i + step).map((t): [string, string[]] => [
          t,
          [a.entry.id, b.entry.id],
        ]);
      }),
    );
    expect(wrong(titles)).toEqual([]);
  });

  it.each([
    ['dish', DISHES],
    ['state', STATE],
    ['flavour', FLAVOUR],
  ])('a %s', (_, others) => {
    const titles = forms.flatMap((a, i) =>
      others
        .filter((other) => !own(a.entry, other))
        .flatMap((other, j) =>
          places([...joined(a.name, other), `${a.name} ${other}e Ware`], i + j).map(
            (t): [string, string[]] => [t, [a.entry.id]],
          ),
        ),
    );
    expect(wrong(titles)).toEqual([]);
  });

  it('in the pack text', () => {
    const titles = forms.flatMap((a) =>
      [...DISHES, ...STATE, ...FLAVOUR]
        .filter((other) => !own(a.entry, other))
        .map((other): [string, string[], string] => [a.name, [a.entry.id], `${other}, 500 g`]),
    );
    expect(wrong(titles)).toEqual([]);
  });
});
