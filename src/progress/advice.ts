// Notices about weight loss and suggestions for the daily target (WP-13,
// section 3). Pure. Every doubt ends in silence about the target; a notice about
// loss is never silenced by a setting.
//
// Everything is evaluated for the last finished week (up to Sunday), so the day
// the app is opened does not matter.
import { addDays, weekday } from '../domain/dates.ts';
import type { DateStr, Person, WeightEntry } from '../domain/types.ts';
import {
  dayNumber,
  fitSlope,
  median,
  points,
  robustLevel,
  TREND,
  trendAcrossGaps,
  trendAt,
} from './trend.ts';
import type { Point, Slope } from './trend.ts';

export const LIMITS = {
  // the window of a suggestion
  windowDays: 56,
  blockDays: 14,
  halfDays: 28,
  settleDays: 7, // after a change of target, buffer or goal, and after "restart"
  minEntries: 16,
  minSpanDays: 35,
  minPerBlock: 3,
  recentWeeks: 4,
  minPerWeek: 2,
  newestDays: 7,
  maxGapDays: TREND.gapDays,
  // zones, in % of body weight per week: outside them a change is suggested
  zones: {
    lose: { lessAbove: -0.25, moreBelow: null },
    hold: { lessAbove: 0.2, moreBelow: -0.2 },
    gain: { lessAbove: 0.5, moreBelow: 0.1 },
  },
  straightPct: 0.7, // most that neighbouring blocks may differ from a straight line
  maxOffPlanShare: 0.3,
  declinedDays: 28,
  // the target
  stepKcal: 100,
  floorKcal: 1500,
  reductionDays: 182,
  maxReductionKcal: 300,
  lossFreeWeeks: 8,
  minBmiForLess: 20,
  minHeightCm: 100, // privacy-allow: body-data (the plausible range, nobody's height)
  maxHeightCm: 250, // privacy-allow: body-data
  // notices
  lossDays: 28,
  lossEntries: 8,
  lossSpanDays: 18,
  sparseEntries: 4, // fewer than lossEntries: for someone who weighs about weekly
  sparseSpanDays: 21,
  sparseMargin: 1.5, // and how much steeper than the limit their slope must be
  shortLoseDays: 14, // a shorter "lose" neither ends nor restarts the other checks
  regainDays: 182, // no "less" for "hold" and "gain" while this far
  regainPct: 5, // below the highest level of these days
  tooFastPct: 1,
  tooFastKg: 1,
  fallingPct: 0.5,
  fallingRangePct: 0.2,
  unplannedPct: 5,
  unplannedDays: 180,
  checkedAgainPct: 2, // a checked unplanned loss is told again after this much more
  unplannedNewestDays: 14,
  underweightBmi: 18.5,
  underweightNewestDays: 14,
} as const;

export type Goal = 'none' | 'lose' | 'hold' | 'gain';
export interface TargetNote {
  date: DateStr;
  dailyKcal: number;
  bufferKcal: number;
  answer: 'accepted' | 'seen';
  acceptedFrom?: number | null; // the target before an accepted reduction; a later `seen` keeps it
}
export interface AdviceContext {
  on: boolean;
  goals: { date: DateStr; goal: Goal }[];
  heightCm: number | null;
  restartOn: DateStr | null;
  notes: TargetNote[];
  offPlanShare: number | null; // eaten out or skipped ÷ all planned meals, last 56 days
  declinedOn: DateStr | null; // the last "No thanks"
  // Hiding is display only: a hidden notice still counts everywhere else.
  hiddenUntil: Partial<Record<Notice, DateStr | null>>; // "Hide for 4 weeks": hidden before that day
  checkedKg: number | null; // "I have had this checked": unplannedTrend() at that time
}
export type Notice = 'tooFast' | 'falling' | 'unplannedLoss' | 'underweight';
export interface Advice {
  notices: Notice[];
  change: { from: number; to: number; ratePct: number; rangePct: [number, number]; weeks: number } | null;
}
export type AdviceState =
  | 'off'
  | 'noGoal'
  | 'tooLittleData'
  | 'recentChange'
  | 'unclear'
  | 'recentLoss'
  | 'offPlan'
  | 'limitHeight' // "less" is not possible: no height,
  | 'limitBmi' // a body mass index that is too low,
  | 'limitFloor' // a target at the floor,
  | 'limitYear' // or the reductions of the last 26 weeks
  | 'onTrack'
  | 'belowFloor' // the target is under the floor: no number, medical care
  | 'advice';

