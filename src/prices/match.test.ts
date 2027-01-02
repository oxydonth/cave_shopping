// All titles, brands and prices are invented.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import type { Ingredient, ProductText } from '../domain/types.ts';
import { lexicon } from './lexicon/index.ts';
import { classify, decisionKey, matchOffer, titleKey } from './match.ts';
import { context } from './testing.ts';

const ctx = context();
const match = (title: string, more: Partial<ProductText> = {}) => matchOffer({ title, ...more }, ctx);
const sure = (title: string, more: Partial<ProductText> = {}) => {
  const m = match(title, more);
  return m.status === 'certain' ? m.ingredientIds.join(' ') : `${m.status} ${m.reason}`;
};

describe('what is certain', () => {
  it.each([
    ['Speisezwiebeln', 'onion'],
    ['Rote Zwiebeln', 'red-onion'],
    ['Naturgut Bio Karotten 1 kg', 'carrot'],
    ['Speisekartoffeln vorwiegend festkochend', 'potato-waxy potato-floury'],
    ['Kartoffeln, mehligkochend', 'potato-floury'],
    ['Span. Rispentomaten', 'tomato'],
    ['Kirschtomaten 250 g', 'cherry-tomato'],
    ['Wassermelone', 'none unknown'],
    ['Rinderhackfleisch', 'beef-mince'],
    ['Hackfleisch gemischt', 'mixed-mince'],
    ['Gemischtes Hackfleisch vom Rind und Schwein', 'mixed-mince'],
    ['Rinder- und Schweinehackfleisch', 'mixed-mince'],
    ['Rindergulasch vom Jungbullen', 'beef-stewing'],
    ['Rinderrouladen', 'beef-roulade'],
    ['Schweine-Minutensteaks aus dem Lachs', 'pork-loin'],
    ['Schweinenackensteaks', 'pork-neck'],
    ['Lammhaxen', 'lamb-shank'],
    ['Hähnchen-Brustfilet', 'chicken-breast'],
    ['Hähnchen Geschnetzeltes', 'chicken-breast'],
    ['Ganzes Hähnchen', 'chicken-whole'],
    ['Putenbrust', 'turkey-breast'],
    ['Goldzwiebeln', 'onion'],
    ['Delikatess-Champignons', 'mushrooms'],
    ['Goldmais', 'sweetcorn-can'],
    ['Avocado', 'avocado'],
    ['Eisbergsalat', 'iceberg-lettuce'],
    ['Blattsalat', 'leaf-salad'],
    ['Skyr natur', 'skyr'],
    ['Körniger Frischkäse', 'cottage-cheese'],
    ['Alpen-Bergkäse', 'mountain-cheese'],
    ['Couscous', 'couscous'],
    ['Delikatess Salami', 'salami'],
    ['Schweinefilet', 'pork-tenderloin'],
    ['Schweine-Filetmedaillons', 'pork-tenderloin'],
    ['Puten-Medaillons', 'turkey-breast'],
    ['Nussbraten vom Schwein', 'pork-leg-roast'],
    ['Rinder-Hüftsteak', 'beef-rump'],
    ['Schweine-Minutensteaks', 'pork-loin'],
    ['Kasseler-Lachsbraten', 'kassler'],
    ['Kasseler Lachsbraten', 'kassler'],
    ['Fettarmer Joghurt', 'yoghurt-1-5'],
    ['Puten-Geschnetzeltes', 'turkey-breast'],
    ['Mini-Cherry-Rispentomaten', 'cherry-tomato'],
    ['Kasseler Nacken', 'kassler'],
    ['Räucherlachs', 'smoked-salmon'],
    ['Eier aus Freilandhaltung', 'egg'],
    ['Spaghetti, Penne, Fusilli', 'spaghetti short-pasta'],
    ['Nudeln: Spaghetti oder Penne', 'spaghetti short-pasta'],
    ['Passierte Tomaten', 'passata'],
    ['Gehackte Tomaten', 'chopped-tomatoes'],
    ['Tomatenmark', 'tomato-paste'],
    ['Rotkohl im Glas', 'red-cabbage-jar'],
    ['Suppen- und Speisezwiebeln', 'onion'],
    ['Griechischer Joghurt', 'greek-yoghurt'],
  ] as const)('%s → %s', (title, expected) => {
    expect(sure(title)).toBe(expected);
  });

  it('uses the words a shop’s description gave', () => {
    expect(sure('Gulasch', { hints: ['beef'] })).toBe('beef-stewing');
    expect(sure('Gulasch', { hints: ['beef', 'pork'] })).toBe('ask species');
    expect(sure('Kidneybohnen', { packText: 'Dose, Abtropfgewicht 255 g' })).toBe('kidney-beans-can');
    expect(sure('Blattspinat', { hints: ['frozen'] })).toBe('spinach-frozen');
  });
});

