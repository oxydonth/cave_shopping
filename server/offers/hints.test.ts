import { describe, expect, it } from 'vitest';
import { findHints, HINTS, readFat, type Hint } from './hints.ts';

const hints = (text: string) => findHints([text]);

describe('findHints', () => {
  it.each(Object.entries(HINTS) as [Hint, readonly string[]][])(
    'finds %s by each of its entries',
    (id, list) => {
      for (const entry of list) expect(hints(`Testware ${entry.replace('$', '')}, gekühlt`)).toContain(id);
    },
  );

  it.each<[string, Hint[]]>([
    ['Schweinelachse vom Jungschwein', ['pork']],
    ['Rindergulasch aus der Schulter', ['beef', 'shoulder']],
    ['Braten vom Jungbullen, ohne Knochen', ['beef', 'boneless']],
    ['Keule ohne Haut und ohne Knochen', ['boneless', 'leg']],
    ['Schweine- oder Rinderbraten', ['beef', 'pork']],
    ['Wildschwein', ['game']],
    ['vorwiegend festkochend', ['mainlyWaxy']],
    ['Vorw. festkochend', ['mainlyWaxy']],
    ['festkochend', ['waxy']],
    ['mehligkochend', ['floury']],
    ['natur oder mariniert', ['marinated']],
    ['Spaghetti, Penne oder Fusilli, versch. Sorten', ['assorted', 'fusilli', 'penne', 'spaghetti']],
    ['Thunfisch im eigenen Saft', ['ownJuice']],
    ['Früchte, gezuckert', ['sugared']],
  ])('reads %j', (text, expected) => expect(hints(text)).toEqual(expected));

  it.each([
    'ohne Zuckerzusatz',
    'nicht mariniert',
    'un- gewürzt',
    'ungeschält, ungesüßt',
    'mit Zuckerschoten',
    'Käse, Rinde zum Verzehr geeignet',
    'mit Hühnerei',
    'Wildlachs, wild gefangen',
    'Rohrzucker und Rohmilch',
    'Ochsenherztomaten, Beefsteaktomaten',
    'ganz frisch',
  ])('gives nothing for %j', (text) => expect(hints(text)).toEqual([]));

  it('reads all texts, without repeats, and no phrase across two of them', () => {
    expect(findHints(['vom Schwein', 'Schweinenacken', 'Nacken'])).toEqual(['neck', 'pork']);
    expect(findHints(['vorwiegend', 'festkochend'])).toEqual(['waxy']);
    expect(findHints([])).toEqual([]);
  });
});

describe('readFat', () => {
  const fat = (...texts: string[]) => readFat('Testware', texts);

  it.each<[string, number]>([
    ['3,5 % Fett', 3.5],
    ['3.5%Fett', 3.5],
    ['nur 5 % Fett, zum Braten', 5],
    ['mind. 3,5 % Fett', 3.5],
    ['1,8 % Fettgehalt', 1.8],
    ['gezuckert, 8,5 % Fett', 8.5],
    ['0,1 % Fett', 0.1],
    ['10 % Fett im Milchanteil', 10],
    ['3,5 % Fett, 5 % Frucht', 3.5],
    ['45 % Fett i. Tr., im Joghurtbett 10 % Fett', 10],
    ['Sorten:\n\n * Natur, 2 % Fett\n * Kräuter, 2 % Fett', 2],
  ])('reads %j', (text, value) => expect(fat(text)).toBe(value));

  it.each([
    '45 % Fett i. Tr.',
    '45% Fett i.Tr.',
    '50 % Fett in Tr.',
    '30 % Fett in der Trockenmasse',
    '30 % weniger Fett',
    '7 - 31 % Fett',
    '7–31 % Fett',
    '7 bis 31 % Fett',
    '1,5 oder 3,5 % Fett',
    '1,5 % oder 3,5 % Fett',
    'max. 1 % Fett',
    'Max. 1 % Fett',
    'weniger als 1 % Fett',
    'Fruchtjoghurt 3,8 %, oder Rahmjoghurt 10 % Fett',
    'Sorten:\n\n * Kräuter\n * Natur\n * leicht, 7 % Fett',
    'Sorten:\n\n * 1,5 % Fett\n * 3,5 % Fett',
    '0 % Fett',
    '350 % Fett',
    'Vollmilch, fettarm',
  ])('gives nothing for %j', (text) => expect(fat(text)).toBeUndefined());

  it('gives nothing for two different values in two texts', () => {
    expect(fat('1,5 % Fett', '3,5 % Fett')).toBeUndefined();
    expect(fat('3,5 % Fett', '3,5 % Fett')).toBe(3.5);
    expect(readFat('Milch 1,5%', ['3,5 % Fett'])).toBeUndefined();
  });

  it.each<[string, number]>([
    ['Milch 3,5%', 3.5],
    ['H-Milch 1,5 %', 1.5],
    ['Rahmjoghurt 10%', 10],
    ['Kefir 1,5 %', 1.5],
    ['Schlagsahne 30 %', 30],
  ])('takes the title %j', (title, value) => expect(readFat(title, [])).toBe(value));

  it.each([
    'Speisequark 40%',
    'Sahne-Käse 60 %',
    'Sahnejoghurt-Quark 20%',
    'Vollmilchschokolade 32 %',
    'Schoko-Sahne 30 %',
    'Joghurt 1,5 oder 3,5%',
    'Joghurt -20%',
    'Milch 45% i. Tr.',
    'Saft 100 %',
  ])('does not take the title %j', (title) => expect(readFat(title, [])).toBeUndefined());

  it('does not fall back on the title when a text states fat that is not usable', () => {
    expect(readFat('Sahne 30%', ['45 % Fett i. Tr.'])).toBeUndefined();
  });
});
