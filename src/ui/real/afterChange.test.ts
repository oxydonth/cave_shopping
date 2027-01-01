// Pots of which both phones together ask more than they hold, over random weeks.
import { describe, expect, it } from 'vitest';
import { rng } from '../../domain/random.ts';
import type { Batch, Id, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { addDays } from '../../domain/dates.ts';
import { randomInput } from '../../logic/test/households.ts';
import { runs } from '../../logic/test/random-week.ts';
import { checkWeek } from '../../logic/validate.ts';
import { createPortioner, guestShare } from '../model/logic.ts';
import { portioned } from './afterChange.ts';

/** What a person is told the week misses. */
const MISSES = ['dayOver', 'dayUnder', 'weekOver', 'weekUnder', 'proteinLow'];

const eating = (plan: WeekPlan, pot: Batch) => plan.meals.filter((meal) => meal.batchId === pot.id);
function asked(plan: WeekPlan, pot: Batch): number {
  const { scale } = plan.batches.find((batch) => batch.id === pot.id)!;
  const guests = plan.guests.filter((guest) => guest.batchId === pot.id);
  const forThem = guests.reduce((sum, guest) => sum + guestShare(guest, scale), 0);
  return eating(plan, pot).reduce((sum, meal) => sum + meal.share!, forThem);
}

/**
 * A week to two of whose pots each phone adds guests, at another meal, without having heard of the
 * other. Of a row that both changed, the second one's is stored.
 */
function twoPhones(seed: number) {
  const random = rng(seed);
  const input = randomInput(seed);
  const built = buildWeek(input);
  const week = 'plan' in built ? built.plan : built.closest;
  const pots = week.batches.filter((batch) => eating(week, batch).length > 1).slice(0, 2);
  const solver = createPortioner(input.people, input.recipes, input.ingredients);
  const phone = (at: number) =>
    pots.reduce((plan, pot) => {
      const { date, slot } = eating(plan, pot)[at]!;
      const guest = { date, slot, batchId: pot.id, servings: 1 + Math.floor(random() * 3) };
      return solver.solve({ ...plan, guests: [...plan.guests, guest] }, { from: input.today }).plan;
    }, week);
  const [first, second] = [phone(0), phone(1)];
  const last = <T>(was: T[], one: T[], two: T[]): T[] =>
    was.map((row, i) => (JSON.stringify(two[i]) === JSON.stringify(row) ? one[i]! : two[i]!));
  const stored: WeekPlan = {
    ...week,
    batches: last(week.batches, first.batches, second.batches),
    meals: last(week.meals, first.meals, second.meals),
    guests: [...first.guests, ...second.guests.slice(week.guests.length)],
  };
  const over = pots.filter((pot) => asked(stored, pot) > 1 + 1e-6);
  const people = input.people.map((person) => ({ ...person, planningOnly: true as const }));
  const show = (plan: WeekPlan, today = input.today) =>
    portioned({ plans: [plan], planInfo: new Map() }, people, input, today)[0]!;
  const missed = (plan: WeekPlan) =>
    checkWeek(plan, input.people, input.recipes, input.ingredients)
      .filter((problem) => MISSES.includes(problem.code))
      .map(({ code, personId, date }) => `${code} ${personId} ${date}`);
  return { week, stored, over, show, missed };
}

const made = new Map<number, ReturnType<typeof twoPhones>>();
function merged(seed: number): ReturnType<typeof twoPhones> {
  if (!made.has(seed)) made.set(seed, twoPhones(seed));
  return made.get(seed)!;
}

const seeds = Array.from({ length: runs(100) }, (_, i) => i + 1);
const amounts = (plan: WeekPlan, id: Id) => [
  plan.batches.find((batch) => batch.id === id),
  plan.meals.filter((meal) => meal.batchId === id),
];

// Hundreds of weeks are built: slow on a busy machine.
describe('pots of which more is asked than they hold', { timeout: 120_000 }, () => {
  it('get amounts that fill the days around what else is eaten on them', () => {
    let weeks = 0;
    let off = 0;
    for (const seed of seeds) {
      const { week, stored, over, show, missed } = merged(seed);
      if (over.length === 0) continue;
      weeks++;
      const shown = show(stored);
      for (const pot of over) expect(asked(shown, pot), `seed ${seed}`).toBeLessThanOrEqual(1 + 1e-6);
      const before = new Set(missed(week));
      if (missed(shown).some((miss) => !before.has(miss))) off++;
    }
    expect(weeks).toBeGreaterThan(seeds.length / 2);
    // With the other meals taken as usual ones it is two weeks in five.
    expect(off / weeks).toBeLessThan(0.04);
  });

  it('keep what is stored once their day has passed, and are still worked out on it', () => {
    let past = 0;
    let onTheDay = 0;
    for (const seed of seeds) {
      const { stored, over, show } = merged(seed);
      for (let day = 0; day <= 7; day++) {
        const today = addDays(stored.weekStart, day);
        const shown = show(stored, today);
        for (const pot of stored.batches) {
          const wasOver = over.some((one) => one.id === pot.id);
          if (pot.cookDate < today) {
            expect(amounts(shown, pot.id), `seed ${seed}, ${today}`).toEqual(amounts(stored, pot.id));
            if (wasOver) past++;
          } else if (wasOver) {
            expect(asked(shown, pot), `seed ${seed}, ${today}`).toBeLessThanOrEqual(1 + 1e-6);
            if (pot.cookDate === today) onTheDay++;
          }
        }
      }
    }
    expect(past).toBeGreaterThan(20);
    expect(onTheDay).toBeGreaterThan(5);
  });

  it('stay as shown while the pots are cooked in their order, however the rows come', () => {
    let twice = 0;
    for (const seed of seeds) {
      const { stored, over, show } = merged(seed);
      if (over.length < 2) continue;
      twice++;
      const shown = show(stored);
      const backwards = show({ ...stored, batches: [...stored.batches].reverse() });
      for (const pot of over)
        expect(amounts(backwards, pot.id), `seed ${seed}`).toEqual(amounts(shown, pot.id));
      let now = stored;
      for (const pot of [...over].sort((a, b) => a.cookDate.localeCompare(b.cookDate))) {
        const [batch, meals] = amounts(show(now), pot.id) as [Batch, WeekPlan['meals']];
        now = {
          ...now,
          batches: now.batches.map((one) => (one.id === pot.id ? { ...batch, cooked: true } : one)),
          meals: now.meals.map((one) => (one.batchId === pot.id ? meals.shift()! : one)),
        };
        for (const other of over.filter((one) => !now.batches.find((b) => b.id === one.id)!.cooked))
          expect(amounts(show(now), other.id), `seed ${seed}`).toEqual(amounts(shown, other.id));
      }
    }
    expect(twice).toBeGreaterThan(10);
  });
});
