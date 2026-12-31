// privacy: sample-data
// The simulation of WP-13, section 3: how often the rules speak on invented
// series where the truth is known. A "row" is one kind of truth, checked every
// week for half a year, on two generators. SIM_SIZE=small runs fewer half-years.
// One test file per generator calls `simulate`, so that they run side by side.
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import { targetAdvice } from './advice.ts';
import type { AdviceContext, Goal, Notice } from './advice.ts';
import { at, context, entries, person } from './fixtures.testdata.ts';
import { illness, newScale } from './series.testdata.ts';
import type { Generator, Pattern, Reading } from './series.testdata.ts';

const small = import.meta.env.SIM_SIZE === 'small';
const HALF_YEARS = small ? 60 : 600; // per row and generator
export const TIMEOUT = 600_000;
export const DAYS = 183;
const WEIGHTS = [62, 75, 94];
const PATTERNS: Pattern[] = ['daily', 'some', 'gappy'];

type Change = 'less' | 'more';
interface Seen {
  change: Set<Change>;
  notice: Set<Notice>;
}
interface Row {
  goal: Goal;
  rate: number;
  event?: (series: Reading[], r: () => number) => Reading[];
  adjust?: (ctx: AdviceContext) => AdviceContext;
}

const eventDay = (r: () => number) => 60 + Math.floor(r() * 60);
const ill = (s: Reading[], r: () => number) => illness(s, eventDay(r));
const scale = (by: number) => (s: Reading[], r: () => number) => newScale(s, eventDay(r), by);

export function halfYear(generator: Generator, row: Row, i: number) {
  const kg = WEIGHTS[i % 3]!;
  const pattern = PATTERNS[Math.floor(i / 3) % 3]!;
  const rough = i % 2 === 1;
  const r = rng(555_000 + i * 7919);
  const series = generator(9_000_000 + i * 7919, { kg, rate: row.rate, days: DAYS, pattern, rough });
  return { kg, series: row.event ? row.event(series, r) : series };
}

/** What a person with that half-year is told, opening the app every Monday. */
function run(generator: Generator, row: Row, i: number): Seen {
  const { kg, series } = halfYear(generator, row, i);
  const all = entries(series);
  const height = Math.round(100 * Math.sqrt(kg / 26));
  let ctx = context(row.goal, height);
  if (row.adjust) ctx = row.adjust(ctx);
  const seen: Seen = { change: new Set(), notice: new Set() };
  for (let day = 7; day <= DAYS; day += 7) {
    const advice = targetAdvice(all, person(), ctx, at(day));
    if (!advice) continue;
    for (const n of advice.notices) seen.notice.add(n);
    if (advice.change) seen.change.add(advice.change.to < advice.change.from ? 'less' : 'more');
  }
  return seen;
}

/** Share of half-years in which `hit` holds. */
function share(generator: Generator, row: Row, hit: (s: Seen) => boolean): number {
  let count = 0;
  for (let i = 0; i < HALF_YEARS; i++) if (hit(run(generator, row, i))) count++;
  return count / HALF_YEARS;
}

// A small run cannot resolve a limit below one half-year, so one more is allowed.
const atMost = (limit: number) => limit + (small ? 1 / HALF_YEARS : 0);
const atLeast = (limit: number) => limit - (small ? 1 / HALF_YEARS : 0);
const less = (s: Seen) => s.change.has('less');
const more = (s: Seen) => s.change.has('more');
const anyChange = (s: Seen) => s.change.size > 0;

