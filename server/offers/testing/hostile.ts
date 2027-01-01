// Whole pages with far too much in them, read through the public readers. Run as a
// program of its own with a small heap: `node hostile.ts <case>`.
import { readAldi } from '../aldi.ts';
import { readKaufland } from '../kaufland.ts';
import { readPenny } from '../penny.ts';
import { ReadError, type ReadResult } from '../offer.ts';
import {
  aldiPage,
  aldiProduct,
  kauflandOffer,
  kauflandPage,
  pennyPage,
  pennyProduct,
  type AldiDay,
  type AldiProduct,
} from './pages.ts';

const TODAY = '2030-03-06';
const many = <T>(length: number, make: (i: number) => T): T[] => Array.from({ length }, (_, i) => make(i));
const day = (products: AldiProduct[], startDate = '2030-03-04'): AldiDay => ({
  startDate,
  endDate: '2030-03-09',
  sections: [{ title: 'Getränke', products }],
});
const products = (length: number, changes: Partial<AldiProduct> = {}) =>
  many(length, (i) => aldiProduct({ objectID: String(10_000_000_000 + i), ...changes }));
const aldi = (days: AldiDay[]) => readAldi(aldiPage('current', days), 'current', TODAY);
const offers = (length: number, changes: Parameters<typeof kauflandOffer>[0]) =>
  many(length, (i) => kauflandOffer({ offerId: `TEST-${i}`, klNr: String(i), ...changes }));
const kaufland = (list: ReturnType<typeof offers>, branches: string | null = null) =>
  readKaufland(kauflandPage([{ name: '03_Molkerei', offers: list }]), branches, TODAY);

export const CASES: Record<string, () => ReadResult> = {
  'long day of many products': () => aldi([day(products(4_900), '2'.repeat(200_000))]),
  'long name on many days': () => {
    const product = aldiProduct({ name: 'a '.repeat(50_000) });
    return aldi(many(4_900, () => day([product])));
  },
  'long id on many days': () => {
    const product = aldiProduct({ objectID: '1'.repeat(1_000) });
    return aldi(many(4_900, () => day([product])));
  },
  'one product in many sections': () => {
    const product = aldiProduct();
    const sections = many(4_900, (i) => ({ title: `Testregal ${i}`, products: [product] }));
    return aldi(many(1, () => ({ ...day([]), sections })));
  },
  'descriptions that grow in NFKC': () =>
    aldi([day(products(190, { longDescription: '\ufdfa'.repeat(10_000) }))]),
  'many descriptions that grow in NFKC a little': () =>
    aldi([day(products(1_500, { longDescription: '\ufdfa'.repeat(500) }))]),
  'many long descriptions': () => aldi([day(products(400, { longDescription: 'mit ohne '.repeat(1_100) }))]),
  'many Kaufland descriptions': () => kaufland(offers(400, { detailDescription: 'mit ohne '.repeat(1_100) })),
  'one Penny product in many sections': () => {
    const products = [pennyProduct({ description: 'a '.repeat(100_000) })];
    const sections = many(4_900, (i) => ({ name: `Testregal ${i}`, products: [pennyProduct()] }));
    return readPenny(pennyPage([...sections, { name: 'Kühlregal', products }]), TODAY);
  },
  'a large list of one article': () => {
    const listed = JSON.stringify(
      many(20_000, () => ({ klNr: '1', dateFrom: '2029-01-01', dateTo: '2029-01-02' })),
    );
    return kaufland(offers(4_900, { klNr: '1' }), listed);
  },
};

const run = CASES[process.argv[2] ?? ''];
if (run) {
  let answer: object;
  try {
    const { offers: found, badItems, noPack } = run();
    answer = { offers: found.length, badItems, noPack };
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    answer = { refused: error.reason };
  }
  process.stdout.write(JSON.stringify(answer));
}
