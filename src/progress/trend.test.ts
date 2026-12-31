// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { at, entries } from './fixtures.testdata.ts';
import { first } from './series.testdata.ts';
import type { Reading } from './series.testdata.ts';
import { points, slope, trendLine } from './trend.ts';

const daily = (from: number, to: number, kg: (day: number) => number = () => 70): Reading[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ day: from + i, kg: kg(from + i) }));

describe('trendLine', () => {
  it('starts with 7 entries over 14 days', () => {
    const at14 = [0, 2, 4, 6, 8, 10, 14].map((day) => ({ day, kg: 70 }));
    expect(trendLine(entries(at14))).toEqual([{ date: at(14), kg: 70 }]);
    expect(trendLine(entries(at14.slice(1)))).toEqual([]);
    expect(trendLine(entries([...at14.slice(0, 6), { day: 13, kg: 70 }]))).toEqual([]);
  });

  it('breaks after more than 14 days and starts again', () => {
    const kept = trendLine(entries([...daily(0, 20), ...daily(34, 36)]));
    expect(kept.at(-1)!.date).toBe(at(36));
    const broken = trendLine(entries([...daily(0, 20), ...daily(35, 60)]));
    expect(broken.map((p) => p.date)).not.toContain(at(48));
    expect(broken.map((p) => p.date)).toContain(at(49));
  });

  it('follows a straight series without lagging behind', () => {
    const line = trendLine(entries(daily(0, 60, (d) => 80 - d * 0.05)));
    expect(line.at(-1)!.kg).toBeCloseTo(77, 6);
  });

  it('never changes a past value', () => {
    const series = entries(first(3, { kg: 75, rate: -0.3, days: 120, pattern: 'gappy', rough: true }));
    const all = trendLine(series);
    const half = trendLine(series.slice(0, 40));
    expect(all.slice(0, half.length)).toEqual(half);
  });

  it('leaves out a day that does not exist', () => {
    const real = [{ personId: 'p1', date: '2031-03-01', kg: 70 }];
    const more = ['2031-02-29', '2031-13-01', '2031-04-31'].map((date) => ({ personId: 'p1', date, kg: 99 }));
    expect(points([...real, ...more])).toEqual(points(real));
  });

  it('takes one entry a day, the later one, and drops deleted or impossible ones', () => {
    const base = entries(daily(0, 20));
    const twice = [...base, { personId: 'p1', date: at(20), kg: 71 }];
    expect(trendLine(twice).at(-1)!.kg).toBeGreaterThan(70);
    const bad = [19.9, 401, NaN, null as unknown as number].map((kg, i) => ({
      personId: 'p1',
      date: at(21 + i),
      kg,
    }));
    expect(trendLine([...base, ...bad])).toEqual(trendLine(base));
    const deleted = [...base, { personId: 'p1', date: at(20), kg: null as unknown as number }];
    expect(trendLine(deleted)).toEqual(trendLine(base.slice(0, -1)));
  });
});

describe('slope', () => {
  it('is the weekly change in percent of body weight, with a range around it', () => {
    const s = slope(entries(daily(0, 55, (d) => 70 + d * 0.05)), at(55), 56)!;
    expect(s.pct).toBeCloseTo((0.35 / 72.75) * 100, 3);
    expect(s.lowPct).toBeLessThan(s.pct);
    expect(s.highPct).toBeGreaterThan(s.pct);
  });

  it('assumes at least 0.4% scatter', () => {
    const s = slope(entries(daily(0, 27)), at(27), 28)!;
    const squares = daily(0, 27).reduce((sum, p) => sum + (p.day - 13.5) ** 2, 0);
    const half = ((1.96 * 1.47 * 0.28) / Math.sqrt(squares) / 70) * 700;
    expect(s.highPct).toBeCloseTo(half, 9);
  });

  it('is not moved by a single stray reading', () => {
    const series = daily(0, 55, (d) => (d === 50 ? 80 : 70));
    expect(slope(entries(series), at(55), 56)!.pct).toBe(0);
  });

  it('is null without two entries 7 days apart, and reads only the window', () => {
    expect(slope([], at(0), 28)).toBeNull();
    expect(slope(entries(daily(0, 6)), at(6), 28)).toBeNull();
    expect(slope(entries(daily(0, 55)), at(55), 7)).toBeNull();
    expect(slope(entries(daily(0, 55)), at(-1), 28)).toBeNull();
  });
});
