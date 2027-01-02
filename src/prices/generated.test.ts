// Titles put together from a name of every food and every kind of neighbour. The
// right answer follows from how a title is made, not from the matcher: whoever
// adds something that is not packaging has made another thing, and must be asked.
// The neighbours are listed here and nowhere in the matcher's own lists.
import { describe, expect, it } from 'vitest';
import type { Hint } from '../../server/offers/hints.ts';
import { runs } from '../logic/test/random-week.ts';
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
const QUALIFIERS = [
  '',
  ' getrocknet',
  ' Dose',
  ' Glas',
  ' tiefgefroren',
  ' 1,5% Fett',
  ' 3,5% Fett',
  ' Bund',
  ' gemahlen',
];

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
 * them in turn; run with `SIM_EVERY=1` after a change to the matcher's rules,
 * each part of "hidden" by itself (`-t "part 1"`).
 */
const EVERY = import.meta.env['SIM_EVERY'] === '1';
const LIMIT = { timeout: EVERY ? 600_000 : 60_000 };
/** How many of the neighbours each title gets in turn: one in the small run, two in the full one. */
const TURNS = runs(2);
const inTurn = <T>(list: T[], turn: number, step: number): T[] =>
  EVERY ? list : Array.from({ length: TURNS }, (_, i) => list[(turn + i * step) % list.length]!);
const places = (list: string[], turn: number) => inTurn(list, turn, 7);
const places2 = <T>(list: T[], turn: number) => inTurn(list, turn, 5);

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
const SAME: Record<string, readonly string[]> = {
  'pork-loin': ['Schwein'],
  kassler: ['Lachs', 'Schwein'],
  bacon: ['Schwein'],
  'ham-cooked': ['Schwein'],
  salami: ['Schwein'],
  bratwurst: ['Schwein'],
  'wiener-sausage': ['Schwein'],
  'pork-leg-roast': ['Schwein'],
  tahini: ['Sesam'],
  // "Hähnchen ... Filet" is the breast, which is certain rightly
  'chicken-whole': ['Filet'],
};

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
  return bad;
}

