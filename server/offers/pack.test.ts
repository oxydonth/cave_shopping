import { describe, expect, it } from 'vitest';
import { parseBase, parsePack, resolvePack, type Pack } from './pack.ts';

const g = (amount: number, loose = false): Pack => ({ amount, unit: 'g', loose });
const ml = (amount: number): Pack => ({ amount, unit: 'ml', loose: false });
const pieces = (amount: number): Pack => ({ amount, unit: 'piece', loose: false });

describe('parsePack', () => {
  it.each<[string, Pack | null]>([
    ['je kg', g(1000, true)],
    ['kg-Preis', g(1000, true)],
    ['je 100 g', g(100, true)],
    ['100 g', g(100)],
    ['je 100-g-Packg.', g(100)],
    ['z. B. 500 g', g(500, true)],
    ['z. B. 1.000 g', g(1000, true)],
    ['z.B. 1 kg', g(1000, true)],
    ['z. B. 1.000', null],
    ['je 1-kg-Netz', g(1000)],
    ['250-g-Schale', g(250)],
    ['1,5-kg-Beutel', g(1500)],
    ['1.5-kg-Beutel', g(1500)],
    ['1.000-g-Packung', g(1000)],
    ['1.250-kg-Packg.', g(1250)],
    ['je 0,5-l-Fl.', ml(500)],
    ['1.062-ml-Glas', ml(1062)],
    ['9.9-ml-Glas', ml(10)],
    ['75-cl-Fl.', ml(750)],
    ['4 x 125-g-Packg.', g(500)],
    ['je Ka. 20 x 0,5-l-Fl.', ml(10000)],
    ['je 4 St. = 500-g-Packg.', g(500)],
    ['150 - 180-g-Packg.', g(150)],
    ['je 500-g-Becher oder 2 x 200 g', g(500)],
    ['6er-Packung', pieces(6)],
    ['je 10-St.-Packg.', pieces(10)],
    ['6 - 8 St.', pieces(6)],
    ['2 Paar', pieces(4)],
    ['8 - 16-St.-Packg.', pieces(8)],
    ['Paar', pieces(2)],
    ['Stück', pieces(1)],
    ['je Stück', pieces(1)],
    ['je', null],
    ['je Packg.', null],
    ['Becher', null],
    ['je 3-teilig', null],
    ['Bund', null],
    ['Stück/Packung', null],
    ['0-g-Packung', null],
    ['', null],
  ])('reads %j', (text, expected) => expect(parsePack(text)).toEqual(expected));
});

describe('parseBase', () => {
  it('reads one price, a range and a drained weight', () => {
    expect(parseBase('(1 kg = 5.98)')).toEqual({ unit: 'g', low: 5.98, high: 5.98 });
    expect(parseBase('(1 l = 1.20 - 1.60)')).toEqual({ unit: 'ml', low: 1.2, high: 1.6 });
    expect(parseBase('Abtropfgewicht 350 g (1 kg = 8,55)')).toEqual({ unit: 'g', low: 8.55, high: 8.55 });
  });

  it.each(['(pro Anwendung = 0.15)', '(1 kg = 0.00)', '(11 kg = 2.00)', '(1 kg = 3 - 2)', ''])(
    'gives nothing for %j',
    (text) => expect(parseBase(text)).toBeNull(),
  );
});

