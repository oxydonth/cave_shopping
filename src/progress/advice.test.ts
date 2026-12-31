// privacy: sample-data
// Every guard of a suggestion at its boundary, on invented series.
import { describe, expect, it } from 'vitest';
import { adviceState, targetAdvice, unplannedTrend } from './advice.ts';
import type { AdviceContext, TargetNote } from './advice.ts';
import { at, context, entries, person } from './fixtures.testdata.ts';
import type { Reading } from './series.testdata.ts';
import { trendLine } from './trend.ts';

const TODAY = at(63); // a Monday; the week that counts ends on day 62

/** Every day, with a little regular scatter; `rate` in % per week. */
function line(rate: number, from = 0, to = 62, kg = 75): Reading[] {
  const out: Reading[] = [];
  for (let day = from; day <= to; day++) {
    const scatter = [0.1, -0.1, 0.05, -0.05][day % 4]!;
    out.push({ day, kg: Math.round((kg * (1 + (rate * day) / 700) + scatter) * 100) / 100 });
  }
  return out;
}

const only = (series: Reading[], days: number[]) => series.filter((p) => days.includes(p.day));
const without = (series: Reading[], from: number, to: number) =>
  series.filter((p) => p.day < from || p.day > to);

interface Case {
  series?: Reading[];
  ctx?: Partial<AdviceContext>;
  kcal?: number;
  today?: string;
}
function judge({ series = line(0.6), ctx = {}, kcal = 2300, today = TODAY }: Case = {}) {
  const args = [entries(series), person(kcal), { ...context('hold', 175, kcal), ...ctx }, today] as const;
  return {
    state: adviceState(...args),
    change: targetAdvice(...args)?.change ?? null,
    notices: targetAdvice(...args)?.notices ?? [],
  };
}
const note = (day: number, dailyKcal: number, answer: TargetNote['answer']): TargetNote => ({
  date: at(day),
  dailyKcal,
  bufferKcal: 100,
  answer,
});

describe('a suggestion', () => {
  it('lowers by 100 when the trend rises although the goal is to hold', () => {
    const { state, change, notices } = judge();
    expect(state).toBe('advice');
    expect(change).toMatchObject({ from: 2300, to: 2200, weeks: 8 });
    expect(change!.ratePct).toBeCloseTo(0.6, 1);
    expect(change!.rangePct[0]).toBeGreaterThan(0.2);
    expect(notices).toEqual([]);
  });

  it('raises by 100 when the trend falls a little', () => {
    expect(judge({ series: line(-0.35) }).change).toMatchObject({ to: 2400 });
  });

  it('never raises for the goal "lose"', () => {
    const ctx = { goals: context('lose').goals };
    expect(judge({ series: line(-0.6), ctx })).toMatchObject({ state: 'onTrack', change: null });
  });

  it('says on track or unclear without a change', () => {
    expect(judge({ series: line(0) }).state).toBe('onTrack');
    expect(judge({ series: line(0.22) }).state).toBe('unclear');
  });

  it('needs suggestions switched on and a goal', () => {
    expect(judge({ ctx: { on: false } })).toMatchObject({ state: 'off', change: null });
    expect(judge({ ctx: { goals: [] } })).toMatchObject({ state: 'noGoal', change: null });
    expect(judge({ ctx: { goals: context('none').goals } })).toMatchObject({ state: 'noGoal' });
  });

  it('reads only the entries of that person', () => {
    const other = entries(line(0.6), 'p2');
    expect(targetAdvice(other, person(), context('hold'), TODAY)).toBeNull();
    expect(adviceState(other, person(), context('hold'), TODAY)).toBe('tooLittleData');
  });
});