type Direction = -1 | 0 | 1; // less, nothing, more

interface Data {
  list: Point[]; // this person's entries up to the Sunday
  goals: { day: number; goal: Goal }[]; // sorted
  heightM: number | null;
  sunday: number;
  today: number;
}

const byDate = <T extends { date: DateStr }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

function prepare(entries: readonly WeightEntry[], person: Person, ctx: AdviceContext, today: DateStr): Data {
  const sunday = dayNumber(addDays(today, -weekday(today)));
  const height = ctx.heightCm;
  return {
    list: points(entries.filter((e) => e.personId === person.id)).filter((p) => p.day <= sunday),
    goals: byDate(ctx.goals)
      .filter((g) => g.date <= today)
      .map((g) => ({ day: dayNumber(g.date), goal: g.goal })),
    heightM:
      height !== null && height >= LIMITS.minHeightCm && height <= LIMITS.maxHeightCm ? height / 100 : null,
    sunday,
    today: dayNumber(today),
  };
}

/**
 * The goals without the phases of "lose" that lasted, up to `today`, less than
 * two weeks.
 */
function lasting(goals: Data['goals'], today: number): Data['goals'] {
  const starts = goals.filter((g, i) => g.goal !== goals[i - 1]?.goal);
  return starts.filter(
    (g, i) => g.goal !== 'lose' || (starts[i + 1]?.day ?? today) - g.day >= LIMITS.shortLoseDays,
  );
}

/** The newest goal row up to that day. */
const goalOn = (goals: Data['goals'], day: number): Goal =>
  goals.findLast((g) => g.day <= day)?.goal ?? 'none';

/** The last day up to `day` on which the goal stopped being "lose". */
function loseEnded(goals: Data['goals'], day: number): number | null {
  let ended: number | null = null;
  let before: Goal = 'none';
  for (const g of goals) {
    if (g.day > day) break;
    if (before === 'lose' && g.goal !== 'lose') ended = g.day;
    before = g.goal;
  }
  return ended;
}

const between = (list: readonly Point[], after: number, upTo: number) =>
  list.filter((p) => p.day > after && p.day <= upTo);

/** The entries of the last 28 days, if the newest is recent and they span `spanDays`. */
function lossWindow(
  list: readonly Point[],
  sunday: number,
  entries: number,
  spanDays: number,
): Point[] | null {
  const w = between(list, sunday - LIMITS.lossDays, sunday);
  if (w.length < entries) return null;
  const last = w.at(-1)!.day;
  return last - w[0]!.day < spanDays || sunday - last > LIMITS.newestDays ? null : w;
}

/** The slope of the last 28 days, only if the data suffices for a notice. */
function lossSlope(list: readonly Point[], sunday: number): Slope | null {
  const w = lossWindow(list, sunday, LIMITS.lossEntries, LIMITS.lossSpanDays);
  return w && fitSlope(w, sunday);
}

const tooSteep = (pct: number, level: number) =>
  pct < -Math.min(LIMITS.tooFastPct, (100 * LIMITS.tooFastKg) / level);

/**
 * With enough entries the whole range must be too steep. With only a few the
 * range says little, so the slope must stay too steep without any one of them:
 * one mistyped value then raises no notice.
 */
function fastOn(data: Data, sunday: number): boolean {
  const s = lossSlope(data.list, sunday);
  if (s) return tooSteep(s.highPct, s.level);
  const few = lossWindow(data.list, sunday, LIMITS.sparseEntries, LIMITS.sparseSpanDays);
  if (!few || few.length >= LIMITS.lossEntries) return false;
  return [-1, ...few.keys()].every((left) => {
    const fit = fitSlope(
      few.filter((_, i) => i !== left),
      sunday,
    );
    // with all of them the margin, without any one the limit itself
    return !!fit && tooSteep(left < 0 ? fit.pct / LIMITS.sparseMargin : fit.pct, fit.level);
  });
}

const tooFast = (data: Data, sunday: number) => fastOn(data, sunday) && fastOn(data, sunday - 7);

function fallingOn(data: Data, sunday: number, since: number | null): boolean {
  const list = since === null ? data.list : data.list.filter((p) => p.day >= since);
  const s = lossSlope(list, sunday);
  return !!s && s.pct <= -LIMITS.fallingPct && s.highPct < -LIMITS.fallingRangePct;
}

