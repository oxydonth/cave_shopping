// Fields of docs/plans/lactose-free.md that the contract (ARCHITECTURE.md) has and
// `domain/types.ts` not yet: all optional, added to the types here. When step L1
// writes them into types.ts, delete the `declare module` block; until then a
// different type for one of them fails the type check.
import type { Id } from '../domain/types.ts';

export type LactoseGroup = 'butter' | 'ripened' | 'hidden';
export type Swaps = Record<Id, Id>;
/** Foods whose version would be new in a pot due today or earlier: "Which did you use?" */
export type Ask = { batchId: Id; foods: Id[] };

declare module '../domain/types.ts' {
  interface Ingredient {
    versionOf?: Id;
    lactose?: LactoseGroup | 'free';
  }
  interface Person {
    lactoseFree?: { fine: LactoseGroup[] };
  }
  interface Batch {
    swaps?: Swaps;
  }
  interface HouseholdItem {
    madeOf?: { recipeId: Id; swaps: Swaps };
  }
}
