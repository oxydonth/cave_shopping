// Random spellings with a known true size: each reading is right, or null.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseBase, parsePack } from './pack.ts';

const UNITS = [
  { written: ['g'], unit: 'g', factor: 1, amounts: [5, 40, 125, 150, 500, 750, 1000, 1500] },
  { written: ['kg'], unit: 'g', factor: 1000, amounts: [1, 1.5, 2, 2.5, 5] },
  { written: ['ml'], unit: 'ml', factor: 1, amounts: [20, 200, 330, 500, 1000, 1500] },
  { written: ['cl'], unit: 'ml', factor: 10, amounts: [2, 33, 75] },
  { written: ['l', 'L', 'Liter'], unit: 'ml', factor: 1000, amounts: [0.33, 0.5, 0.75, 1, 1.25, 5] },
] as const;

const space = fc.constantFrom('', ' ', '-', '\u00a0', '\u202f');
const dash = fc.constantFrom('-', ' - ', '–', ' – ', '—', ' bis ', '/', ' / ', '‑', ' to ', ' ~ ', '-ca. ');
const container = fc.constantFrom(
  ...['', '-Packg.', ' Packung', '-Fl.', '-PET-Fl.', '-Dose', '-Becher', ' Flaschen', ' Dosen', '-Beutel'],
  ...[' Fl./Dose', ' je', ' x 2', ' + 20 g gratis', ' gratis', ' mehr', ' pro Stück'],
);

const written = (amount: number) =>
  fc.constantFrom(
    String(amount),
    String(amount).replace('.', ','),
    ...(amount >= 1000
      ? [`${amount / 1000 >= 1 ? Math.floor(amount / 1000) : ''}.${String(amount % 1000).padStart(3, '0')}`]
      : []),
    ...(amount >= 1000 ? [`${Math.floor(amount / 1000)} ${String(amount % 1000).padStart(3, '0')}`] : []),
    ...(amount === 0.5 ? ['1/2', '½'] : []),
  );

// what stands before the size, and how many packs of that size it means
const before = fc
  .integer({ min: 2, max: 24 })
  .chain((n) =>
    fc.constantFrom<[string, number]>(
      ['', 1],
      ['je ', 1],
      [`${n} x `, n],
      [`${n}x`, n],
      [`je ${n} × `, n],
      [`${n} * `, n],
      [`je Ka. ${n} x `, n],
      [`je Packg. = ${n} x `, n],
      [`${n} St. = `, 1],
      [`${n}er-Pack à `, n],
      [`${n} Flaschen à `, n],
      [`${n} Becher je `, n],
      [`${n} mal `, n],
      [`2 x ${n} x `, 2 * n],
      [`${n} + 1 x `, n + 1],
    ),
  );

const measure = fc.constantFrom(...UNITS).chain((u) =>
  fc
    .record({
      prefix: before,
      amount: fc.constantFrom<number>(...u.amounts),
      unit: fc.constantFrom<string>(...u.written),
      larger: fc.option(fc.constantFrom(1.5, 2), { nil: undefined }),
      to: dash,
      gap: space,
      after: container,
    })
    .chain((s) =>
      fc.tuple(written(s.amount), written(s.amount * (s.larger ?? 1))).map(([first, second]) => ({
        text: `${s.prefix[0]}${first}${s.larger ? s.to + second : ''}${s.gap}${s.unit}${s.after}`,
        unit: u.unit,
        amount: Math.round(s.prefix[1] * s.amount * u.factor),
      })),
    ),
);

const counted = fc
  .record({
    times: fc.integer({ min: 1, max: 6 }),
    count: fc.integer({ min: 2, max: 30 }),
    larger: fc.option(fc.integer({ min: 1, max: 9 }), { nil: undefined }),
    to: dash,
    word: fc.constantFrom(['er-Packung', 1], ['-St.-Packg.', 1], [' Stück', 1], [' St.', 1], [' Paar', 2]),
    after: fc.constantFrom('', ' à 0,33 l', ' + 2 gratis', ' je 3'),
  })
  .map((s) => {
    const [word, each] = s.word as [string, number];
    const range = s.larger ? `${s.to}${s.count + s.larger}` : '';
    // with a measure behind it, the pieces are not what the pack is
    const amount = s.after ? null : s.times * s.count * each;
    return { text: `${s.times > 1 ? `${s.times} x ` : ''}${s.count}${range}${word}${s.after}`, amount };
  });