describe('resolvePack', () => {
  const per = (unit: 'g' | 'ml', low: number, high = low) => ({ unit, low, high });
  const resolve = (text: string, priceCents: number, base = per('g', 5), packCount = 1) =>
    resolvePack({ text, priceCents, packCount, base });

  it('keeps a pack that agrees with the base price within 3%', () => {
    expect(resolve('500-g-Packg.', 250)).toEqual({ pack: g(500), compared: true, agreed: true });
    expect(resolve('500-g-Packg.', 257).agreed).toBe(true);
    expect(resolve('500-g-Packg.', 243).agreed).toBe(true);
    expect(resolve('500-g-Packg.', 259)).toEqual({ pack: null, compared: true, agreed: false });
    expect(resolve('500-g-Packg.', 242)).toEqual({ pack: null, compared: true, agreed: false });
  });

  it('counts all packs of a deal', () => {
    expect(resolve('250-ml-Fl.', 400, per('ml', 4), 4).agreed).toBe(true);
    expect(resolve('250-ml-Fl.', 400, per('ml', 4), 3)).toEqual({
      pack: null,
      compared: true,
      agreed: false,
    });
  });

  it('works out a plain Packung or Becher from the highest base price', () => {
    expect(resolve('je Packg.', 199, per('g', 4, 8))).toEqual({
      pack: g(250),
      compared: false,
      agreed: false,
    });
    expect(resolve('Becher', 300, per('g', 6), 2).pack).toEqual(g(250));
    // under 50 g to the gram, under 20 g not at all
    expect(resolve('Packung', 31, per('g', 10)).pack).toEqual(g(31));
    expect(resolve('Packung', 48, per('g', 10)).pack).toEqual(g(48));
    expect(resolve('Packung', 20, per('g', 10)).pack).toEqual(g(20));
    expect(resolve('Packung', 19, per('g', 10)).pack).toBeNull();
    expect(resolve('Packung', 3, per('g', 10)).pack).toBeNull();
    expect(resolve('Packung', 53, per('g', 10)).pack).toEqual(g(55));
    expect(resolvePack({ text: 'Becher', priceCents: 99, packCount: 1, base: null }).pack).toBeNull();
    expect(resolve('je Netz', 199).pack).toBeNull();
  });

  it('takes "z. B. 1.000" only when the price per kilogram confirms grams', () => {
    expect(resolve('z. B. 1.000', 500)).toEqual({ pack: g(1000, true), compared: true, agreed: true });
    expect(resolve('z. B. 1.000', 900).pack).toBeNull();
    expect(resolvePack({ text: 'z. B. 1.000', priceCents: 500, packCount: 1, base: null }).pack).toBeNull();
    expect(resolve('z. B. 1.000', 500, per('ml', 5)).pack).toBeNull();
  });

  it('uses the drained weight', () => {
    const source = { text: '425-g-Dose', priceCents: 115, packCount: 1, base: per('g', 5) };
    expect(resolvePack(source).pack).toBeNull();
    expect(resolvePack({ ...source, drainedGrams: 230 })).toEqual({
      pack: g(230),
      compared: true,
      agreed: true,
    });
  });

  it('does not compare pieces or different units', () => {
    expect(resolve('6er-Packung', 199)).toEqual({ pack: pieces(6), compared: false, agreed: false });
    expect(resolve('250-ml-Flasche', 199)).toEqual({ pack: ml(250), compared: false, agreed: false });
  });

  it.each([
    '250-g-Glas',
    'je 425-g-Dose',
    '250-ml-Glas',
    '2 x 200-g-Gläser',
    '330-ml-Getränkedose',
    '4 x 0,25-l-Dosen',
    '400-g-Konservendose',
    'je 185-g-Dose/Tube',
    '6er-Glas',
  ])('gives %j no pack without a comparable base price', (text) => {
    expect(resolvePack({ text, priceCents: 199, packCount: 1, base: null }).pack).toBeNull();
    // a price per kilogram says nothing about millilitres or pieces
    if (!/[\d-]g-/.test(text)) expect(resolve(text, 199).pack).toBeNull();
  });

  it('gives a jar or tin its pack where the base price agrees', () => {
    expect(resolve('250-g-Glas', 125).pack).toEqual(g(250));
    expect(resolve('250-ml-Dose', 100, per('ml', 4)).pack).toEqual(ml(250));
    const drained = { text: '425-ml-Dose', priceCents: 115, packCount: 1, drainedGrams: 230 };
    expect(resolvePack({ ...drained, base: per('g', 5) }).pack).toEqual(g(230));
    expect(resolvePack({ ...drained, base: null }).pack).toBeNull();
  });
});