describe('what is never certain', () => {
  it.each([
    'Tomatenketchup',
    'Butterschinken',
    'Kartoffelsalat',
    'Nudelsalat mit Ei',
    'Fruchtjoghurt',
    'Joghurt Erdbeere',
    'Erdnussbutter Kekse',
    'Kräuterbutter',
    'Süßkartoffeln',
    'Apfelsaft',
    'Apfelkuchen',
    'Orangenlimonade',
    'Zwiebelmettwurst',
    'Knoblauchbaguette',
    'Paprikachips',
    'Pizza mit Salami',
    'Tomatensuppe',
    'Gulaschsuppe',
    'Hähnchenflügel',
    'Hähnchen Nuggets paniert',
    'Schweinelende',
    'Hüftsteak',
    'Schweinefilet mariniert',
    'Rumpsteak',
    'Milchreis',
    'Kasseler Aufschnitt',
    'Kasseler Nacken mit Knochen',
    'Hähnchen-Schenkel',
    'Schweine-Minutensteaks aus dem Schinken',
    'Kalbsgulasch',
    'Schweinegulasch',
    'Gulasch',
    'Hackfleisch vom Schwein',
    'Rindergulasch in Rotweinsauce',
    'Paprikagulasch',
    'Marinierte Hähnchenbrust',
    'Hähnchenbrustfilet mariniert',
    'Geräucherte Forelle',
    'Frischkäse mit Kräutern',
    'Joghurt mit Honig',
    'Milch Schokolade',
    'Buttermilch',
    'Kokosmilch',
    'Butterkäse',
    'Käseaufschnitt',
    'Butter Toast',
    'Zwiebeln oder Pastinaken',
    'Bohnen',
    'Linsensuppe',
    'Reiswaffeln',
    'Mandeln gebrannt',
    'Senfgurken',
    'Bier',
    'Katzenfutter Lachs',
    'Ananas in der Dose',
    'Champignons in der Dose',
    'Gemüsebrühe Würfel',
    'Obstkorb',
    'Mozzarella & Lachs',
    'Lachs, Spinat',
    'Salami, Rind',
    'Pizza: Salami',
    'Rindergulasch Dose',
    'Rindergulasch tafelfertig',
    'Delikatess Hähnchenbrust',
    'Hackfleisch gemischt Lamm',
    'Hackfleisch gemischt (Lamm)',
    'Rindergulasch, Filet',
    'Rindergulasch Lachs',
    'Zwiebeln Rotwein',
    'Couscous (enthält Nüsse)',
    'Basilikum getrocknet',
    'Hähnchenfilet, Hähnchen',
    'Linsen, Rote Linsen und Xylofon',
  ])('%s', (title) => {
    expect(match(title).status).not.toBe('certain');
  });

  it('a pack sold by the litre is no food that is weighed', () => {
    expect(sure('Tomaten', { pack: { amount: 1000, unit: 'ml', loose: false } })).toBe('none state');
  });

  it('a kind of several is asked about', () => {
    expect(sure('Joghurt 3,5%', { hints: ['assorted'] })).toBe('ask assorted');
  });

  it('a food in another state than any we have is not it', () => {
    expect(match('Möhren tiefgefroren').status).toBe('none');
    expect(match('Hähnchenbrustfilet tiefgefroren').status).toBe('ask');
  });

  it('a price far from the usual one is asked about', () => {
    const priced = context({ typical: { onion: 150 } });
    const offer = (priceCents: number) =>
      matchOffer({ title: 'Zwiebeln', priceCents, pack: { amount: 1000, unit: 'g', loose: false } }, priced);
    expect(offer(149).status).toBe('certain');
    expect(offer(900).reason).toBe('price');
    expect(offer(20).reason).toBe('price');
  });
});

