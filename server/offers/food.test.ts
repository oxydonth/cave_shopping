import { describe, expect, it } from 'vitest';
import { isFood, type FoodItem } from './food.ts';

const item = (title: string, packText = '', base: FoodItem['base'] = null): FoodItem => ({
  title,
  packText,
  base,
});
const perKilo = { unit: 'g', low: 5, high: 5 } as const;

describe('isFood at Kaufland', () => {
  const food = (sections: string[], it: FoodItem = item('Testware')) => isFood('kaufland', sections, it);

  it.each(['01_Fleisch', '01a_Frischer_Fisch', '02_Obst', '05_Feinkost', '08_Getraenke'])(
    'takes section %s',
    (section) => expect(food([section])).toBe(true),
  );

  it.each(['09_Drogerie', '10_Elektro', '11_Heim', '12_Bekleidung', '227_Feuerwerk', '756_Silvester_NF'])(
    'leaves section %s, even with a weight',
    (section) => expect(food([section], item('Testware', 'je 500-g-Packg.', perKilo))).toBe(false),
  );

  it('keeps a cucumber that stands only in a promotion section', () => {
    expect(food(['135_Knueller'], item('Salatgurke', 'je Stück'))).toBe(true);
  });

  it.each<[string, FoodItem]>([
    ['a weight', item('Testware', 'je 400-g-Glas')],
    ['a volume', item('Testware', 'je 1-l-Fl.')],
    ['a base price', item('Testware', 'je', perKilo)],
  ])('keeps a promotion offer with %s', (_, offer) => expect(food(['Vorwerbung'], offer)).toBe(true));

  it('leaves a promotion offer without a measure', () => {
    expect(food(['Vorwerbung'], item('Testware', 'je 3-teilig'))).toBe(false);
    expect(food(['Vorwerbung'], item('Testware', 'je 6-St.-Packg.'))).toBe(false);
  });

  it('lets a food section win over a promotion or non-food section', () => {
    expect(food(['756_Silvester_NF', '07_Suessware'])).toBe(true);
  });
});

describe('isFood at Aldi Nord', () => {
  it.each([
    'Frische-Aktion: Obst & Gemüse',
    'Frische-Aktion: Fleisch, Fisch & Gebäck',
    'Wochen-Angebote',
    'Wochenend-Angebote',
    'Gekühlte & tiefgekühlte Produkte',
    'Haltbare Produkte',
    'Snacks & Süßes',
    'Getränke',
  ])('takes section %j', (title) => expect(isFood('aldi-nord', [title], item('Testware'))).toBe(true));

  it('needs a price per kg or litre in any other section', () => {
    expect(isFood('aldi-nord', ['Neue Aktion'], item('Testware'))).toBe(false);
    expect(isFood('aldi-nord', ['Neue Aktion'], item('Testware', '200-g-Becher', perKilo))).toBe(true);
    expect(isFood('aldi-nord', ['Küche'], item('Reiskocher', 'Stück'))).toBe(false);
  });
});

describe('the word list', () => {
  it.each([
    'Testland WC-Reiniger',
    'Color-Waschmittel',
    'Duschgel Frisch',
    'Deo Roller',
    'Rasierklingen',
    'Katzensnacks',
    'Trockenfutter für Hunde',
    'Grünpflanze',
    'Tulpen',
    'Stumpenkerzen',
    'Grillkohle',
  ])('removes %j at both shops', (title) => {
    expect(isFood('kaufland', ['02_Obst'], item(title, '', perKilo))).toBe(false);
    expect(isFood('aldi-nord', ['Haltbare Produkte'], item(title, '', perKilo))).toBe(false);
  });

  it.each([
    'Rosenkohl',
    'Blumenkohl',
    'Sonnenblumenöl',
    'Pflanzencreme',
    'Katzenzungen',
    'Video-Snack',
    'Holzofen-Pinsa',
    'Küchenkräuter im Topf',
  ])('keeps %j', (title) => expect(isFood('kaufland', ['02_Obst'], item(title))).toBe(true));
});