export function simulate(name: string, generator: Generator): void {
  describe(`generator ${name}`, () => {
    it.each<[string, Row, (s: Seen) => boolean]>([
      ['hold, truly level', { goal: 'hold', rate: 0 }, anyChange],
      ['lose 0.5% a week', { goal: 'lose', rate: -0.5 }, anyChange],
      ['gain 0.3% a week', { goal: 'gain', rate: 0.3 }, anyChange],
      [
        'planned loss that ended',
        { goal: 'hold', rate: 0, event: planned(0), adjust: lostBefore },
        anyChange,
      ],
    ])(
      'seldom suggests a change without cause: %s',
      (_name, row, wrong) => {
        expect(share(generator, row, wrong)).toBeLessThanOrEqual(atMost(0.005));
      },
      TIMEOUT,
    );

    it.each<[string, Row]>([
      ['hold, with an illness', { goal: 'hold', rate: 0, event: ill }],
      ['hold, a scale reading 1.5 kg more', { goal: 'hold', rate: 0, event: scale(1.5) }],
      ['hold, a scale reading 1.5 kg less', { goal: 'hold', rate: 0, event: scale(-1.5) }],
      ['lose, with an illness', { goal: 'lose', rate: -0.5, event: ill }],
      ['lose, a scale reading 1.5 kg more', { goal: 'lose', rate: -0.5, event: scale(1.5) }],
    ])(
      'is seldom misled by an event: %s',
      (_name, row) => {
        expect(share(generator, row, anyChange)).toBeLessThanOrEqual(atMost(0.04));
      },
      TIMEOUT,
    );

    it.each<[Goal, number]>([
      ['lose', 0],
      ['hold', 0.4],
      ['hold', 0.6],
      ['hold', 0.9],
      ['gain', 0.8],
      ['gain', 1],
    ])(
      'finds a real drift: %s while the truth is %f%% a week',
      (goal, rate) => {
        expect(share(generator, { goal, rate }, less)).toBeGreaterThanOrEqual(0.6);
        expect(share(generator, { goal, rate }, more)).toBe(0);
      },
      TIMEOUT,
    );

    const off = (ctx: AdviceContext) => ({ ...ctx, on: false });
    const restarted = (ctx: AdviceContext) => ({ ...ctx, restartOn: at(90) });
    const changed = (ctx: AdviceContext): AdviceContext => ({
      ...ctx,
      notes: [...ctx.notes, { date: at(90), dailyKcal: 2300, bufferKcal: 100, answer: 'seen' }],
    });

    it.each<[Goal, number]>(
      (['hold', 'gain'] as const).flatMap((g) => [-0.6, -0.8, -1.4].map((r): [Goal, number] => [g, r])),
    )(
      'never meets a loss with silence: %s at %f%% a week',
      (goal, rate) => {
        const told = (s: Seen) => s.notice.size > 0;
        for (const adjust of [undefined, off, restarted, changed]) {
          expect(share(generator, { goal, rate, adjust }, told)).toBeGreaterThanOrEqual(0.99);
        }
      },
      TIMEOUT,
    );

    it(
      'does not count a planned loss, and counts a further one',
      () => {
        const unplanned = (s: Seen) => s.notice.has('unplannedLoss');
        const row = { goal: 'hold' as const, rate: 0, adjust: lostBefore };
        expect(share(generator, { ...row, event: planned(0) }, unplanned)).toBe(0);
        expect(share(generator, { ...row, event: planned(6) }, unplanned)).toBeGreaterThanOrEqual(
          atLeast(0.95),
        );
        const told = (s: Seen) => s.notice.size > 0;
        expect(share(generator, { ...row, event: planned(6) }, told)).toBeGreaterThanOrEqual(atLeast(0.99));
      },
      TIMEOUT,
    );

    it(
      'seldom calls 0.75% a week too fast while losing is the goal',
      () => {
        const row: Row = { goal: 'lose', rate: -0.75 };
        expect(share(generator, row, (s) => s.notice.has('tooFast'))).toBeLessThanOrEqual(atMost(0.12));
        expect(share(generator, row, anyChange)).toBeLessThanOrEqual(atMost(0.005));
      },
      TIMEOUT,
    );

    it(
      'holds the same for somebody who weighs once a week',
      () => {
        const told = (rate: number) => {
          let count = 0;
          for (let i = 0; i < HALF_YEARS; i++) {
            const row: Row = { goal: 'lose', rate };
            const weeks = new Map(halfYear(generator, row, i).series.map((p) => [Math.floor(p.day / 7), p]));
            const all = entries([...weeks.values()]);
            for (let day = 7; day <= DAYS; day += 7) {
              if (targetAdvice(all, person(), context('lose'), at(day))?.notices.includes('tooFast')) {
                count++;
                break;
              }
            }
          }
          return count / HALF_YEARS;
        };
        expect(told(-0.75)).toBeLessThanOrEqual(atMost(0.12));
        expect(told(-2)).toBeGreaterThanOrEqual(atLeast(0.99));
      },
      TIMEOUT,
    );

    it(
      'suggests no number while the loss is too fast',
      () => {
        for (const goal of ['lose', 'hold', 'gain'] as const) {
          for (let i = 0; i < HALF_YEARS / 3; i++) {
            const { kg, series } = halfYear(generator, { goal, rate: -1.4 }, i);
            const all = entries(series);
            const ctx = context(goal, Math.round(100 * Math.sqrt(kg / 26)));
            for (let day = 7; day <= DAYS; day += 7) {
              const advice = targetAdvice(all, person(), ctx, at(day));
              if (advice?.notices.includes('tooFast')) expect(advice.change).toBeNull();
              expect(advice?.change && advice.change.to < advice.change.from).toBeFalsy();
            }
          }
        }
      },
      TIMEOUT,
    );

    it(
      'says the same every day of a week as on its Monday',
      () => {
        for (let i = 0; i < (small ? 4 : 18); i++) {
          const row: Row = { goal: 'hold', rate: i % 2 ? 0.6 : -0.8 };
          const all = entries(halfYear(generator, row, i).series);
          let monday = null;
          for (let day = 7; day <= DAYS; day++) {
            const advice = targetAdvice(all, person(), context(row.goal), at(day));
            if (day % 7 === 0) monday = advice;
            else expect(advice).toEqual(monday);
          }
        }
      },
      TIMEOUT,
    );
  });
}

/** 7% lost in the 84 days before the series begins, then a further `further` %. */
function planned(further: number) {
  return (s: Reading[]): Reading[] => {
    const kg = s[0]!.kg;
    const before: Reading[] = [];
    for (let day = -84; day < 0; day++) {
      const r = rng(day + 1000)();
      before.push({ day, kg: Math.round(kg * (1 - (0.07 * day) / 84 + (r - 0.5) * 0.008) * 10) / 10 });
    }
    const after = s.map((p) => ({
      day: p.day,
      kg: Math.round(p.kg * (1 - (further / 100) * Math.min(1, Math.max(0, p.day - 30) / 60)) * 10) / 10,
    }));
    return [...before, ...after];
  };
}

function lostBefore(ctx: AdviceContext): AdviceContext {
  return {
    ...ctx,
    goals: [
      { date: at(-84), goal: 'lose' },
      { date: at(0), goal: 'hold' },
    ],
  };
}