describe('the floor, the yearly room and the body', () => {
  it('keeps the planned food, the target less the buffer, at 1,500 or more', () => {
    expect(judge({ kcal: 1700 }).change).toMatchObject({ from: 1700, to: 1600 });
    expect(judge({ kcal: 1690 })).toMatchObject({ state: 'limitFloor', change: null });
  });

  it('names no number for a target already below the floor, not even "more"', () => {
    for (const series of [line(-0.35), line(0.6), []]) {
      expect(judge({ series, kcal: 1490 })).toMatchObject({ state: 'belowFloor', change: null });
    }
    expect(judge({ series: line(-0.35), kcal: 1500 }).change).toMatchObject({ to: 1600 });
  });

  it('counts reductions made by hand', () => {
    const notes = [note(-90, 2600, 'seen'), note(-60, 2300, 'seen')];
    expect(judge({ ctx: { notes } })).toMatchObject({ state: 'limitYear', change: null });
  });

  it('allows three accepted reductions in 26 weeks, not a fourth', () => {
    const two = [note(-90, 2500, 'seen'), note(-80, 2400, 'accepted'), note(-60, 2300, 'accepted')];
    expect(judge({ ctx: { notes: two } }).change).not.toBeNull();
    const three = [note(-90, 2600, 'seen'), note(-80, 2500, 'accepted'), ...two.slice(1)];
    expect(judge({ ctx: { notes: three } })).toMatchObject({ state: 'limitYear', change: null });
    const old = [note(-300, 2600, 'seen'), note(-200, 2500, 'accepted'), ...two.slice(1)];
    expect(judge({ ctx: { notes: old } }).change).not.toBeNull();
  });

  it('needs a height and a body mass index of 20', () => {
    const trend = trendLine(entries(line(0.6))).at(-1)!.kg;
    const height = (bmi: number) => 100 * Math.sqrt(trend / bmi);
    expect(judge({ ctx: { heightCm: height(20.01) } }).change).not.toBeNull();
    expect(judge({ ctx: { heightCm: height(19.99) } })).toMatchObject({ state: 'limitBmi', change: null });
    for (const heightCm of [null, 0, NaN, 1.75, 1750]) {
      expect(judge({ ctx: { heightCm } })).toMatchObject({ state: 'limitHeight', change: null });
    }
  });

  it('tells an underweight person, whatever the settings', () => {
    const heightCm = 212; // the trend is then at a body mass index below 18.5
    expect(judge({ ctx: { heightCm, on: false } }).notices).toContain('underweight');
    expect(judge({ ctx: { heightCm } }).change).toBeNull();
    expect(judge({ ctx: { heightCm: null } }).notices).toEqual([]);
  });
});

describe('thin data', () => {
  // two a week in the last four weeks, four in each older block
  const sparse = [8, 12, 16, 19, 22, 26, 30, 33, 35, 38, 42, 45, 49, 52, 56, 62];

  it('needs 16 entries', () => {
    // the first three only serve the week before, which has to say the same
    const series = only(line(0.8), [1, 3, 5, ...sparse]);
    expect(judge({ series }).change).not.toBeNull();
    const fifteen = series.filter((p) => p.day !== 12);
    expect(judge({ series: fifteen })).toMatchObject({ state: 'tooLittleData', change: null });
  });

  it('needs two entries in each of the last four weeks', () => {
    const series = without(line(0.8), 49, 55);
    expect(judge({ series })).toMatchObject({ state: 'tooLittleData', change: null });
    const one = line(0.8).filter((p) => p.day < 49 || p.day > 55 || p.day === 52);
    expect(judge({ series: one })).toMatchObject({ state: 'tooLittleData', change: null });
  });

  it('needs three entries in the oldest 14 days too', () => {
    expect(judge({ series: line(0.8, 19) })).toMatchObject({ state: 'tooLittleData' });
  });

  it('gives no suggestion across a gap of more than 14 days', () => {
    expect(judge({ series: without(line(0.8), 20, 34) })).toMatchObject({ change: null });
  });

  it('needs entries up to the last finished week', () => {
    // two in the last week are the stricter rule; the newest is then at most 6 days old
    expect(judge({ series: line(0.8, 0, 57) }).change).not.toBeNull();
    expect(judge({ series: line(0.8, 0, 56) })).toMatchObject({ state: 'tooLittleData', change: null });
    expect(judge({ series: line(0.8, 0, 54) })).toMatchObject({ state: 'tooLittleData', change: null });
  });

  it('ignores what was weighed after the last finished week', () => {
    const series = [...line(0.6), { day: 63, kg: 40 }];
    expect(judge({ series, today: at(69) })).toEqual(judge({ series: line(0.6), today: at(63) }));
  });

  it('does not depend on the calendar, also across a change of clocks', () => {
    const later = line(0.6).map((p) => ({ ...p, day: p.day + 77 })); // over the end of March
    const ctx = { goals: context('hold').goals, notes: context('hold').notes };
    expect(judge({ series: later, ctx, today: at(140) }).change).toEqual(judge().change);
  });
});

