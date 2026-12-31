import { describe, expect, it } from 'vitest';
import { emptyResult, type ReadOffer } from './offer.ts';
import { coverage, isDue, robotsDue, withdrawIn, type CheckedPage, type DueState } from './schedule.ts';

// 2030-03-04 is a Monday
const WEEK = [
  '2030-03-04',
  '2030-03-05',
  '2030-03-06',
  '2030-03-07',
  '2030-03-08',
  '2030-03-09',
  '2030-03-10',
];
const state: DueState = { enabled: true, state: 'ok', lastTry: '2030-03-01', failures: 0 };

describe('isDue', () => {
  it('is due on Sunday, Monday, Wednesday and Friday', () => {
    expect(WEEK.map((day) => isDue(state, day))).toEqual([true, false, true, false, true, false, true]);
  });

  it('is never due twice a day, switched off or after a refusal', () => {
    expect(isDue({ ...state, lastTry: '2030-03-04' }, '2030-03-04')).toBe(false);
    expect(isDue({ ...state, enabled: false }, '2030-03-04')).toBe(false);
    expect(isDue({ ...state, state: 'refused' }, '2030-03-04')).toBe(false);
  });

  it('starts at once', () => {
    expect(isDue({ ...state, state: 'never', lastTry: null }, '2030-03-05')).toBe(true);
  });

  it('tries three more days after a failure, not a fourth', () => {
    const tuesdayOn = ['2030-03-05', '2030-03-06', '2030-03-07'];
    const failed = (failures: number, today: string) =>
      isDue({ ...state, state: 'failed', lastTry: '2030-03-04', failures }, today);
    expect(tuesdayOn.map((day, i) => failed(i + 1, day))).toEqual([true, true, true]);
    expect(failed(4, '2030-03-07')).toBe(false);
    expect(failed(4, '2030-03-08')).toBe(true); // a normal day
    expect(failed(1, '2030-03-04')).toBe(false);
  });

  it('reads robots.txt every 7 days', () => {
    expect(robotsDue(null, '2030-03-08')).toBe(true);
    expect(robotsDue('2030-03-01', '2030-03-07')).toBe(false);
    expect(robotsDue('2030-03-01', '2030-03-08')).toBe(true);
  });
});

const offer = (validFrom: string, validTo: string) => ({ validFrom, validTo }) as ReadOffer;
const page = (changes: Partial<CheckedPage> = {}): CheckedPage => ({
  ...emptyResult(),
  chain: 'kaufland',
  week: 'current',
  checkedAt: '2030-03-06T07:00:00+01:00',
  branchMatched: 0.97,
  offers: [offer('2030-03-04', '2030-03-09')],
  baseChecked: changes.offers?.length ?? 1,
  ...changes,
});
const summary = (rows: ReturnType<typeof coverage>) => rows.map((r) => `${r.validOn.slice(5)} ${r.status}`);

describe('coverage', () => {
  it('speaks for today to the end of the week', () => {
    const rows = coverage(page(), false, '2030-03-08');
    expect(summary(rows)).toEqual(['03-08 complete', '03-09 complete', '03-10 complete']);
    expect(rows[0]).toEqual({
      chain: 'kaufland',
      validOn: '2030-03-08',
      status: 'complete',
      checkedAt: '2030-03-06T07:00:00+01:00',
    });
    expect(withdrawIn(rows)).toEqual(['2030-03-04']);
  });

  it.each<[string, Partial<CheckedPage>, boolean]>([
    ['a thin page', {}, true],
    ['an unread deal', { unreadDeals: 1 }, false],
    ['a branch share of 80%', { branchMatched: 0.8 }, false],
    ['no branch list', { branchMatched: null }, false],
  ])('is partial with %s, and withdraws nothing', (_, changes, thin) => {
    const rows = coverage(page(changes), thin, '2030-03-09');
    expect(summary(rows)).toEqual(['03-09 partial', '03-10 partial']);
    expect(withdrawIn(rows)).toEqual([]);
  });

  const hundred = Array.from({ length: 100 }, () => offer('2030-03-04', '2030-03-09'));
  const assumed = (n: number) => hundred.map((o, i) => ({ ...o, validToAssumed: i < n }));
  const status = (changes: Partial<CheckedPage>) =>
    coverage(page({ offers: hundred, baseChecked: 100, ...changes }), false, '2030-03-09')[0]!.status;

  it.each<[string, Partial<CheckedPage>, Partial<CheckedPage>]>([
    ['offers without a base price to check', { baseChecked: 65 }, { baseChecked: 64 }],
    ['offers without a pack', { noPack: 10 }, { noPack: 11 }],
    ['offers with an assumed end', { offers: assumed(5) }, { offers: assumed(6) }],
    ['an unreadable item', {}, { badItems: 1 }],
    ['an item without a price', {}, { noPrice: 1 }],
    ['an empty food category', {}, { emptyFood: 1 }],
  ])('limits %s', (_, within, above) => {
    expect([status(within), status(above)]).toEqual(['complete', 'partial']);
  });

  it('never has Kaufland’s next week complete', () => {
    const offers = [offer('2030-03-04', '2030-03-09'), offer('2030-03-11', '2030-03-16')];
    const rows = coverage(page({ offers }), false, '2030-03-10');
    expect(rows).toHaveLength(8);
    expect(summary(rows).slice(0, 2)).toEqual(['03-10 complete', '03-11 partial']);
    expect(rows.at(-1)).toMatchObject({ validOn: '2030-03-17', status: 'partial' });
    expect(withdrawIn(rows)).toEqual(['2030-03-04']);
  });

  it('gives Aldi’s two pages their own weeks', () => {
    const aldi = { chain: 'aldi-nord', branchMatched: null };
    expect(coverage(page(aldi), false, '2030-03-10')).toMatchObject([
      { validOn: '2030-03-10', status: 'complete' },
    ]);
    const next = coverage(page({ ...aldi, week: 'next' }), false, '2030-03-08');
    expect(next).toHaveLength(7);
    expect(withdrawIn(next)).toEqual(['2030-03-11']);
  });
});
