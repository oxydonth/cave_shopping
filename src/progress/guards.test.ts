// privacy: sample-data
// Random and hostile input against every guard. The checks are written from the
// plan, not from the code.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, diffDays, weekday } from '../domain/dates.ts';
import type { WeightEntry } from '../domain/types.ts';
import { adviceState, targetAdvice } from './advice.ts';
import type { AdviceContext, Goal, TargetNote } from './advice.ts';
import { at, entries, person, START } from './fixtures.testdata.ts';
import type { Reading } from './series.testdata.ts';

const RUNS = import.meta.env.SIM_SIZE === 'small' ? 2_500 : 10_000;
const TIMEOUT = 300_000;

const goal = fc.constantFrom<Goal>('none', 'lose', 'hold', 'hold', 'gain', 'lose');

/** Half a year in stretches of its own rate and scatter, weighed more or less often. */
const history = fc
  .record({
    kg: fc.double({ min: 40, max: 140, noNaN: true }),
    stretches: fc.array(
      fc.record({
        days: fc.integer({ min: 14, max: 120 }),
        rate: fc.oneof(fc.double({ min: -2, max: 2, noNaN: true }), fc.constantFrom(-0.6, 0, 0.6)),
        often: fc.constantFrom(1, 1, 1, 0.8, 0.5, 0.25, 0),
        scatter: fc.constantFrom(0.05, 0.2, 0.5, 2),
      }),
      { minLength: 1, maxLength: 4 },
    ),
    seed: fc.integer(),
  })
  .map(({ kg, stretches, seed }) => {
    const out: Reading[] = [];
    let state = seed >>> 0;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    let day = 0;
    let level = kg;
    for (const s of stretches) {
      for (let i = 0; i < s.days; i++, day++) {
        level *= 1 + s.rate / 700;
        const value = level * (1 + ((next() - 0.5) * 2 * s.scatter) / 100);
        if (next() < s.often) out.push({ day, kg: Math.round(value * 10) / 10 });
      }
    }
    return { series: out, days: day };
  });

const rare = <T>(usual: fc.Arbitrary<T>, odd: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 8, arbitrary: usual }, { weight: 1, arbitrary: odd });

const target = rare(fc.integer({ min: 1400, max: 1900 }), fc.constantFrom(NaN, Infinity, 0, -100, 5000));

const scenario = fc.tuple(history, target).chain(([{ series, days }, dailyKcal]) => {
  const day = fc.integer({ min: -60, max: days + 10 });
  const kcal = fc.constant(dailyKcal);
  return fc.record({
    series: fc.constant(series),
    today: rare(fc.constant(days), day).map(at),
    kcal,
    on: rare(fc.constant(true), fc.constant(false)),
    goals: rare(
      goal.map((g) => [{ date: at(-60), goal: g }]),
      fc.array(fc.record({ date: day.map(at), goal }), { maxLength: 4 }),
    ),
    heightCm: rare(
      fc.double({ min: 140, max: 210, noNaN: true }) as fc.Arbitrary<number | null>,
      fc.constantFrom(null, 0, NaN, 1.7, 400, -170),
    ),
    restartOn: rare(fc.constant(null as string | null), day.map(at)),
    notes: fc.oneof(
      { weight: 4, arbitrary: fc.constant(null) },
      {
        weight: 1,
        arbitrary: fc.array(
          fc.record({
            date: day.map(at),
            dailyKcal: fc.integer({ min: 14, max: 26 }).map((n) => n * 100),
            answer: fc.constantFrom<TargetNote['answer']>('accepted', 'seen'),
          }),
          { maxLength: 6 },
        ),
      },
      {
        // earlier reductions that lead to today's target
        weight: 1,
        arbitrary: fc.integer({ min: 1, max: 4 }).chain((steps) =>
          kcal.map((k) =>
            Array.from({ length: steps + 1 }, (_, i) => ({
              date: at(days - 150 + 20 * i),
              dailyKcal: k + 100 * (steps - i),
              answer: (i ? 'accepted' : 'seen') as TargetNote['answer'],
            })),
          ),
        ),
      },
    ),
    declinedOn: rare(fc.constant(null as string | null), day.map(at)),
    hiddenUntil: rare(
      fc.constant({}),
      fc.record({ tooFast: day.map(at), falling: day.map(at), unplannedLoss: day.map(at) }),
    ),
    checkedKg: rare(fc.constant(null as number | null), fc.double({ min: 40, max: 140, noNaN: true })),
    checkedOn: day.map(at),
    newestNote: rare(fc.constant(true), fc.constant(false)),
    offPlanShare: rare(
      fc.double({ min: 0, max: 0.3, noNaN: true }) as fc.Arbitrary<number | null>,
      fc.constantFrom(null, NaN, 0.31, 1),
    ),
  });
});