// one example for each thing `judge` refuses: only it stands against the certain
describe('what alone makes a match uncertain', () => {
  it.each<[string, string, Partial<ProductText>]>([
    ['another food', 'Rindergulasch', { packText: 'Lauch' }],
    ['an unknown word', 'Rindergulasch', { packText: 'Xylofon' }],
    ['an allergen', 'Mozzarella', { packText: 'Nüsse' }],
    ['a dish', 'Rindergulasch', { packText: 'Suppe' }],
    ['a state', 'Rindergulasch', { packText: 'mariniert' }],
    ['a state the reader saw', 'Rindergulasch', { hints: ['marinated'] }],
    ['a second animal', 'Salami', { packText: 'Pute' }],
    ['an animal the reader saw', 'Salami', { hints: ['turkey'] }],
    ['an animal as brand', 'Rindergulasch', { brand: 'KANINCHEN' }],
    ['an animal inside a brand', 'Rindergulasch', { brand: 'Pferdehof' }],
    ['an exotic animal', 'Mozzarella', { packText: 'Ziege' }],
    ['an allergen as brand', 'Mozzarella', { brand: 'NUSS' }],
    ['a food as brand', 'Rindergulasch', { brand: 'Zwiebelhof' }],
    ['a dish as brand', 'Rindergulasch', { brand: 'PIZZA' }],
    ['half of something else', 'Mischhackfleisch Lamm', {}],
    ['halves', 'Hackfleisch halb Lamm', {}],
    ['lactose-free beside the ordinary', 'Butter laktosefrei und Butter', {}],
    ['one version or another', 'Vollmilch oder laktosefrei', {}],
    ['two fat contents', 'Gouda 30% 45%', {}],
    ['a version in the pack text alone', 'Butter', { packText: 'laktosefrei' }],
    ['a choice in the pack text', 'Vollmilch laktosefrei', { packText: 'oder klassisch' }],
    ['a choice after a colon', 'Hackfleisch: Rind oder Schwein', {}],
    ['a ratio', 'Hackfleisch 50/50 Lamm', {}],
    ['a ratio with a colon', 'Hackfleisch 50:50', {}],
    ['a share of an animal', 'Hackfleisch, 50 % Lamm', {}],
    ['a sign between two', 'Butter + Butter', {}],
    ['"und" outside a listed phrase', 'Butter und Butter', {}],
    ['"mit" outside a listed phrase', 'Butter', { packText: 'mit Salz' }],
    ['"versch."', 'Butter', { packText: 'versch. Größen' }],
    ['"je nach"', 'Butter', { packText: 'je nach Angebot' }],
    ['a picture of something else', 'Mozzarella 🐟', {}],
    ['a share of meat that is not called fat', 'Rinderhackfleisch 60 %', {}],
    ['a second one of the food', 'Vollmilch laktosefrei - Vollmilch', {}],
    [
      'a small pack of what is also sold sliced',
      'Putenbrust',
      { pack: { amount: 150, unit: 'g', loose: false } },
    ],
    ['a version listed beside the food', 'Vollmilch, laktosefrei', {}],
    ['a brand outside its foods', 'Mozzarella', { brand: 'Food for Future' }],
    ['a brand outside its foods, in the title', 'RAMA Butter', {}],
    ['a pastry by the name of a pasta', 'Frische Hörnchen', {}],
    ['a nut roast by the name of a pork roast', 'Nussbraten', {}],
    ['any part of a chicken', 'Hähnchen', {}],
    ['pickles by the name of cucumbers', 'Gurken', {}],
    ['a brand the household has only seen', 'Butter', { brand: 'Musterhof' }],
    ['a brand that is not known', 'Butter', { brand: 'GEFLÜGEL' }],
    ['another brand that is not known', 'Butter', { brand: 'VEGGIE' }],
    ['a known brand with more beside it', 'Butter', { brand: 'Herta Pony' }],
    ['a random word', 'Butter', { packText: 'qzvxk' }],
    ['frozen raw meat', 'Rindergulasch tiefgefroren', {}],
    ['frozen raw meat in the pack text', 'Rindergulasch', { packText: 'tiefgefroren' }],
    ['frozen raw meat by a hint', 'Rindergulasch', { hints: ['frozen'] }],
    ['one of two meats for mixed mince', 'Rinderhackfleisch, Rind und Schwein', {}],
  ])('%s', (_, title, more) => {
    expect(match(title, more).status).not.toBe('certain');
  });

  it.each(['Rindergulasch', 'Mozzarella', 'Salami', 'Butter'])('%s alone is certain', (title) => {
    expect(match(title).status).toBe('certain');
  });

  it.each<[string, Partial<ProductText>]>([
    ['Kochschinken', { brand: 'HERTA' }],
    ['Nudeln: Hörnchen', {}],
    ['Nussbraten', { packText: 'vom Schwein' }],
    ['Rinderhackfleisch', { packText: '20 % Fett' }],
    ['Hackfleisch', { packText: 'vom Rind und Schwein' }],
    ['Rinder- und Schweinehackfleisch', {}],
    ['Suppen- und Speisezwiebeln', {}],
    ['Nudeln: Spaghetti oder Penne', {}],
    ['Rindergulasch', { packText: 'zum Schmoren, je 500-g-Packung' }],
  ])('%s with a known brand or a listed phrase is certain', (title, more) => {
    expect(match(title, more).status).toBe('certain');
  });

  it('gives every word of the four inputs a class', () => {
    const found = { status: 'certain', ids: ['beef-stewing'], reason: 'rule', suggest: [] } as const;
    const words = classify(
      { brand: 'Mühlenhof', title: 'Rinder-Gulasch mariniert', packText: 'je 500-g-Packung (Lamm)' },
      { ...found, ids: [...found.ids], suggest: [], used: ['rindergulasch'] },
      ctx,
    );
    expect(words.map((w) => `${w.from} ${w.text} ${w.kind}`)).toEqual([
      'brand mühlenhof brand',
      'title rindergulasch food',
      'title mariniert unknown',
      'packText je harmless',
      'packText g number',
      'packText packung harmless',
      'packText lamm unknown',
    ]);
  });
});