describe('a clear case', () => {
  const bent = (kg: (day: number) => number) => line(0).map((p) => ({ day: p.day, kg: p.kg + kg(p.day) }));
  const rise = (rate: number, days: number) => (75 * rate * days) / 700;

  it('needs the same answer twice in a row', () => {
    const series = bent((d) => rise(0.24, d) + (d >= 52 ? 0.3 : 0));
    expect(judge({ series })).toMatchObject({ state: 'unclear', change: null });
  });

  it('needs each half of the window to agree', () => {
    const series = bent((d) => rise(0.1, Math.min(d, 28)) + rise(0.6, Math.max(0, d - 28)));
    expect(judge({ series })).toMatchObject({ state: 'unclear', change: null });
  });

  it('needs the weeks to follow a straight line', () => {
    const series = bent((d) => rise(0.6, d) + (d >= 34 ? 1 : 0));
    expect(judge({ series })).toMatchObject({ state: 'unclear', change: null });
  });
});

describe('waiting', () => {
  it('starts again 7 days after "New scale or unusual weeks"', () => {
    const series = line(0.6, 0, 125);
    const ctx = { restartOn: at(20) };
    expect(judge({ ctx })).toMatchObject({ state: 'recentChange', change: null });
    expect(judge({ series, ctx, today: at(91) }).change).not.toBeNull();
  });

  it('counts from the seventh day after a change', () => {
    // the week before must have enough too, so the oldest block decides
    expect(judge({ ctx: { restartOn: at(4) } }).change).not.toBeNull();
    expect(judge({ ctx: { restartOn: at(5) } })).toMatchObject({ state: 'recentChange', change: null });
  });

  it('starts again after a change of goal', () => {
    const goals = [
      { date: at(-40), goal: 'gain' as const },
      { date: at(20), goal: 'hold' as const },
    ];
    expect(judge({ ctx: { goals } })).toMatchObject({ state: 'recentChange', change: null });
  });

  it('starts again when the other phone changed the target or the buffer', () => {
    // not yet noted by the owner's phone
    expect(judge({ ctx: { notes: context('hold').notes }, kcal: 2300 }).change).not.toBeNull();
    const unseen = judge({ kcal: 2400, ctx: { notes: context('hold', 175, 2300).notes } });
    expect(unseen).toMatchObject({ state: 'recentChange', change: null });
    const buffer = [{ ...note(-40, 2300, 'seen'), bufferKcal: 150 }];
    expect(judge({ ctx: { notes: buffer } })).toMatchObject({ state: 'recentChange' });
    // noted with the date of the change
    const notes = [note(-40, 2400, 'seen'), note(20, 2300, 'seen')];
    expect(judge({ ctx: { notes } })).toMatchObject({ state: 'recentChange', change: null });
  });

  it('says nothing while the history of the target is unknown', () => {
    expect(judge({ ctx: { notes: [] } })).toMatchObject({ state: 'recentChange', change: null });
  });

  it('is quiet for 28 days after "No thanks"', () => {
    expect(judge({ ctx: { declinedOn: at(36) } })).toMatchObject({ state: 'recentChange', change: null });
    expect(judge({ ctx: { declinedOn: at(35) } }).change).not.toBeNull();
  });

  it('needs at most 30% of meals off plan, and needs to know', () => {
    expect(judge({ ctx: { offPlanShare: 0.3 } }).change).not.toBeNull();
    for (const offPlanShare of [0.31, null, NaN]) {
      expect(judge({ ctx: { offPlanShare } })).toMatchObject({ state: 'offPlan', change: null });
    }
  });
});