describe('a title with anything beside the food is never certain', LIMIT, () => {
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

  // where a reader or a matcher may be tempted to leave something out
  const HIDING: ((other: string) => string)[] = [
    (o) => `(${o})`,
    (o) => `(mit ${o})`,
    (o) => `(enthält ${o})`,
    (o) => `500 g ${o}`,
    (o) => `(500 g ${o})`,
    (o) => `20% ${o}`,
    (o) => `Klasse I ${o}`,
    (o) => `Span. ${o}`,
    (o) => `Deutschland ${o}`,
    (o) => `je ${o}`,
    (o) => `je 100 g ${o}`,
    (o) => `${o} 1 kg`,
  ];
  const ALLERGENS = `Nüsse Erdnüsse Haselnüsse Walnüsse Sellerie Senf Soja Sesam Gluten Weizen Milch Ei Eier
    Fisch Lachs Garnelen Krebstiere Weichtiere Muscheln Lupine Sulfite Laktose`.split(/\s+/);
  const MEATS = `Rind Schwein Lamm Kalb Hähnchen Pute Ente Wild Filet Lachs Fleisch`.split(/\s+/);

  // In parts, so that the run with all places can have them side by side.
  it.each([1, 2, 3, 4])('hidden in brackets, behind sizes, origins and "je", part %i', (part) => {
    const others = [...ALLERGENS, ...DISHES, ...MEATS];
    const titles = forms.flatMap((a, i) => {
      if (i % 4 !== part - 1) return [];
      // another food, and what is no food of ours
      const more = [1, 31]
        .map((step) => forms[(i + step) % forms.length]!)
        .filter((b) => b.entry !== a.entry);
      return [
        ...more.map((b) => ({ word: b.name, right: [a.entry.id, b.entry.id] })),
        ...places(others, i).map((word) => ({ word, right: [a.entry.id] })),
        ...places(ALLERGENS, i).map((word) => ({ word, right: [a.entry.id] })),
      ].flatMap(({ word, right }, j) =>
        // "Knollensellerie (Sellerie)" and "Lachsfilet (Lachs)" name the food again
        a.name.toLowerCase().includes(word.toLowerCase()) ||
        // what the food is anyway: its animal, the loin of a Kasseler, sesame in tahini
        SAME[a.entry.id]?.includes(word) ||
        (word === 'Fleisch' && ctx.ingredients.get(a.entry.id)?.aisle === 'meat') ||
        // "Hähnchenbrust (Filet)" and "Lachsfilet (Lachs)" name the piece or the fish again
        (word === 'Filet' && /chicken-breast|turkey-breast|tenderloin|thigh|salmon/.test(a.entry.id))
          ? []
          : places2(HIDING, i + j).flatMap((hide): [string, string[], string?][] => [
              [`${a.name} ${hide(word)}`, right],
              [a.name, right, hide(word)],
            ]),
      );
    });
    // the kind of a food is no other thing: "Hähnchenbrust (Hähnchen)"
    const kind = (title: string) => /^[^(|]+ \((Hähnchen|Pute|Rind|Schwein|Lamm)\)$/.test(title);
    const bad = wrong(titles).filter((line) => !kind(line.split(' → ')[0]!));
    expect(bad).toEqual([]);
  });

  const EXOTIC = `Kaninchen Pferd Ziege Hirsch Reh Büffel Strauß Känguru Wachtel Fasan`.split(' ');

  it('in the brand', () => {
    const brands = [...ALLERGENS, ...DISHES, ...MEATS, ...EXOTIC].filter(
      (w) => w !== 'Fleisch' && w !== 'Filet',
    );
    const titles = forms.flatMap((a, i) => {
      const others = [1, 31].map((step) => forms[(i + step) % forms.length]!.name);
      return places(brands, i)
        .concat(others)
        .filter((word) => !a.name.includes(word))
        .flatMap((word) => [word.toUpperCase(), ...(word === 'Ei' ? [] : [`${word}hof`])])
        .map((brand) => ({ brand, title: a.name }));
    });
    const sure = titles.filter((t) => matchOffer({ ...t, source: 'auto' }, ctx).status === 'certain');
    expect(sure).toEqual([]);
  });

  it('in the hints of the reader', () => {
    const animals: Hint[] = ['beef', 'veal', 'pork', 'lamb', 'chicken', 'turkey', 'duck', 'goose', 'game'];
    const states: Hint[] = ['marinated', 'seasoned', 'breaded', 'vegan', 'refined', 'belly', 'assorted'];
    // what these foods are of anyway
    const of: Record<string, RegExp> = {
      beef: /beef|mixed-mince/,
      pork: /pork|mixed-mince|bacon|ham-cooked|salami|wiener|bratwurst|kassler/,
      lamb: /lamb/,
      chicken: /chicken|egg/,
      turkey: /turkey/,
      seasoned: /bratwurst|chicken-breast-sliced|gherkins|red-cabbage|sauerkraut/,
      marinated: /gherkins/,
    };
    const titles = forms.flatMap((a) =>
      [...animals, ...states]
        .filter((hint) => !of[hint]?.test(a.entry.id))
        .map((hint) => ({ title: a.name, hints: [hint] })),
    );
    const sure = titles.filter((t) => matchOffer({ ...t, source: 'auto' }, ctx).status === 'certain');
    expect(sure).toEqual([]);
  });

  it('in the pack text', () => {
    // in turn: every fourth word beside each food, every third in the full run
    const step = EVERY ? 1 : 5 - TURNS;
    const titles = forms.flatMap((a, i) =>
      [...DISHES, ...STATE, ...FLAVOUR]
        .filter((other, j) => (i + j) % step === 0 && !own(a.entry, other))
        .map((other): [string, string[], string] => [a.name, [a.entry.id], `${other}, 500 g`]),
    );
    expect(wrong(titles)).toEqual([]);
  });

  /** Words that nobody has listed, the same in every run: letters by a fixed recipe. */
  const invented = (() => {
    const letters = 'abcdefghijklmnopqrstuvwxyzäöüß';
    let seed = 20270102;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    return (count: number) =>
      Array.from({ length: count }, () =>
        Array.from({ length: 6 + next(9) }, () => letters[next(letters.length)]).join(''),
      );
  })();

  it('an invented word in each of the four inputs', () => {
    const each = runs(5);
    const sure = forms.flatMap(({ name }) =>
      invented(each).flatMap((word, i) =>
        [
          { title: places2(joined(name, capital(word)), i)[0]! },
          { title: `${word.toUpperCase()} ${name}` },
          { title: name, brand: word },
          { title: name, brand: `Herta ${word}` },
          { title: name, packText: `${word}, 500 g` },
          { title: name, packText: `je 500 g ${word}` },
          { title: name, hints: [word as Hint] },
        ]
          .filter((offer) => matchOffer({ ...offer, source: 'auto' }, ctx).status === 'certain')
          .map((offer) => JSON.stringify(offer)),
      ),
    );
    expect(sure).toEqual([]);
  });
});