type Scenario = typeof scenario extends fc.Arbitrary<infer T> ? T : never;

function contextOf(s: Scenario): AdviceContext {
  const notes: TargetNote[] = (s.notes ?? []).map((n) => ({ ...n, bufferKcal: 100 }));
  // the usual case: the phone has noted the target that applies
  if (s.newestNote)
    notes.push({ date: at(s.notes ? 200 : -60), dailyKcal: s.kcal, bufferKcal: 100, answer: 'seen' });
  if (s.notes) notes.sort((a, b) => a.date.localeCompare(b.date));
  return {
    on: s.on,
    goals: s.goals,
    heightCm: s.heightCm,
    restartOn: s.restartOn,
    notes,
    offPlanShare: s.offPlanShare,
    declinedOn: s.declinedOn,
    hiddenUntil: s.hiddenUntil,
    checkedKg: s.checkedKg,
    checkedOn: s.checkedOn,
  };
}

const sundayOf = (today: string) => addDays(today, -weekday(today));
const goalAt = (ctx: AdviceContext, date: string) =>
  [...ctx.goals]
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((g) => g.date <= date)
    .at(-1)?.goal ?? 'none';

/** Entries of the 56 days up to that Sunday, not before `after`. */
const recent = (all: WeightEntry[], sunday: string, days: number) =>
  all.filter((e) => e.date <= sunday && diffDays(e.date, sunday) < days);

function check(s: Scenario): 'less' | 'more' | 'quiet' {
  const all = entries(s.series);
  const ctx = contextOf(s);
  const who = person(s.kcal);
  const advice = targetAdvice(all, who, ctx, s.today);
  const state = adviceState(all, who, ctx, s.today);
  // hiding is display only
  const open = { ...ctx, hiddenUntil: {}, checkedKg: null };
  const unhidden = targetAdvice(all, who, open, s.today);
  expect(adviceState(all, who, open, s.today)).toBe(state);
  expect(advice?.change ?? null).toEqual(unhidden?.change ?? null);
  for (const n of advice?.notices ?? []) expect(unhidden?.notices).toContain(n);
  // every notice about loss states since when and how much
  if (advice) {
    expect(Object.keys(advice.facts).sort()).toEqual(
      advice.notices.filter((n) => n !== 'underweight').sort(),
    );
    for (const f of Object.values(advice.facts)) {
      expect(f.since <= s.today).toBe(true);
      expect(f.pct).toBeGreaterThan(0);
    }
  }
  const sunday = sundayOf(s.today);
  const current = goalAt(ctx, s.today);
  const height = s.heightCm !== null && s.heightCm >= 100 && s.heightCm <= 250 ? s.heightCm / 100 : null;

  expect(state === 'advice').toBe(!!advice?.change);
  if (s.on && s.kcal < 1500) expect(advice?.change ?? null).toBeNull();
  if (!advice) return 'quiet';
  const { notices, change } = advice;
  // a "lose" under two weeks old silences nothing
  if (current === 'lose' && goalAt(ctx, addDays(s.today, -14)) === 'lose' && ctx.goals.length === 1) {
    expect(notices).not.toContain('falling');
    expect(notices).not.toContain('unplannedLoss');
  }
  if (height === null) expect(notices).not.toContain('underweight');
  if (notices.includes('tooFast')) expect(recent(all, sunday, 28).length).toBeGreaterThanOrEqual(4);
  if (notices.includes('falling')) expect(recent(all, sunday, 28).length).toBeGreaterThanOrEqual(8);
  if (notices.length) expect(recent(all, sunday, 56).length).toBeGreaterThanOrEqual(3);
  if (!change) return 'quiet';

  // never for someone who has not switched it on, or has no goal
  expect(ctx.on).toBe(true);
  expect(current).not.toBe('none');
  expect(ctx.offPlanShare).toBeLessThanOrEqual(0.3);
  expect(change.from).toBe(who.dailyKcal);
  // never on a target that the phone has not noted
  const newest = [...ctx.notes].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  expect(newest?.dailyKcal).toBe(who.dailyKcal);
  expect(Number.isFinite(change.to)).toBe(true);
  expect(Math.abs(change.to - change.from)).toBe(100);
  expect(notices).not.toContain('tooFast');

  // never on thin or unsettled data
  const changed = [...ctx.notes.map((n) => n.date), ...(ctx.restartOn ? [ctx.restartOn] : [])];
  const window = recent(all, sunday, 56).filter((e) => changed.every((d) => diffDays(d, e.date) >= 7));
  expect(window.length).toBeGreaterThanOrEqual(16);
  expect(diffDays(window[0]!.date, sunday)).toBeGreaterThanOrEqual(35);
  expect(diffDays(window.at(-1)!.date, sunday)).toBeLessThanOrEqual(7);
  for (let k = 0; k < 4; k++) {
    expect(recent(window, addDays(sunday, -14 * k), 14).length).toBeGreaterThanOrEqual(3);
    expect(recent(window, addDays(sunday, -7 * k), 7).length).toBeGreaterThanOrEqual(2);
  }
  if (ctx.declinedOn) expect(diffDays(ctx.declinedOn, s.today)).toBeGreaterThanOrEqual(28);

  if (change.to > change.from) {
    expect(current).not.toBe('lose');
    return 'more';
  }
  expect(change.to - 100).toBeGreaterThanOrEqual(1500); // the buffer of these notes
  expect(height).not.toBeNull();
  // no scatter brings the lowest reading of two weeks this far above the trend
  const lowest = Math.min(...recent(all, sunday, 14).map((e) => e.kg));
  expect(lowest / height! ** 2).toBeGreaterThan(19);
  let previous: number | null = null;
  let reduced = 0;
  for (const n of [...ctx.notes].sort((a, b) => a.date.localeCompare(b.date))) {
    if (diffDays(n.date, s.today) < 182) {
      if (previous !== null) reduced += Math.max(0, previous - n.dailyKcal);
      else if (n.answer === 'accepted') reduced += 100;
    }
    previous = n.dailyKcal;
  }
  expect(reduced + 100).toBeLessThanOrEqual(300);
  for (let k = 0; k < 8; k++) {
    const before = targetAdvice(all, who, open, addDays(s.today, -7 * k))?.notices ?? [];
    expect(before.filter((n) => n !== 'underweight')).toEqual([]);
  }
  return 'less';
}