describe('loss', () => {
  it('gives no number while it is too fast, whatever the goal', () => {
    for (const goal of ['lose', 'hold', 'gain'] as const) {
      const result = judge({ series: line(-1.6), ctx: { goals: context(goal).goals } });
      expect(result).toMatchObject({ state: 'recentLoss', change: null });
      expect(result.notices).toContain('tooFast');
      expect(result.notices).not.toContain('falling');
    }
  });

  it('tells a fall and may suggest more beside it', () => {
    const result = judge({ series: line(-0.8) });
    expect(result.notices).toEqual(['falling']);
    expect(result.change).toMatchObject({ to: 2400 });
    expect(judge({ series: line(-0.8), ctx: { goals: context('lose').goals } }).notices).toEqual([]);
  });

  it('does not lower within 8 weeks of a notice about loss', () => {
    // down 1.6% a week for six weeks, then up again
    const down = line(-1.6, 0, 41);
    const from = down.at(-1)!.kg;
    const up = line(0.8, 0, 70, from).map((p) => ({ ...p, day: p.day + 42 }));
    const result = judge({ series: [...down, ...up], today: at(105) });
    expect(result).toMatchObject({ state: 'recentLoss', change: null });
  });

  it('does not report a planned loss on the day the goal changes', () => {
    const goals = [
      { date: at(-40), goal: 'lose' as const },
      { date: at(64), goal: 'hold' as const },
    ];
    // the change is after the last finished week
    expect(judge({ series: line(-0.8), ctx: { goals }, today: at(65) }).notices).toEqual([]);
  });

  it('counts from the day "lose" ended, not from 180 days before', () => {
    const down = line(-0.7, 0, 83);
    const flat = line(0, 84, 139, down.at(-1)!.kg);
    const goals = [
      { date: at(-40), goal: 'lose' as const },
      { date: at(84), goal: 'hold' as const },
    ];
    const ctx = { goals };
    expect(judge({ series: [...down, ...flat], ctx, today: at(140) }).notices).toEqual([]);
    const further = [...down, ...line(-0.8, 84, 139, down.at(-1)!.kg + (0.8 * 84 * 68) / 700)];
    expect(judge({ series: further, ctx, today: at(140) }).notices).toContain('unplannedLoss');
  });

  it('reports a loss that nobody planned, also without suggestions', () => {
    const series = line(-0.6, 0, 111);
    const result = judge({ series, ctx: { on: false, restartOn: at(100) }, today: at(112) });
    expect(result.notices).toContain('unplannedLoss');
  });

  it('never changes its input', () => {
    const freeze = <T>(value: T): T => {
      if (value && typeof value === 'object') Object.values(value).forEach(freeze);
      return Object.freeze(value);
    };
    const who = freeze(person());
    expect(() => targetAdvice(freeze(entries(line(0.6))), who, freeze(context('hold')), TODAY)).not.toThrow();
    expect(who.dailyKcal).toBe(2300);
  });
});

describe('one bad value', () => {
  const trend = () => trendLine(entries(line(0.6))).at(-1)!.kg;
  const lastTimes = (series: Reading[], factor: number) =>
    series.map((p, i) => (i === series.length - 1 ? { ...p, kg: p.kg * factor } : p));

  it('cannot lift a body mass index over the limit for "less"', () => {
    const heightCm = 100 * Math.sqrt(trend() / 19);
    const result = judge({ series: lastTimes(line(0.6), 1.3), ctx: { heightCm } });
    expect(result).toMatchObject({ state: 'limitBmi', change: null });
  });

  it('cannot hide that somebody is underweight', () => {
    const heightCm = 100 * Math.sqrt(trend() / 18);
    expect(judge({ series: lastTimes(line(0.6), 1.3), ctx: { heightCm } }).notices).toContain('underweight');
  });

  const goals = [
    { date: at(-40), goal: 'lose' as const },
    { date: at(60), goal: 'hold' as const },
  ];

  it('on the day "lose" ended cannot hide a further loss', () => {
    const before = line(0, 0, 60).map((p) => (p.day === 60 ? { ...p, kg: p.kg * 0.75 } : p));
    const after = line(0, 61, 111, 75 * 0.94);
    const result = judge({ series: [...before, ...after], ctx: { goals }, today: at(112) });
    expect(result.notices).toContain('unplannedLoss');
  });

  it('a pause before "lose" ended does not hide a further loss', () => {
    const series = [...line(0, 0, 40), ...line(0, 90, 111, 75 * 0.9)];
    const result = judge({ series, ctx: { goals }, today: at(112) });
    expect(result.notices).toContain('unplannedLoss');
  });
});