/** The lower of the fitted trend and the robust level, so that one high reading hides nothing. */
function lower(data: Data, at: number, fitted: number | null): number | null {
  return fitted === null ? null : Math.min(fitted, robustLevel(data.list, at)!);
}

/** The value of today's side of that check, in kg. */
function unplannedCurrent(data: Data, sunday: number): number | null {
  const now = data.list.findLastIndex((p) => p.day <= sunday);
  return now < 0 ? null : lower(data, now, trendAcrossGaps(data.list, now));
}

/**
 * Over 5% below the level of 180 days before, or of the day "lose" ended,
 * whichever is later; if there is none on that day, the first one after it.
 * The trend runs across gaps. The reference is robust, so that one mistyped
 * entry cannot hide a loss.
 */
function unplannedOn(data: Data, sunday: number, ended: number | null): boolean {
  const list = data.list;
  const now = list.findLastIndex((p) => p.day <= sunday);
  if (now < 0 || sunday - list[now]!.day > LIMITS.unplannedNewestDays) return false;
  const current = unplannedCurrent(data, sunday);
  if (current === null) return false;
  const ref = Math.max(sunday - LIMITS.unplannedDays, ended ?? -Infinity);
  let at = list.findLastIndex((p) => p.day <= ref);
  if (at < 0 || trendAcrossGaps(list, at) === null)
    at = list.findIndex((p, i) => p.day > ref && i <= now && trendAcrossGaps(list, i) !== null);
  const reference = robustLevel(list, at);
  return reference !== null && current < reference * (1 - LIMITS.unplannedPct / 100);
}

/** Level in kg, only if recent enough to say something about today. */
function recentLevel(data: Data, sunday: number): number | null {
  const now = data.list.findLastIndex((p) => p.day <= sunday);
  if (now < 0 || sunday - data.list[now]!.day > LIMITS.underweightNewestDays) return null;
  return lower(data, now, trendAt(data.list, now));
}

/** The notices about loss for one Sunday, with the goals as they stood on `asOf`. */
function lossNotices(data: Data, sunday: number, asOf: number): Notice[] {
  const notices: Notice[] = [];
  const fast = tooFast(data, sunday);
  if (fast) notices.push('tooFast');
  const goals = lasting(data.goals, data.today);
  if (goalOn(goals, asOf) !== 'lose') {
    const ended = loseEnded(goals, asOf);
    if (!fast && fallingOn(data, sunday, ended) && fallingOn(data, sunday - 7, ended))
      notices.push('falling');
    if (unplannedOn(data, sunday, ended) && unplannedOn(data, sunday - 7, ended))
      notices.push('unplannedLoss');
  }
  return notices;
}

function notices(data: Data, today: number): Notice[] {
  const found = lossNotices(data, data.sunday, today);
  const kg = recentLevel(data, data.sunday);
  if (kg !== null && data.heightM !== null && kg / data.heightM ** 2 < LIMITS.underweightBmi)
    found.push('underweight');
  return found;
}

/** The window of one Sunday, or null while it holds too little to say anything. */
function windowOf(data: Data, sunday: number, since: number): Point[] | null {
  const w = between(data.list, sunday - LIMITS.windowDays, sunday).filter((p) => p.day >= since);
  if (w.length < LIMITS.minEntries) return null;
  const last = w.at(-1)!.day;
  if (last - w[0]!.day < LIMITS.minSpanDays || sunday - last > LIMITS.newestDays) return null;
  for (let k = 0; k < LIMITS.windowDays / LIMITS.blockDays; k++) {
    const end = sunday - k * LIMITS.blockDays;
    if (between(w, end - LIMITS.blockDays, end).length < LIMITS.minPerBlock) return null;
  }
  for (let k = 0; k < LIMITS.recentWeeks; k++) {
    if (between(w, sunday - 7 * k - 7, sunday - 7 * k).length < LIMITS.minPerWeek) return null;
  }
  if (w.some((p, i) => i > 0 && p.day - w[i - 1]!.day > LIMITS.maxGapDays)) return null;
  return w;
}