describe('random spellings', () => {
  it('give the true size or nothing', async () => {
    await fc.assert(
      fc.property(measure, ({ text, unit, amount }) => {
        const pack = parsePack(text);
        if (pack) expect([text, pack.amount, pack.unit]).toEqual([text, amount, unit]);
      }),
      { numRuns: 20_000, seed: 7 },
    );
  });

  it('give the true number of pieces or nothing', async () => {
    await fc.assert(
      fc.property(counted, ({ text, amount }) => {
        const pack = parsePack(text);
        if (pack) expect([text, pack.amount]).toEqual([text, amount]);
      }),
      { numRuns: 5_000, seed: 7 },
    );
  });

  it('give the true base price or nothing', async () => {
    const cents = fc.integer({ min: 10, max: 5000 });
    const price = (c: number) =>
      fc.constantFrom((c / 100).toFixed(2), (c / 100).toFixed(2).replace('.', ','));
    const base = fc
      .record({
        low: cents,
        more: fc.option(fc.integer({ min: 1, max: 900 }), { nil: undefined }),
        to: dash,
        unit: fc.constantFrom('kg', 'l'),
        gap: fc.constantFrom(' ', '\u00a0', '\u202f'),
        end: fc.constantFrom(')', ' €)', '', '*)', ' + 0.25 Pfand)', ' 9.99)'),
      })
      .chain((s) =>
        fc.tuple(price(s.low), price(s.low + (s.more ?? 0))).map(([first, second]) => ({
          text: `(1${s.gap}${s.unit}${s.gap}=${s.gap}${first}${s.more ? s.to + second : ''}${s.end}`,
          low: s.low / 100,
          high: (s.low + (s.more ?? 0)) / 100,
        })),
      );
    await fc.assert(
      fc.property(base, ({ text, low, high }) => {
        const read = parseBase(text);
        if (read) expect([text, read.low, read.high]).toEqual([text, low, high]);
      }),
      { numRuns: 5_000, seed: 7 },
    );
  });

  // "nothing" must not be the answer to everything
  it.each<[string, number]>([
    ['150–180-g-Packg.', 150],
    ['150 — 180 g', 150],
    ['150 bis 180 g', 150],
    ['500/750-g-Packg.', 500],
    ['0,25/0,33-l-Dose', 250],
    ['6 × 0,33 l', 1980],
    ['4\u00a0x\u00a0125\u00a0g', 500],
    ['je 3 x 100-200-g-Becher', 300],
  ])('still read %j', (text, amount) => expect(parsePack(text)?.amount).toBe(amount));

  it.each([
    '6er-Pack à 0,33 l',
    '24 Flaschen à 0,5 l',
    '4 Becher je 125 g',
    '2 x 4 x 125 g',
    '1/2 l',
    '1 500 g',
    '150–ca. 180 g',
    '180-150 g',
    '150 g - 180 g',
    'Stück/2er-Packung',
    '1/2 Stück',
  ])('are not sure about %j', (text) => expect(parsePack(text)).toBeNull());

  it('read base prices with any dash and no-break spaces', () => {
    const expected = { unit: 'g', low: 11.06, high: 13.27 };
    for (const range of ['11.06–13.27', '11.06 — 13.27', '11,06 bis 13,27', '11.06/13.27'])
      expect(parseBase(`(1\u00a0kg\u00a0=\u00a0${range})`)).toEqual(expected);
    expect(parseBase('(1 kg = 11.06 to 13.27)')).toBeNull();
    expect(parseBase('(1 kg = 11.06–ca. 13.27)')).toBeNull();
    expect(parseBase('(1 kg = 1 500)')).toBeNull();
  });
});