describe('faults found in review', () => {
  it('never says "on track" beside a notice', () => {
    const series = line(0, 0, 62);
    const heightCm = 100 * Math.sqrt(75 / 18);
    expect(judge({ series, ctx: { heightCm } })).toMatchObject({ state: 'limitBmi' });
    const lost = [...line(0, -100, -30, 85), ...series];
    expect(judge({ series: lost })).toMatchObject({ state: 'recentLoss', notices: ['unplannedLoss'] });
  });

  it('counts a reduction that "seen" wrote over on the same day', () => {
    const notes = [
      note(-90, 2600, 'seen'),
      note(-80, 2500, 'accepted'),
      note(-70, 2400, 'accepted'),
      note(-60, 2300, 'seen'),
    ];
    expect(judge({ ctx: { notes } })).toMatchObject({ state: 'limitYear', change: null });
  });
});

describe('accepted_from', () => {
  it('keeps a reduction that "seen" wrote over, also without an earlier note', () => {
    const notes = [
      { ...note(-80, 2500, 'seen'), acceptedFrom: 2600 },
      { ...note(-70, 2400, 'seen'), acceptedFrom: 2500 },
      { ...note(-60, 2300, 'seen'), acceptedFrom: 2400 },
    ];
    expect(judge({ ctx: { notes } })).toMatchObject({ state: 'limitYear', change: null });
    expect(judge({ ctx: { notes: notes.slice(1) } }).change).not.toBeNull();
  });
});

describe('hiding a notice', () => {
  const series = line(-0.8);
  const falling = (ctx: Partial<AdviceContext>) => judge({ series, ctx }).notices;

  it('hides it before the stored day only', () => {
    expect(falling({ hiddenUntil: { falling: at(64) } })).toEqual([]);
    expect(falling({ hiddenUntil: { falling: at(63) } })).toEqual(['falling']);
    expect(falling({ hiddenUntil: { tooFast: at(90) } })).toEqual(['falling']);
  });

  it('is display only: a hidden notice still blocks "less", a number and "on track"', () => {
    const hiddenUntil = { tooFast: at(90), unplannedLoss: at(90), falling: at(90), underweight: at(90) };
    expect(judge({ series: line(-1.6), ctx: { hiddenUntil } })).toMatchObject({
      state: 'recentLoss',
      change: null,
      notices: [],
    });
    const lost = [...line(0, -100, -30, 85), ...line(0)];
    expect(judge({ series: lost, ctx: { hiddenUntil } })).toMatchObject({ state: 'recentLoss', notices: [] });
    const up = [...line(0, -100, -30, 85), ...line(0.6)];
    expect(judge({ series: up, ctx: { hiddenUntil } })).toMatchObject({ change: null });
  });

  it('after "I have had this checked" tells an unplanned loss again 2% lower', () => {
    const lost = [...line(0, -100, -30, 85), ...line(0)];
    const ctx = context('hold');
    const checkedKg = unplannedTrend(entries(lost), person(), ctx, TODAY)!;
    expect(judge({ series: lost, ctx: { checkedKg, checkedOn: at(60) } }).notices).toEqual([]);
    expect(judge({ series: lost, ctx: { checkedKg: checkedKg / 0.979, checkedOn: at(60) } }).notices).toEqual(
      ['unplannedLoss'],
    );
    expect(judge({ series: lost, ctx: { checkedKg: checkedKg / 0.981, checkedOn: at(60) } }).notices).toEqual(
      [],
    );
  });
});