describe('what stands in the pack text', () => {
  it.each([
    ['Mozzarella', '(mit Lachs)'],
    ['Couscous', '500 g (enthält Nüsse)'],
    ['Hackfleisch gemischt', '(Lamm)'],
  ])('%s %s', (title, packText) => {
    expect(match(title, { packText }).status).not.toBe('certain');
  });
});

describe('what is not asked about', () => {
  it.each([
    'Fruchtsecco Granatapfel',
    'Dessert-Ei',
    'Orangen Spritz',
    'Zitronenlimonade',
    'Dino Nuggets',
    'mit Butter',
  ])('%s', (title) => {
    expect(match(title).status).toBe('none');
  });
  it('nor a word that only ends like a food, without a weight', () => {
    const unsized = (title: string, packText: string) =>
      match(title, { source: 'auto', pack: null, packText });
    expect(unsized('Knallerbsen', 'je Packung').status).toBe('none');
    expect(unsized('Bunte Knallerbsen', 'je Packung').status).toBe('none');
    expect(unsized('Faire Milch', 'je 1 I').status).toBe('ask');
    expect(
      match('Partygarnelen', { source: 'auto', pack: { amount: 100, unit: 'g', loose: false } }).status,
    ).toBe('ask');
  });
});

describe('fat content', () => {
  const of = (title: string, fatPercent?: number) =>
    sure(title, fatPercent === undefined ? {} : { fatPercent });
  it.each([
    [1.4, 'none unknown'],
    [1.5, 'milk-1-5'],
    [1.8, 'milk-1-5'],
    [1.9, 'none unknown'],
    [3.4, 'none unknown'],
    [3.5, 'milk-3-5'],
    [3.8, 'milk-3-5'],
    [3.9, 'none unknown'],
  ])('milk with %s %%', (fat, expected) => {
    expect(of('Frische Milch', fat)).toBe(expected);
  });
  it.each([
    [1.5, 'yoghurt-1-5'],
    [3.8, 'yoghurt-3-5'],
    [8.9, 'none unknown'],
    [9, 'greek-yoghurt'],
    [11, 'greek-yoghurt'],
    [11.1, 'none unknown'],
  ])('yoghurt with %s %%', (fat, expected) => {
    expect(of('Naturjoghurt', fat)).toBe(expected);
  });
  it('reads it from the title or the name', () => {
    expect(of('Milprima Vollmilch')).toBe('milk-3-5');
    expect(of('Fettarme Milch')).toBe('milk-1-5');
    expect(of('Joghurt 3,5 % Fett')).toBe('yoghurt-3-5');
    expect(of('Magerquark')).toBe('quark-low-fat');
    expect(of('Speisequark 20 % Fett i. Tr.')).not.toBe('quark-low-fat');
    expect(of('Gouda 48 % Fett i. Tr.')).toBe('gouda');
  });
  it('asks where none is stated', () => {
    const m = match('Frische Milch');
    expect(m.status).toBe('ask');
    expect(m.fatUnknown).toBe(true);
    expect(m.suggested).toEqual(['milk-1-5', 'milk-3-5']);
  });
  it('a lactose-free product is a food of its own', () => {
    expect(of('Laktosefreie Vollmilch')).toBe('milk-3-5-lactose-free');
    expect(of('Butter laktosefrei')).toBe('butter-lactose-free');
    expect(of('Gouda laktosefrei')).toBe('gouda');
    expect(of('Vollmilch, auch laktosefrei')).toBe('milk-3-5');
  });
});

