// Every function that takes text from outside is done soon, however long the text is.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { readAldi } from './aldi.ts';
import { fetchPage } from './fetch.ts';
import { isFood, isFoodSection } from './food.ts';
import { findHints, readFat } from './hints.ts';
import { readKaufland } from './kaufland.ts';
import { cleanText, decodeText, isDate, parseData } from './offer.ts';
import { parseBase, parsePack, resolvePack } from './pack.ts';
import { mayFetch } from './robots.ts';
import { aldiPage, aldiProduct, kauflandOffer, kauflandPage } from './testing/pages.ts';

const SIZE = 100_000;
const long = (part: string) => part.repeat(Math.ceil(SIZE / part.length)).slice(0, SIZE);
// far above what is needed, so that a busy machine does not fail
const MOST_MS = 3_000;

const PARTS = [
  ' ',
  '\n',
  'a',
  '1',
  '1 ',
  '1,',
  '1.000',
  '1 x ',
  '1-',
  '1 % ',
  '1 % Fett ',
  '% Fett (',
  '1\t \n%',
  ', ',
  'ab 1',
  '&',
  '&#1',
  '#',
  'je ',
  '1 kg = ',
  'mit ',
  'ohne ',
  'ohne und ',
  'Glas ',
  '*a',
  'frei',
];

const quick = (run: () => unknown) => {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(MOST_MS);
};

describe('long texts', { timeout: 120_000 }, () => {
  it.each<[string, (text: string) => unknown]>([
    ['findHints', (text) => findHints([text])],
    ['readFat, in a title', (text) => readFat(text, [])],
    ['readFat, in a text', (text) => readFat('Milch', [text])],
    ['parsePack', parsePack],
    ['parseBase', parseBase],
    ['resolvePack', (text) => resolvePack({ text, priceCents: 1, packCount: 1, base: null })],
    ['isFood', (text) => isFood('kaufland', [text], { title: text, packText: text, base: null })],
    ['isFoodSection', (text) => isFoodSection('aldi-nord', text)],
    ['decodeText', decodeText],
    ['cleanText', cleanText],
    ['isDate', isDate],
    [
      'parseData',
      (text) => {
        try {
          parseData(text);
        } catch {
          // not data
        }
      },
    ],
    ['mayFetch, as the file', (text) => mayFetch(text, '/angebote.html')],
    ['mayFetch, as a rule', (text) => mayFetch(`User-agent: *\nDisallow: ${text}`, '/angebote.html')],
    ['mayFetch, as the path', (text) => mayFetch('User-agent: *\nDisallow: /*a*b', text)],
  ])('%s is done soon', (_, run) => {
    for (const part of PARTS) quick(() => run(long(part)));
  });

  it('looks through a fetched page soon', async () => {
    for (const part of [...PARTS, 'access ', 'zugriff ']) {
      const answer = () =>
        Promise.resolve(new Response(long(part), { headers: { 'content-type': 'text/html' } }));
      const start = performance.now();
      await fetchPage('https://shop.test/angebote.html', { kind: 'page', fetch: answer });
      expect(performance.now() - start).toBeLessThan(MOST_MS);
    }
  });

  // just within the limits, where a text is still read
  it('reads the longest texts that are read soon', () => {
    for (const part of PARTS) {
      const text = long(part);
      quick(() => findHints([text.slice(0, 10_000)]));
      quick(() => readFat('Milch', [text.slice(0, 10_000)]));
      quick(() => parsePack(text.slice(0, 200)));
      quick(() => parseBase(text.slice(0, 200)));
    }
  });

  it('reads nothing of a text over the limit', () => {
    const over = (text: string, most: number) => `${text}${' '.repeat(most)}`;
    expect(findHints([over('Schwein', 10_000), 'Rind'])).toEqual(['beef']);
    expect(readFat('Testware', [over('3,5 % Fett', 10_000)])).toBeUndefined();
    expect(readFat(over('Milch 3,5%', 500), [])).toBeUndefined();
    expect(parsePack(over('500 g', 200))).toBeNull();
    expect(parseBase(over('(1 kg = 2.00)', 200))).toBeNull();
  });

  it('allows nothing where robots.txt is over its limits', () => {
    const open = 'User-agent: *\nDisallow: /konto\n';
    expect(mayFetch(open, '/angebote.html')).toBe(true);
    expect(mayFetch(`${open}${'\n'.repeat(SIZE)}`, '/angebote.html')).toBe(false);
    expect(mayFetch(`${open}${'Allow: /\n'.repeat(1_000)}`, '/angebote.html')).toBe(false);
    expect(mayFetch(`${open}# ${'a'.repeat(5_000)}`, '/angebote.html')).toBe(false);
  });
});