describe('few weigh-ins', () => {
  // once a week, losing `rate` % a week
  const weekly = (rate: number) => line(rate, 0, 62).filter((p) => p.day % 7 === 6);
  const lose = { goals: context('lose').goals };

  it('tells a fast loss after four weekly weigh-ins, twice in a row', () => {
    expect(judge({ series: weekly(-2), ctx: lose }).notices).toEqual(['tooFast']);
    expect(judge({ series: weekly(-0.5), ctx: lose }).notices).toEqual([]);
  });

  it('is not misled by one mistyped value', () => {
    for (let wrong = 0; wrong < 9; wrong++) {
      for (const factor of [0.75, 1.3]) {
        const series = weekly(0).map((p, i) => (i === wrong ? { ...p, kg: p.kg * factor } : p));
        expect(judge({ series, ctx: lose }).notices).not.toContain('tooFast');
      }
    }
  });

  it('needs four entries over 21 days', () => {
    const five = weekly(-2).filter((p) => p.day >= 34);
    expect(judge({ series: five, ctx: lose }).notices).toEqual(['tooFast']);
    const four = five.slice(1); // three on the Sunday before
    expect(judge({ series: four, ctx: lose }).notices).toEqual([]);
  });
});

describe('a short "lose"', () => {
  const series = [...line(0, -100, -30, 85), ...line(0)];
  // 8% down within a phase of "lose" that begins on day 20
  const within = [...line(0, -100, 20), ...line(0, 21, 62, 69)];
  const flip = (from: number, days: number) => ({
    goals: [
      { date: at(-200), goal: 'hold' as const },
      { date: at(from), goal: 'lose' as const },
      { date: at(from + days), goal: 'hold' as const },
    ],
  });

  it('under 14 days neither ends nor restarts the other checks', () => {
    for (const days of [1, 13]) {
      expect(judge({ series: within, ctx: flip(20, days) }).notices).toContain('unplannedLoss');
    }
    expect(judge({ series: within, ctx: flip(20, 14) }).notices).toEqual([]);
  });

  it('under 14 days so far does not silence them', () => {
    const goals = flip(58, 5).goals.slice(0, 2);
    expect(judge({ series, ctx: { goals } }).notices).toContain('unplannedLoss');
  });
});

describe('regaining after a loss', () => {
  // 10% down, level for three months, then up 0.6% a week
  const series = (up: number) => [
    ...line(0, 0, 30),
    ...line(0, 31, 90, 67.5),
    ...line(0, 91, 200, 67.5),
    ...line(up, 0, 62, 67.5).map((p) => ({ ...p, day: p.day + 201 })),
  ];

  it('gets no "less" while the trend is 5% or more under its highest level', () => {
    expect(judge({ series: series(0.4), today: at(264) })).toMatchObject({ change: null });
    expect(adviceState(entries(series(0.4)), person(), context('hold'), at(264))).toBe('recentLoss');
  });

  it('gets one once the trend is back within 5%', () => {
    const back = [...line(0, 0, 30, 70), ...series(0.6).filter((p) => p.day > 30)];
    expect(judge({ series: back, today: at(264) }).change).toMatchObject({ to: 2200 });
  });
});

