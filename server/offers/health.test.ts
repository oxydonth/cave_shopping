// Each way a page can be wrong ends with its reason, not with "no offers".
import { describe, expect, it } from 'vitest';
import { readAldi } from './aldi.ts';
import { checkHealth, type History } from './health.ts';
import { readKaufland } from './kaufland.ts';
import { emptyResult, type ReadResult } from './offer.ts';
import {
  aldiPage,
  aldiProduct,
  branchList,
  kauflandOffer,
  kauflandPage,
  type KauflandOffer,
} from './testing/pages.ts';

const TODAY = '2030-03-06';
const history: History = { foodCounts: [100, 100], today: TODAY, week: 'current' };

const offers = (n: number, changes: Partial<KauflandOffer> = {}) =>
  Array.from({ length: n }, (_, i) =>
    kauflandOffer({ offerId: `TEST-${i}`, klNr: String(i + 1).padStart(8, '0'), ...changes }),
  );
const page = (list: KauflandOffer[]) => kauflandPage([{ name: '03_Molkerei', offers: list }]);
const health = (html: string, list: string | null = null, past: History = history) =>
  checkHealth(readKaufland(html, list, TODAY), past);

describe('checkHealth', () => {
  it('passes a usual page', () => {
    expect(health(page(offers(100)))).toEqual({ reason: null, thin: false });
  });

  it.each<[string, KauflandOffer[], string]>([
    ['no offers', [], 'tooFew'],
    ['a tenth of the usual offers', offers(10), 'tooFew'],
    ['prices ten times too high', offers(100, { price: 10 }), 'badPrices'],
    ['a renamed price', offers(100, { price: undefined as unknown as number }), 'badPrices'],
    ['a renamed article number', offers(100, { klNr: undefined as unknown as string }), 'badItems'],
    ['a renamed start date', offers(100, { salesFrom: undefined as unknown as string }), 'badItems'],
    ['last week’s offers', offers(100, { salesFrom: '2030-02-25', salesTo: '2030-03-02' }), 'wrongWeek'],
  ])('fails on %s', (_, list, reason) => expect(health(page(list)).reason).toBe(reason));

  it('fails on another region, and not on a partly fitting list', () => {
    const all = offers(100);
    expect(health(page(all), branchList(all.slice(0, 59))).reason).toBe('branch');
    expect(health(page(all), branchList(all.slice(0, 60))).reason).toBeNull();
    expect(health(page(all), branchList(offers(1, { klNr: '99999999' }))).reason).toBe('branch');
  });

  const result = (changes: Partial<ReadResult>) => ({
    ...emptyResult(),
    food: 100,
    offers: [{ validFrom: '2030-03-04', validTo: '2030-03-09' }] as ReadResult['offers'],
    ...changes,
  });
  const check = (changes: Partial<ReadResult>, past: Partial<History> = {}) =>
    checkHealth(result(changes), { ...history, ...past });

  it.each<[Partial<ReadResult>, string | null]>([
    [{ noPrice: 10 }, null],
    [{ noPrice: 11 }, 'badPrices'],
    [{ baseChecked: 20, baseAgreed: 18 }, null],
    [{ baseChecked: 20, baseAgreed: 17 }, 'badPrices'],
    [{ baseChecked: 19, baseAgreed: 0 }, null],
    [{ badItems: 10 }, null],
    [{ badItems: 11 }, 'badItems'],
    [{ offers: [] }, 'wrongWeek'],
  ])('judges %j', (changes, reason) => expect(check(changes).reason).toBe(reason));

  it.each<[number, number[], string | null, boolean]>([
    [39, [], 'tooFew', true],
    [40, [], null, true],
    [100, [100], null, true],
    [100, [100, 100], null, false],
    [85, [100, 100], null, false],
    [80, [100, 100], null, false],
    [79, [100, 100], null, true],
    [45, [100, 100], null, true],
    [40, [120, 120], 'tooFew', true],
    // the median of the last eight runs only
    [100, [1000, 1000, 100, 100, 100, 100, 100, 100, 100, 100], null, false],
  ])('judges %i food offers after %j', (food, foodCounts, reason, thin) => {
    expect(check({ food }, { foodCounts })).toEqual({ reason, thin });
  });

  it('wants 20 offers of next week from the preview', () => {
    const week = [{ validFrom: '2030-03-11', validTo: '2030-03-16' }] as ReadResult['offers'];
    const preview = { week: 'next' as const };
    expect(check({ food: 20, offers: week }, preview).reason).toBeNull();
    expect(check({ food: 19, offers: week }, preview).reason).toBe('tooFew');
    expect(check({}, preview).reason).toBe('wrongWeek');
  });

  it('judges an Aldi page the same way', () => {
    const products = Array.from({ length: 50 }, (_, i) => aldiProduct({ objectID: String(100 + i) }));
    const html = aldiPage('current', [
      { startDate: '2030-03-04', endDate: '2030-03-09', sections: [{ title: 'Getränke', products }] },
    ]);
    const past: History = { ...history, foodCounts: [50, 50] };
    expect(checkHealth(readAldi(html, 'current', TODAY), past)).toEqual({ reason: null, thin: false });
  });
});