/** Whether, after the slope is removed, neighbouring blocks stay close together. */
function straight(w: readonly Point[], sunday: number, s: Slope): boolean {
  const medians: number[] = [];
  for (let k = 0; k < LIMITS.windowDays / LIMITS.blockDays; k++) {
    const end = sunday - k * LIMITS.blockDays;
    const block = between(w, end - LIMITS.blockDays, end);
    medians.push(median(block.map((p) => p.kg - s.kgPerDay * (p.day - sunday))));
  }
  return medians.every(
    (m, i) => i === 0 || (Math.abs(m - medians[i - 1]!) / s.level) * 100 <= LIMITS.straightPct,
  );
}

/** The whole range and each half must lie outside the goal's zone. */
function direction(w: readonly Point[], sunday: number, goal: Exclude<Goal, 'none'>): Direction {
  const s = fitSlope(w, sunday);
  const half = sunday - LIMITS.halfDays;
  const first = fitSlope(
    w.filter((p) => p.day <= half),
    half,
  );
  const second = fitSlope(
    w.filter((p) => p.day > half),
    sunday,
  );
  if (!s || !first || !second || !straight(w, sunday, s)) return 0;
  const { lessAbove, moreBelow } = LIMITS.zones[goal];
  if (s.lowPct > lessAbove && first.pct > lessAbove && second.pct > lessAbove) return -1;
  if (moreBelow !== null && s.highPct < moreBelow && first.pct < moreBelow && second.pct < moreBelow)
    return 1;
  return 0;
}

/** The first day that may count: a week after the last change of anything. */
function windowStart(data: Data, ctx: AdviceContext): number {
  const changes = ctx.notes.map((n) => dayNumber(n.date));
  let before: Goal | null = null;
  for (const g of byDate(ctx.goals)) {
    if (g.goal !== before) changes.push(dayNumber(g.date));
    before = g.goal;
  }
  if (ctx.restartOn !== null) changes.push(dayNumber(ctx.restartOn));
  return changes.reduce((max, day) => Math.max(max, day + LIMITS.settleDays), -Infinity);
}

/** Every reduction of the last 26 weeks, however it was made or noted, in kcal. */
function reductions(ctx: AdviceContext, today: number): number {
  let previous: number | null = null;
  let sum = 0;
  for (const note of byDate(ctx.notes)) {
    if (dayNumber(note.date) > today - LIMITS.reductionDays) {
      const from = Math.max(previous ?? -Infinity, note.acceptedFrom ?? -Infinity);
      if (from > -Infinity) sum += Math.max(0, from - note.dailyKcal);
      // Without an earlier value the step that was offered is assumed.
      else if (note.answer === 'accepted') sum += LIMITS.stepKcal;
    }
    previous = note.dailyKcal;
  }
  return sum;
}

/** Still well below the highest level of the last half year: regaining after a loss. */
function regaining(data: Data): boolean {
  const current = recentLevel(data, data.sunday);
  if (current === null) return false;
  let highest = -Infinity;
  for (let day = data.sunday; day > data.sunday - LIMITS.regainDays; day -= 7) {
    const at = data.list.findLastIndex((p) => p.day <= day);
    // one entry alone may be a typo
    if (at < TREND.levelEntries - 1 || data.list[at]!.day <= data.sunday - LIMITS.regainDays) break;
    highest = Math.max(highest, robustLevel(data.list, at)!);
  }
  return current <= highest * (1 - LIMITS.regainPct / 100);
}

function mayLower(data: Data, person: Person, ctx: AdviceContext, goal: Goal, today: number): AdviceState {
  // Raw notices: one that the person has hidden counts too.
  for (let k = 0; k < LIMITS.lossFreeWeeks; k++) {
    const sunday = data.sunday - 7 * k;
    if (lossNotices(data, sunday, sunday).length) return 'recentLoss';
  }
  if (goal !== 'lose' && regaining(data)) return 'recentLoss';
  // Planned meals aim at the target less the buffer: the floor holds for them.
  const planned = person.dailyKcal - Math.max(0, person.bufferKcal);
  if (!(planned - LIMITS.stepKcal >= LIMITS.floorKcal)) return 'limitFloor';
  if (!(reductions(ctx, today) + LIMITS.stepKcal <= LIMITS.maxReductionKcal)) return 'limitYear';
  if (data.heightM === null) return 'limitHeight';
  const kg = recentLevel(data, data.sunday);
  if (kg === null) return 'tooLittleData';
  return kg / data.heightM ** 2 >= LIMITS.minBmiForLess ? 'advice' : 'limitBmi';
}