describe('second review', () => {
  const lose = { goals: context('lose').goals };

  it('lets "I have had this checked" expire after 180 days, or once regained', () => {
    // weighed again only long after the check, so nothing since shows a higher weight
    const lost = [...line(0, -200, -125, 85), ...line(0, 20, 62)];
    const checkedKg = 75.1;
    const stored = (day: number) => ({ checkedKg, checkedOn: at(day) });
    expect(judge({ series: lost, ctx: stored(-116) }).notices).toEqual([]);
    expect(judge({ series: lost, ctx: stored(-117) }).notices).toEqual(['unplannedLoss']);
    expect(judge({ series: lost, ctx: stored(64) }).notices).toEqual(['unplannedLoss']);
    expect(judge({ series: lost, ctx: { checkedKg } }).notices).toEqual(['unplannedLoss']);
    // regained after the check, then lost again
    const again = [
      ...line(0, -200, -100, 85),
      ...line(0, -99, -60, 75),
      ...line(0, -59, -20, 80),
      ...line(0, -19, 62, 74.5),
    ];
    expect(judge({ series: again, ctx: stored(-70) }).notices).toEqual(['unplannedLoss']);
  });

  it('never says "on track" for "lose" below a body mass index of 20', () => {
    const heightCm = 100 * Math.sqrt(72 / 19);
    const result = judge({ series: line(-0.5), ctx: { ...lose, heightCm } });
    expect(result).toMatchObject({ state: 'limitBmi', change: null });
  });

  it('ignores a date to hide until that is more than 28 days ahead', () => {
    const fast = (day: number) =>
      judge({ series: line(-2), ctx: { ...lose, hiddenUntil: { tooFast: at(day) } } }).notices;
    expect(fast(63 + 28)).toEqual([]);
    expect(fast(63 + 29)).toEqual(['tooFast']);
  });

  it('judges a past week with the goals known then', () => {
    // 6% down under "hold"; "lose" from day 140 on, which lasts
    const series = [...line(0, 0, 99, 85), ...line(-1, 0, 41, 85), ...line(0, 0, 70, 79.9)].map((p, i) => ({
      day: i,
      kg: p.kg,
    }));
    const goals = [
      { date: at(-40), goal: 'hold' as const },
      { date: at(140), goal: 'lose' as const },
    ];
    expect(judge({ series, ctx: { goals }, today: at(150) }).notices).toContain('unplannedLoss');
    expect(judge({ series, ctx: { goals }, today: at(203) })).toMatchObject({
      state: 'recentLoss',
      change: null,
    });
  });

  it('tells a fast loss from a weigh-in every 10 days', () => {
    const tens = (rate: number) => line(rate, 0, 62).filter((p) => p.day % 10 === 2);
    expect(judge({ series: tens(-3), ctx: { ...lose, heightCm: null } }).notices).toEqual(['tooFast']);
    expect(judge({ series: tens(-0.5), ctx: lose }).notices).toEqual([]);
  });

  it('compares "hold" with the highest trend of a whole year', () => {
    const series = [
      ...line(0, 0, 90, 75),
      ...line(0, 91, 320, 67.5),
      ...line(0.5, 0, 62, 67.5).map((p) => ({ ...p, day: p.day + 321 })),
    ];
    expect(judge({ series, today: at(384) })).toMatchObject({ state: 'recentLoss', change: null });
  });

  it('adds up what is lost outside "lose", however often the goal changes', () => {
    const series = line(-0.7, 0, 250, 80);
    const goals = [{ date: at(-200), goal: 'hold' as 'hold' | 'lose' }];
    for (let day = 20; day < 250; day += 28) {
      goals.push({ date: at(day), goal: 'lose' }, { date: at(day + 14), goal: 'hold' });
    }
    expect(judge({ series, ctx: { goals }, today: at(245) }).notices).toContain('unplannedLoss');
    // the weight fell by more than this since `since`: the times of "lose" are left out
    const ctx = { ...context('hold'), goals };
    const found = targetAdvice(entries(series), person(), ctx, at(245))!;
    expect(found.facts.unplannedLoss).toMatchObject({ summed: true });
  });

  it('states since when and how much', () => {
    const facts = (series: Reading[], ctx = context('hold')) =>
      targetAdvice(entries(series), person(), ctx, TODAY)!.facts;
    const lost = [...line(0, -100, -30, 85), ...line(0)];
    expect(facts(lost).unplannedLoss!.pct).toBeCloseTo(11.8, 0);
    expect(facts(lost).unplannedLoss!.since < TODAY).toBe(true);
    expect(facts(lost).unplannedLoss).not.toHaveProperty('summed');
    const falling = facts(line(-0.8, 34)).falling!;
    expect(falling.since).toBe(at(35));
    expect(falling.pct).toBeCloseTo(0.86, 1);
    expect(facts(line(-2)).tooFast).toMatchObject({ since: at(35) });
  });
});