describe('long pages', { timeout: 60_000 }, () => {
  const filler = long('mit 1 % ');

  it('reads a Kaufland page and list with long fields', () => {
    const offer = kauflandOffer({
      title: filler,
      subtitle: filler,
      unit: filler,
      basePrice: filler,
      detailDescription: filler,
      formattedOldPrice: filler,
      loyaltyFormattedPrice: filler,
    });
    const deal = kauflandOffer({ offerId: 'TEST-2', bbyMessage: [filler, filler] });
    const html = kauflandPage([{ name: '03_Molkerei', offers: [offer, deal] }]);
    quick(() => readKaufland(html, `["${filler}"]`, '2030-03-06'));
  });

  it('reads many repeats of one long offer, and gives up on too many entries', () => {
    const offer = kauflandOffer({ detailDescription: long('a ') });
    const repeat = { offerId: offer.offerId } as typeof offer;
    const page = (n: number) =>
      kauflandPage([{ name: '03_Molkerei', offers: [offer, ...Array<typeof offer>(n).fill(repeat)] }]);
    quick(() => readKaufland(page(4_000), null, '2030-03-06'));
    quick(() => expect(() => readKaufland(page(5_000), null, '2030-03-06')).toThrow('noData'));
  });

  const day = (products: ReturnType<typeof aldiProduct>[]) => ({
    startDate: '2030-03-04',
    endDate: '2030-03-09',
    sections: [{ title: 'Getränke', products }],
  });

  it('reads an Aldi page with long fields, and one product placed often', () => {
    const product = aldiProduct({ salesUnit: filler, shortDescription: filler, longDescription: filler });
    const often = Array<typeof product>(4_000).fill(
      aldiProduct({ longDescription: long('a ').slice(0, 9_000) }),
    );
    for (const products of [[product], often]) {
      const html = aldiPage('current', [day(products)]);
      quick(() => readAldi(html, 'current', '2030-03-06'));
    }
  });

  it('gives up on an Aldi page that places too many', () => {
    const html = aldiPage('current', [day(Array(5_001).fill(aldiProduct()))]);
    quick(() => expect(() => readAldi(html, 'current', '2030-03-06')).toThrow('noData'));
  });
});

describe('long pages in a small heap', () => {
  const program = fileURLToPath(new URL('./testing/hostile.ts', import.meta.url));
  const run = async (name: string) => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--max-old-space-size=192', '--experimental-strip-types', '--no-warnings', program, name],
      { timeout: 45_000 },
    );
    return JSON.parse(stdout) as unknown;
  };

  it.each<[string, object]>([
    ['long day of many products', { offers: 4_900 }],
    ['long name on many days', { offers: 0 }],
    ['long id on many days', { offers: 0, badItems: 4_900 }],
    ['one product in many sections', { offers: 1 }],
    ['descriptions that grow in NFKC', { offers: 190 }],
    ['many descriptions that grow in NFKC a little', { refused: 'noData' }],
    ['many long descriptions', { refused: 'noData' }],
    ['many Kaufland descriptions', { refused: 'noData' }],
    ['one Penny product in many sections', { offers: 0 }],
    ['a large list of one article', { offers: 1 }],
  ])(
    '%s',
    async (name, expected) => {
      expect(await run(name)).toMatchObject(expected);
    },
    60_000,
  );
});

describe('a text over its limit', () => {
  const kaufland = (changes: Parameters<typeof kauflandOffer>[0]) =>
    readKaufland(
      kauflandPage([{ name: '03_Molkerei', offers: [kauflandOffer(changes)] }]),
      null,
      '2030-03-06',
    );
  const aldi = (changes: Parameters<typeof aldiProduct>[0]) =>
    readAldi(
      aldiPage('current', [
        {
          startDate: '2030-03-04',
          endDate: '2030-03-09',
          sections: [{ title: 'Getränke', products: [aldiProduct(changes)] }],
        },
      ]),
      'current',
      '2030-03-06',
    );
  const nul = '\u0000'.repeat(99_991);

  it('is not cut to a card price', () => {
    const card = `${'0'.repeat(17)}1.295 ab 3 Packungen`;
    const result = kaufland({ price: 2, loyaltyFormattedPrice: card });
    expect(result.offers.map((o) => o.condition)).toEqual(['none']);
    expect(result.unreadDeals).toBe(1);
  });

  it.each(['45 % Fett i. Tr.', 'schweinefleischfrei'])('is not read in part: %s', (tail) => {
    for (const result of [
      kaufland({ subtitle: 'Testmilch', detailDescription: nul + tail }),
      aldi({ name: 'Testmilch', longDescription: nul + tail }),
    ]) {
      expect(result.offers).toHaveLength(1);
      expect(result.offers[0]!.hints).toEqual([]);
      expect(result.offers[0]).not.toHaveProperty('fatPercent');
    }
  });

  it('gives no fat content where a description is left out', () => {
    const changes = { name: 'Testmilch 3,5%', shortDescription: 'a'.repeat(10_001) };
    expect(aldi(changes).offers[0]).not.toHaveProperty('fatPercent');
    expect(aldi({ name: 'Testmilch 3,5%' }).offers[0]!.fatPercent).toBe(3.5);
  });
});
