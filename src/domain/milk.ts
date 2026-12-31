// What a person's answer about milk means, see docs/plans/lactose-free.md. The one
// place that reads the stored fields `people.milk` and `people.milk_fine`.
import type { LactoseGroup } from './types.ts';

/** On from step L4: the question shows, and an empty answer is read as "Lactose-free is fine". */
export const MILK_CHOICE: boolean = false;

export const MILK_ANSWERS = ['all', 'lactoseFree', 'none'] as const;
export type MilkAnswer = (typeof MILK_ANSWERS)[number];

export const LACTOSE_GROUPS = ['butter', 'ripened', 'hidden'] as const satisfies readonly LactoseGroup[];

export interface MilkRules {
  /** "No milk at all": the label `lactose` belongs to the excluded ones. */
  noMilk?: true;
  /** Goes to `Person.lactoseFree` as it is. */
  lactoseFree?: { fine: LactoseGroup[] };
  /** False: no week may be built until this person has answered. */
  answered: boolean;
}

/** `asked` is `MILK_CHOICE`; only tests pass another. */
export function milkRules(
  milk: string | null | undefined,
  fine: readonly string[] | null | undefined,
  asked = MILK_CHOICE,
): MilkRules {
  switch (milk) {
    case 'all':
      return { answered: true };
    case 'lactoseFree':
      return { lactoseFree: { fine: LACTOSE_GROUPS.filter((g) => fine?.includes(g)) }, answered: true };
    case null:
    case undefined:
      return asked ? { lactoseFree: { fine: [] }, answered: false } : { answered: true };
    // `none`, and a word of a newer app: the strictest reading.
    default:
      return { noMilk: true, answered: true };
  }
}