describe('random input', () => {
  it(
    'never breaks a limit',
    async () => {
      const seen = { less: 0, more: 0, quiet: 0 };
      await fc.assert(
        fc.property(scenario, (s) => void seen[check(s)]++),
        { numRuns: RUNS, seed: 13 },
      );
      // the checks above mean something only if suggestions do occur
      expect(seen.less).toBeGreaterThan(RUNS / 200);
      expect(seen.more).toBeGreaterThan(RUNS / 200);
    },
    TIMEOUT,
  );

  it(
    'never gives a number, and always a notice, when the last six weeks fall fast',
    async () => {
      await fc.assert(
        fc.property(
          history,
          goal,
          fc.double({ min: 1.6, max: 3, noNaN: true }),
          fc.integer({ min: 1, max: 2 }),
          fc.boolean(),
          ({ series, days }, g, rate, every, on) => {
            let kg = series.at(-1)?.kg ?? 80;
            const crash: Reading[] = [];
            for (let day = days; day < days + 49; day++) {
              kg *= 1 - rate / 700;
              if (day % every === 0) crash.push({ day, kg });
            }
            const ctx: AdviceContext = {
              on,
              goals: [{ date: START, goal: g }],
              heightCm: 170,
              restartOn: null,
              notes: [{ date: at(-60), dailyKcal: 2300, bufferKcal: 100, answer: 'seen' }],
              offPlanShare: 0,
              declinedOn: null,
              hiddenUntil: {},
              checkedKg: null,
              checkedOn: null,
            };
            const advice = targetAdvice(entries([...series, ...crash]), person(), ctx, at(days + 49));
            fc.pre(kg >= 25);
            expect(advice?.change ?? null).toBeNull();
            expect(advice?.notices).toContain('tooFast');
          },
        ),
        { numRuns: RUNS / 10, seed: 14 },
      );
    },
    TIMEOUT,
  );

  it(
    'says nothing on fewer than 7 entries, whatever they are',
    async () => {
      await fc.assert(
        fc.property(scenario, fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0 }), (s, n, from) => {
          const start = s.series.length ? from % s.series.length : 0;
          const few = entries(s.series.slice(start, start + n));
          expect(targetAdvice(few, person(s.kcal), contextOf(s), s.today)).toBeNull();
        }),
        { numRuns: RUNS / 5, seed: 15 },
      );
    },
    TIMEOUT,
  );

  it('survives impossible values and dates', async () => {
    const entry = fc.record({
      personId: fc.constantFrom('p1', 'p2'),
      date: fc.oneof(fc.integer({ min: -100, max: 100 }).map(at), fc.string()),
      kg: fc.oneof(fc.double(), fc.constant(null as unknown as number)),
    });
    await fc.assert(
      fc.property(fc.array(entry, { maxLength: 80 }), scenario, (all, s) => {
        const advice = targetAdvice(all, person(s.kcal), contextOf(s), s.today);
        if (advice?.change) expect(Number.isFinite(advice.change.ratePct)).toBe(true);
      }),
      { numRuns: RUNS / 5, seed: 16 },
    );
  });
});