describe('answers', () => {
  const offer: ProductText = { chain: 'test', title: 'Musterhof Zaubertopf 400 g' };
  const answered = context({
    decisions: [
      [
        decisionKey('test', titleKey(offer)),
        { verdict: 'is', ingredientIds: ['sauerkraut'], centsPerKg: null },
      ],
    ],
  });
  it('stay with the product whatever the size and origin', () => {
    const again = matchOffer({ ...offer, title: 'Musterhof Zaubertopf XXL 800 g' }, answered);
    expect(again.reason).toBe('decision');
    expect(again.ingredientIds).toEqual(['sauerkraut']);
    expect(matchOffer({ ...offer, title: 'Bio Zaubertopf' }, answered).reason).not.toBe('decision');
    expect(matchOffer({ ...offer, chain: 'other' }, answered).reason).not.toBe('decision');
  });
  it('hold for the very pack text, but not for its numbers', () => {
    const beef = { title: 'Hackfleisch', packText: 'vom Rind, je 500 g (1 kg = 7.98)' };
    expect(titleKey({ ...beef, packText: 'vom Rind, je 800 g (1 kg = 9.10)' })).toBe(titleKey(beef));
    for (const other of [
      { ...beef, packText: 'vom Lamm, je 500 g' },
      { title: 'Hackfleisch' },
      { ...beef, brand: 'Musterhof' },
      { ...beef, fatPercent: 20 },
      { ...beef, title: 'Bio Hackfleisch' },
    ])
      expect(titleKey(other)).not.toBe(titleKey(beef));
  });
  it('tell apart what the shop’s description tells apart', () => {
    expect(titleKey({ title: 'Gulasch', hints: ['beef'] })).not.toBe(
      titleKey({ title: 'Gulasch', hints: ['pork'] }),
    );
  });
});

describe('a household’s own food', () => {
  const own: Ingredient = {
    ...ingredients.get('jam')!,
    id: '00000000-0000-4000-8000-000000000001',
    name: { de: 'Haselnussaufstrich', en: 'Hazelnut spread' },
  };
  const withOwn = context({ own: [own] });
  it('is asked about, never taken by rule', () => {
    const m = matchOffer({ title: 'Musterhof Haselnussaufstrich' }, withOwn);
    expect(m.status).toBe('ask');
    expect(m.reason).toBe('own');
    expect(m.suggested[0]).toBe(own.id);
  });
});

describe('typed offers', () => {
  const typed = (title: string) => match(title, { source: 'manual' });
  it('are certain by the name or another name of a food', () => {
    expect(typed('Möhre').ingredientIds).toEqual(['carrot']);
    expect(typed('piaz ghermez').ingredientIds).toEqual(['red-onion']);
  });
  it('are asked about where the word means several foods or none', () => {
    expect(typed('Dill').reason).toBe('shared');
    expect(typed('Speisequark').status).toBe('ask');
    expect(typed('Zaubertopf').reason).toBe('manual');
  });
  it('a title alone never throws', () => {
    for (const title of ['', '   ', '()', '%%%', 'mit', ', , oder', '100 g', 'Bio', '-'])
      expect(() => matchOffer({ title }, ctx)).not.toThrow();
  });
});

describe('every food can be reached', () => {
  const ids = [...ingredients.keys()];
  it('has an entry', () => {
    const found = new Set(lexicon.map((e) => e.id));
    expect(ids.filter((id) => !found.has(id))).toEqual([]);
    expect([...found].filter((id) => !ingredients.has(id))).toEqual([]);
  });
  it('is certain or suggested by one of its own words', () => {
    const missed = ids.filter((id) =>
      lexicon
        .filter((e) => e.id === id)
        .every((e) => {
          const titles = [...e.heads, ...(e.phrases ?? [])].map((word) =>
            [...(e.needs ?? []).slice(0, 1), word].join(' '),
          );
          return !titles.some((title) => {
            const m = match(title, { source: 'manual' });
            return m.ingredientIds.includes(id) || m.suggested.includes(id);
          });
        }),
    );
    expect(missed).toEqual([]);
  });
});