function suggestion(
  data: Data,
  person: Person,
  ctx: AdviceContext,
  todayDate: DateStr,
): { state: AdviceState; change: Advice['change'] } {
  const no = (state: AdviceState) => ({ state, change: null });
  if (ctx.on !== true) return no('off');
  const today = dayNumber(todayDate);
  // Not even "more": a number for such a target belongs to medical care.
  if (person.dailyKcal < LIMITS.floorKcal) return no('belowFloor');
  const goal = goalOn(data.goals, today);
  if (goal === 'none') return no('noGoal');

  // A target that the notes do not know yet was changed at some unknown time.
  const newest = byDate(ctx.notes).at(-1);
  if (!newest || newest.dailyKcal !== person.dailyKcal || newest.bufferKcal !== person.bufferKcal)
    return no('recentChange');
  if (ctx.declinedOn !== null && dayNumber(ctx.declinedOn) > today - LIMITS.declinedDays)
    return no('recentChange');

  const since = windowStart(data, ctx);
  const w = windowOf(data, data.sunday, since);
  if (!w) return no(windowOf(data, data.sunday, -Infinity) ? 'recentChange' : 'tooLittleData');
  if (ctx.offPlanShare === null || !(ctx.offPlanShare <= LIMITS.maxOffPlanShare)) return no('offPlan');
  if (tooFast(data, data.sunday)) return no('recentLoss');

  const s = fitSlope(w, data.sunday)!;
  const way = direction(w, data.sunday, goal);
  if (way === 0) {
    const { lessAbove, moreBelow } = LIMITS.zones[goal];
    const inside = s.pct <= lessAbove && (moreBelow === null || s.pct >= moreBelow);
    if (!inside) return no('unclear');
    // "On track" never stands beside a notice.
    const found = notices(data, today);
    if (found.some((n) => n !== 'underweight')) return no('recentLoss');
    return no(found.length ? 'limitBmi' : 'onTrack');
  }
  // The same answer twice in a row.
  const earlier = windowOf(data, data.sunday - 7, since);
  if (!earlier) return no(windowOf(data, data.sunday - 7, -Infinity) ? 'recentChange' : 'tooLittleData');
  if (direction(earlier, data.sunday - 7, goal) !== way || tooFast(data, data.sunday - 7))
    return no('unclear');
  if (way === -1) {
    const state = mayLower(data, person, ctx, goal, today);
    if (state !== 'advice') return no(state);
  }
  if (!Number.isFinite(person.dailyKcal)) return no('limitFloor');
  return {
    state: 'advice',
    change: {
      from: person.dailyKcal,
      to: person.dailyKcal + way * LIMITS.stepKcal,
      ratePct: s.pct,
      rangePct: [s.lowPct, s.highPct],
      weeks: Math.ceil((data.sunday - w[0]!.day + 1) / 7),
    },
  };
}

function hidden(notice: Notice, data: Data, ctx: AdviceContext): boolean {
  const until = ctx.hiddenUntil[notice];
  if (until && data.today < dayNumber(until)) return true;
  if (notice !== 'unplannedLoss' || ctx.checkedKg === null) return false;
  const kg = unplannedCurrent(data, data.sunday);
  return kg !== null && kg > ctx.checkedKg * (1 - LIMITS.checkedAgainPct / 100);
}

/** What the screen stores as `checkedKg` when "I have had this checked" is tapped. */
export function unplannedTrend(
  entries: readonly WeightEntry[],
  person: Person,
  ctx: AdviceContext,
  today: DateStr,
): number | null {
  const data = prepare(entries, person, ctx, today);
  return unplannedCurrent(data, data.sunday);
}

/**
 * The notices to show and, only in clear cases, one change of the target. Null if
 * there is neither.
 */
export function targetAdvice(
  entries: readonly WeightEntry[],
  person: Person,
  ctx: AdviceContext,
  today: DateStr,
): Advice | null {
  const data = prepare(entries, person, ctx, today);
  const shown = notices(data, data.today).filter((n) => !hidden(n, data, ctx));
  const { change } = suggestion(data, person, ctx, today);
  return shown.length || change ? { notices: shown, change } : null;
}

/** Why there is or is not a suggestion. Notices are independent of it. */
export function adviceState(
  entries: readonly WeightEntry[],
  person: Person,
  ctx: AdviceContext,
  today: DateStr,
): AdviceState {
  return suggestion(prepare(entries, person, ctx, today), person, ctx, today).state;
}
