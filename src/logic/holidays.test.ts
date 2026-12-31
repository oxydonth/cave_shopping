import { describe, expect, it } from 'vitest';
import { addDays, diffDays, weekday } from '../domain/dates.ts';
import { REGIONS, easterSunday, shopOpen, shoppingDayFor, weekStartOf } from './holidays.ts';

describe('shopOpen', () => {
  it.each([
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
    [2028, '2028-04-16'],
    [2035, '2035-03-25'],
    [2038, '2038-04-25'],
  ])('knows Easter %i', (year, date) => {
    expect(easterSunday(year)).toBe(date);
  });

  // The nine nationwide holidays, all on other days than Sunday where the calendar allows.
  it.each([
    '2027-01-01',
    '2027-03-26', // Good Friday
    '2027-03-29', // Easter Monday
    '2028-05-01',
    '2027-05-06', // Ascension
    '2027-05-17', // Whit Monday
    '2028-10-03',
    '2027-12-25',
    '2028-12-26',
  ])('is closed everywhere on %s', (date) => {
    expect(weekday(date)).not.toBe(7);
    for (const region of [null, ...REGIONS]) expect(shopOpen(date, region)).toBe(false);
  });

  it.each([
    ['2027-01-06', 'BW BY ST'],
    ['2027-03-08', 'BE MV'],
    ['2027-05-27', 'BW BY HE NW RP SL'], // Corpus Christi
    ['2028-08-15', 'BY SL'],
    ['2027-09-20', 'TH'],
    ['2028-10-31', 'BB HB HH MV NI SN ST SH TH'],
    ['2027-11-01', 'BW BY NW RP SL'],
    ['2027-11-17', 'SN'],
    ['2028-11-22', 'SN'],
  ])('%s is a holiday only in %s', (date, closed) => {
    expect(REGIONS.filter((region) => !shopOpen(date, region))).toEqual(
      REGIONS.filter((region) => closed.split(' ').includes(region)),
    );
    expect(shopOpen(date, null)).toBe(true);
  });

  it('is closed on Sundays and open on an ordinary day', () => {
    expect(shopOpen('2027-01-10', null)).toBe(false);
    expect(shopOpen('2027-01-09', 'BY')).toBe(true);
    expect(shopOpen('2027-12-24', 'BY')).toBe(true);
  });
});

describe('shoppingDayFor', () => {
  it.each([
    ['an ordinary week', '2027-01-10', 6, null, '2027-01-09'],
    ['Christmas on a Saturday: Friday', '2027-12-26', 6, null, '2027-12-24'],
    ['new year on a Saturday: Friday', '2028-01-02', 6, null, '2027-12-31'],
    ['Easter Monday: the Saturday before', '2027-03-30', 1, null, '2027-03-27'],
    ['Friday 25 December 2026', '2026-12-26', 5, null, '2026-12-24'],
    ['Saturday 26 December 2026, two days', '2026-12-27', 6, null, '2026-12-24'],
    ['1 November on a Monday, only in the region', '2027-11-02', 1, 'BY', '2027-10-30'],
    ['the same without the region', '2027-11-02', 1, null, '2027-11-01'],
    ['a household that would shop on Sundays', '2027-01-11', 7, null, '2027-01-09'],
  ] as const)('%s', (_name, weekStart, shoppingWeekday, region, expected) => {
    expect(shoppingDayFor(weekStart, shoppingWeekday, region)).toBe(expected);
    expect(weekStartOf(weekStart, shoppingWeekday)).toBe(weekStart);
  });

  it('refuses a region that does not exist instead of forgetting its holidays', () => {
    expect(REGIONS).toHaveLength(16);
    for (const region of ['by', 'Bayern', '', 'XX']) {
      expect(() => shopOpen('2027-11-01', region)).toThrow(RangeError);
      expect(() => shoppingDayFor('2027-11-02', 1, region)).toThrow(RangeError);
    }
  });

  it('is an open day at most 3 days early, in every region from 2026 to 2035', () => {
    let weeks = 0;
    const early = [0, 0, 0, 0];
    for (const region of [null, ...REGIONS])
      for (let start = '2026-01-04'; start < '2036-01-01'; start = addDays(start, 7)) {
        const day = shoppingDayFor(start, 6, region);
        expect(shopOpen(day, region)).toBe(true);
        weeks++;
        early[diffDays(day, start) - 1]!++;
      }
    expect(early.reduce((a, b) => a + b)).toBe(weeks);
    for (const shoppingWeekday of [1, 2, 3, 4, 5] as const)
      for (let start = weekStartOf('2026-01-08', shoppingWeekday); start < '2036-01-01';) {
        const days = diffDays(shoppingDayFor(start, shoppingWeekday, 'SN'), start) - 1;
        expect(days).toBeGreaterThanOrEqual(0);
        expect(days).toBeLessThanOrEqual(3);
        start = addDays(start, 7);
      }
  });
});
