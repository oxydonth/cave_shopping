// The pages of the first start in their order, and which of them are answered. The
// answers themselves are the household's data, so a second phone skips them.
import type { Id } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { canPlanWith } from '../settings/people.ts';
import { meFirst } from '../settings/meFirst.ts';

export const HOUSEHOLD_STEPS = ['foods', 'pots', 'shopping', 'freezer', 'home'] as const;
export type StartStep = { step: 'target' | 'rules'; person: Id } | { step: (typeof HOUSEHOLD_STEPS)[number] };

type Data = Pick<Snapshot, 'me' | 'people' | 'profiles' | 'pots'>;

/** One's own pages first, each question for both people before the next one. */
export function stepsOf(s: Data): StartStep[] {
  const people = meFirst(s).map((p) => p.person.id);
  return [
    ...people.map((person) => ({ step: 'target' as const, person })),
    ...people.map((person) => ({ step: 'rules' as const, person })),
    ...HOUSEHOLD_STEPS.map((step) => ({ step })),
  ];
}

export function isAnswered(s: Data, at: StartStep, here: ReadonlySet<string>): boolean {
  switch (at.step) {
    case 'target': {
      const person = s.people.find((p) => p.id === at.person);
      return !!person && person.dailyKcal > 0 && canPlanWith(person);
    }
    case 'rules':
      return s.profiles.some((p) => p.personId === at.person && p.rulesAnswered);
    default:
      // Only the phone that sets the household up asks these; all have a default.
      return here.size === 0 || here.has(at.step) || (at.step === 'pots' && s.pots.length > 0);
  }
}

/** What must be answered before a week can be built. */
export const missing = (s: Data): StartStep[] =>
  stepsOf(s).filter((at) => 'person' in at && !isAnswered(s, at, new Set()));

/** The first open page, or the first after `from`; `null`: nothing is left to ask. */
export function openStep(s: Data, here: ReadonlySet<string>, from?: StartStep): StartStep | null {
  const all = stepsOf(s);
  const start = from ? all.findIndex((at) => stepKey(at) === stepKey(from)) + 1 : 0;
  return all.slice(start).find((at) => !isAnswered(s, at, here)) ?? null;
}

export const stepKey = (at: StartStep): string => ('person' in at ? `${at.step}/${at.person}` : at.step);
export const stepPath = (at: StartStep | null): string =>
  at === null
    ? '/start/ready'
    : `/start/${at.step}${'person' in at ? `/${encodeURIComponent(at.person)}` : ''}`;
