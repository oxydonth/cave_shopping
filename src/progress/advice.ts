// Notices about weight loss and suggestions for the daily target (WP-13,
// section 3). Pure. Every doubt ends in silence about the target; a notice about
// loss is never silenced by a setting.
//
// Everything is evaluated for the last finished week (up to Sunday), so the day
// the app is opened does not matter.
import { addDays, weekday } from '../domain/dates.ts';
import type { DateStr, Person, WeightEntry } from '../domain/types.ts';
import {
  dateOfDay,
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
  rareDays: 42, // the window if 28 days hold under 4: for someone who weighs about every 10 days
  rareNewestDays: 14,
  sparseMargin: 1.5, // and how much steeper than the limit their slope must be
  shortLoseDays: 14, // a shorter "lose" neither ends nor restarts the other checks
  regainDays: 365, // no "less" for "hold" and "gain" while this far
  regainPct: 5, // below the highest level of these days
  tooFastPct: 1,
  tooFastKg: 1,
  fallingPct: 0.5,
  fallingRangePct: 0.2,
  unplannedPct: 5,
  unplannedDays: 180,
  summedDays: 182, // over which the loss outside "lose" is added up
  checkedAgainPct: 2, // a checked unplanned loss is told again after this much more
  checkedDays: 180, // or after this long, or once the trend was this much above the checked value
  maxHiddenDays: 28, // a date further ahead comes from a wrong clock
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
  checkedOn: DateStr | null; // and that day
}
export type Notice = 'tooFast' | 'falling' | 'unplannedLoss' | 'underweight';
/** What the text of a notice states. */
export interface NoticeFact {
  since: DateStr;
  pct: number; // lost, positive: in all for `unplannedLoss`, per week for the others
  summed?: true; // `pct` counts only the times without "lose": the text must not say "since"
}
export type NoticeFacts = Partial<Record<Exclude<Notice, 'underweight'>, NoticeFact>>;
export interface Advice {
  notices: Notice[];
  facts: NoticeFacts; // one for each of `notices` but `underweight`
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

/** The entries of the last `days`, if the newest is recent and they span `spanDays`. */
function lossWindow(
  list: readonly Point[],
  sunday: number,
  entries: number,
  spanDays: number,
  days: number = LIMITS.lossDays,
  newestDays: number = LIMITS.newestDays,
): Point[] | null {
  const w = between(list, sunday - days, sunday);
  if (w.length < entries) return null;
  const last = w.at(-1)!.day;
  return last - w[0]!.day < spanDays || sunday - last > newestDays ? null : w;
}

/** A slope with the day its entries begin. */
type Loss = Slope & { from: number };

/** The slope of the last 28 days, only if the data suffices for a notice. */
function lossSlope(list: readonly Point[], sunday: number): Loss | null {
  const w = lossWindow(list, sunday, LIMITS.lossEntries, LIMITS.lossSpanDays);
  const s = w && fitSlope(w, sunday);
  return s && { ...s, from: w![0]!.day };
}

const tooSteep = (pct: number, level: number) =>
  pct < -Math.min(LIMITS.tooFastPct, (100 * LIMITS.tooFastKg) / level);

/**
 * With enough entries the whole range must be too steep. With only a few the
 * range says little, so the slope must stay too steep without any one of them:
 * one mistyped value then raises no notice.
 */
function fastOn(data: Data, sunday: number): Loss | null {
  const s = lossSlope(data.list, sunday);
  if (s) return tooSteep(s.highPct, s.level) ? s : null;
  const { sparseEntries, sparseSpanDays, rareDays, rareNewestDays } = LIMITS;
  const few =
    lossWindow(data.list, sunday, sparseEntries, sparseSpanDays) ??
    lossWindow(data.list, sunday, sparseEntries, sparseSpanDays, rareDays, rareNewestDays);
  if (!few || few.length >= LIMITS.lossEntries) return null;
  const all = fitSlope(few, sunday);
  if (!all || !tooSteep(all.pct / LIMITS.sparseMargin, all.level)) return null;
  const without = [...few.keys()].every((left) => {
    const fit = fitSlope(
      few.filter((_, i) => i !== left),
      sunday,
    );
    return !!fit && tooSteep(fit.pct, fit.level);
  });
  return without ? { ...all, from: few[0]!.day } : null;
}

const fact = (from: number, pct: number): NoticeFact => ({ since: dateOfDay(from), pct });

function tooFast(data: Data, sunday: number): NoticeFact | null {
  const s = fastOn(data, sunday);
  return s && fastOn(data, sunday - 7) ? fact(s.from, -s.pct) : null;
}

function fallingOn(data: Data, sunday: number, since: number | null): NoticeFact | null {
  const list = since === null ? data.list : data.list.filter((p) => p.day >= since);
  const s = lossSlope(list, sunday);
  return s && s.pct <= -LIMITS.fallingPct && s.highPct < -LIMITS.fallingRangePct
    ? fact(s.from, -s.pct)
    : null;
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
function sinceReference(data: Data, sunday: number, now: number, ended: number | null): NoticeFact | null {
  const list = data.list;
  const current = unplannedCurrent(data, sunday);
  if (current === null) return null;
  const ref = Math.max(sunday - LIMITS.unplannedDays, ended ?? -Infinity);
  let at = list.findLastIndex((p) => p.day <= ref);
  if (at < 0 || trendAcrossGaps(list, at) === null)
    at = list.findIndex((p, i) => p.day > ref && i <= now && trendAcrossGaps(list, i) !== null);
  const reference = robustLevel(list, at);
  if (reference === null || !(current < reference * (1 - LIMITS.unplannedPct / 100))) return null;
  return fact(list[at]!.day, 100 * (1 - current / reference));
}

/**
 * The loss of the last half year added up over all phases that are not "lose":
 * changing the goal to and fro then hides nothing.
 */
function outsideLose(data: Data, sunday: number, goals: Data['goals']): NoticeFact | null {
  const list = data.list;
  // As above, a comparison starts at the first day with a trend, at the earliest.
  const earliest = list.findIndex((_, i) => trendAcrossGaps(list, i) !== null);
  if (earliest < 0) return null;
  const entryOf = (day: number) =>
    Math.max(
      list.findLastIndex((p) => p.day <= day),
      earliest,
    );
  const phases = [{ day: -Infinity, goal: 'none' as Goal }, ...goals];
  let lost = 0;
  let first: number | null = null;
  for (const [i, phase] of phases.entries()) {
    const start = Math.max(phase.day, sunday - LIMITS.summedDays);
    const end = Math.min(phases[i + 1]?.day ?? sunday, sunday);
    if (phase.goal === 'lose' || end <= start) continue;
    const from = entryOf(start);
    const to = entryOf(end);
    if (from >= to) continue;
    const before = robustLevel(list, from)!;
    lost += 100 * (1 - robustLevel(list, to)! / before);
    first ??= list[from]!.day;
  }
  return first !== null && lost > LIMITS.unplannedPct ? { ...fact(first, lost), summed: true } : null;
}

function unplannedOn(data: Data, sunday: number, goals: Data['goals'], ended: number | null) {
  const now = data.list.findLastIndex((p) => p.day <= sunday);
  if (now < 0 || sunday - data.list[now]!.day > LIMITS.unplannedNewestDays) return null;
  return sinceReference(data, sunday, now, ended) ?? outsideLose(data, sunday, goals);
}

/** Level in kg, only if recent enough to say something about today. */
function recentLevel(data: Data, sunday: number): number | null {
  const now = data.list.findLastIndex((p) => p.day <= sunday);
  if (now < 0 || sunday - data.list[now]!.day > LIMITS.underweightNewestDays) return null;
  return lower(data, now, trendAt(data.list, now));
}

/** The notices about loss for one Sunday, with the goals as they were known on `asOf`. */
function lossNotices(data: Data, sunday: number, asOf: number): NoticeFacts {
  const found: NoticeFacts = {};
  const fast = tooFast(data, sunday);
  if (fast) found.tooFast = fast;
  const goals = lasting(
    data.goals.filter((g) => g.day <= asOf),
    asOf,
  );
  if (goalOn(goals, asOf) !== 'lose') {
    const ended = loseEnded(goals, asOf);
    const falling = fast ? null : fallingOn(data, sunday, ended);
    if (falling && fallingOn(data, sunday - 7, ended)) found.falling = falling;
    const unplanned = unplannedOn(data, sunday, goals, ended);
    if (unplanned && unplannedOn(data, sunday - 7, goals, ended)) found.unplannedLoss = unplanned;
  }
  return found;
}

const hasLoss = (facts: NoticeFacts) => Object.keys(facts).length > 0;

function notices(data: Data, today: number): { notices: Notice[]; facts: NoticeFacts } {
  const facts = lossNotices(data, data.sunday, today);
  const found = Object.keys(facts) as Notice[];
  const kg = recentLevel(data, data.sunday);
  if (kg !== null && data.heightM !== null && kg / data.heightM ** 2 < LIMITS.underweightBmi)
    found.push('underweight');
  return { notices: found, facts };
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
    if (hasLoss(lossNotices(data, sunday, sunday))) return 'recentLoss';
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
    if (hasLoss(found.facts)) return no('recentLoss');
    const kg = recentLevel(data, data.sunday);
    const low =
      goal === 'lose' &&
      kg !== null &&
      data.heightM !== null &&
      kg / data.heightM ** 2 < LIMITS.minBmiForLess;
    return no(found.notices.length || low ? 'limitBmi' : 'onTrack');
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

/** "I have had this checked" holds, for now. */
function checked(data: Data, ctx: AdviceContext): boolean {
  if (ctx.checkedKg === null || ctx.checkedOn === null) return false;
  const on = dayNumber(ctx.checkedOn);
  const age = data.today - on;
  if (!(age >= 0 && age < LIMITS.checkedDays)) return false;
  const kg = unplannedCurrent(data, data.sunday);
  if (kg === null || !(kg > ctx.checkedKg * (1 - LIMITS.checkedAgainPct / 100))) return false;
  // Regained since then: what follows is a new loss.
  const regained = ctx.checkedKg * (1 + LIMITS.checkedAgainPct / 100);
  return !data.list.some((p, i) => p.day > on && lower(data, i, trendAcrossGaps(data.list, i))! > regained);
}

function hidden(notice: Notice, data: Data, ctx: AdviceContext): boolean {
  const until = ctx.hiddenUntil[notice];
  if (until) {
    const ahead = dayNumber(until) - data.today;
    if (ahead > 0 && ahead <= LIMITS.maxHiddenDays) return true;
  }
  return notice === 'unplannedLoss' && checked(data, ctx);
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
  const found = notices(data, data.today);
  const shown = found.notices.filter((n) => !hidden(n, data, ctx));
  const { change } = suggestion(data, person, ctx, today);
  if (!shown.length && !change) return null;
  const facts = Object.fromEntries(Object.entries(found.facts).filter(([n]) => shown.includes(n as Notice)));
  return { notices: shown, facts, change };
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
