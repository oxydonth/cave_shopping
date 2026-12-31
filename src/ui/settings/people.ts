// What the first start and the settings know about a person's numbers. The limits
// are those of the planning logic.
import type { Person, Slot } from '../../domain/types.ts';
import { checkPeople, SLOTS } from '../model/logic.ts';

/** How a day is divided until somebody changes it; dinner is the largest meal. */
export const USUAL_SHARES: Readonly<Record<Slot, number>> = {
  breakfast: 0.25,
  lunch: 0.3,
  dinner: 0.35,
  snack: 0.1,
};

/** The stored shares, or the usual ones while nothing is stored. */
export const sharesOf = (person: Pick<Person, 'slotShares'>): Record<Slot, number> =>
  SLOTS.some((slot) => person.slotShares[slot] > 0) ? person.slotShares : { ...USUAL_SHARES };

/** Whole per cent that add up to 100: dinner gets the rest. */
export function percentShares(person: Pick<Person, 'slotShares'>): Record<Slot, number> {
  const shares = sharesOf(person);
  const all = SLOTS.reduce((sum, slot) => sum + shares[slot], 0);
  const part = (slot: Slot) => Math.round((shares[slot] / all) * 100);
  const [breakfast, lunch, snack] = [part('breakfast'), part('lunch'), part('snack')];
  return { breakfast, lunch, snack, dinner: Math.max(0, 100 - breakfast - lunch - snack) };
}

const problemOf = (person: Person) => checkPeople([{ ...person, slotShares: sharesOf(person) }])[0];

export const canPlanWith = (person: Person): boolean => problemOf(person)?.severity !== 'error';

/** What the logic cannot plan with, so that the right number is named. */
export function targetFault(person: Person): 'kcalMissing' | 'kcalWrong' | 'proteinWrong' | 'extras' | null {
  if (canPlanWith(person)) return null;
  if (!(person.dailyKcal > 0)) return 'kcalMissing';
  if (!canPlanWith({ ...person, bufferKcal: 0, proteinMinG: 0 })) return 'kcalWrong';
  return canPlanWith({ ...person, bufferKcal: 0 }) ? 'extras' : 'proteinWrong';
}

/** The limit below which the logic calls a target unusually low, if this one is. */
export const lowTarget = (person: Person): number | null => {
  const problem = problemOf(person);
  return problem?.code === 'targetLow' ? problem.limit! : null;
};
