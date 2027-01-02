// Every constant of the optimiser, see docs/plans/WP-9.md. Money is in cents.

// ---------------------------------------------------------------- defaults of settings

/** Part by which an estimated price may be wrong. */
export const PRICE_MARGIN = 0.15;
/** Least expected saving for a second shop, or for a trip at all. */
export const THRESHOLD_CENTS = 800;
/** How much food at home that will spoil counts against its price. */
export const SPOIL_WEIGHT = 2;

export const MOST_SHOPS = 5;
/** Shops whose estimated part of the till differs by less are equally well known. */
export const SAME_SHARE = 0.1;
/** With a larger part of its till only estimated, the usual shop loses to a real lead: see `chooseShop`. */
export const MOST_GUESSED = 0.5;
/** A smaller difference between two shops is never called one. */
export const WORTH_SAYING = 100;
/** Two shops cost about the same if they cannot be further apart, also with wrong guesses. */
export const ABOUT_THE_SAME = 300;

// ---------------------------------------------------------------- what is left over

/** A rest that lasts so many days is still good three days into the next week. */
export const KEEPS_DAYS = 10;
/** Part of the usual price that such a rest is worth, at most. */
export const LEFTOVER_VALUE = 0.8;
/** So many times what a dish takes of it counts, or the smallest usual pack if that is more. */
export const CAP_DISHES = 4;
/** What spoils at home but could be frozen. */
export const FREEZABLE_LOSS = 0.5;

// ---------------------------------------------------------------- preferences

/** Every further place in the week with a dish that is in it already. */
export const REPEATED = 200;
export const RECENT = 200;
/** Times the rating, which is between -1 and 1. */
export const RATING = 50;
/** Each batch with the same main ingredient beyond so many. */
export const SAME_MAIN = { cents: 150, free: 2 } as const;
/** Each dinner of one cuisine beyond so many. */
export const SAME_CUISINE = { cents: 50, free: 4 } as const;
/** Each raw garnish that has to be bought on the day. */
export const ON_THE_DAY = 50;

// ---------------------------------------------------------------- the search

/** A broken rule, plus an amount that grows with the miss: the search may pass through, not stay. */
export const BROKEN = 2100;
export const PER_MISSED = { gram: 0.5, freezerGram: 1, kcal: 2, proteinGram: 20 } as const;
/** Part of the protein that quick amounts must reach; the exact check asks for all of it. */
export const PROTEIN_PART = 0.97;

/** Both people share a breakfast or snack if so many dishes suit both. */
export const ENOUGH_TO_SHARE = 4;
/** Slots that one shake replaces. */
export const SHAKE = { least: 2, most: 4 } as const;
/** A week this much worse may still be gone on with, times a random number. */
export const ACCEPT_WORSE = 60;
/** Different weeks that are remembered for the exact check, and how many of them it takes at first. */
export const REMEMBERED = 60;
export const FIRST_LOOK = 20;
/** Failures in a row without any plan, after which no further seed is tried. */
export const PATTERN_FAILURES = 2;

/** Work in evaluations, never in seconds, so that both phones find the same week. */
export interface Tier {
  /** Cooking patterns that are tried, each from `buildWeek` with its own seed. */
  patterns: number;
  athome: number;
  /** Each pattern in each shop, and then the best one. */
  pattern: number;
  shop: number;
  /** Each of the two leading shops. */
  leading: number;
  /** Each pair, the best pair, and the best single shop starting from the pair's dishes. */
  pair: number;
  bestPair: number;
  again: number;
}
export const TIERS = {
  large: {
    patterns: 6,
    athome: 80_000,
    pattern: 5_000,
    shop: 20_000,
    leading: 220_000,
    pair: 6_000,
    bestPair: 80_000,
    again: 20_000,
  },
  medium: {
    patterns: 8,
    athome: 40_000,
    pattern: 3_000,
    shop: 10_000,
    leading: 100_000,
    pair: 3_000,
    bestPair: 40_000,
    again: 10_000,
  },
  small: {
    patterns: 6,
    athome: 20_000,
    pattern: 1_500,
    shop: 5_000,
    leading: 50_000,
    pair: 1_500,
    bestPair: 20_000,
    again: 5_000,
  },
} as const satisfies Record<string, Tier>;
/** One for all phones, never chosen while running. Not measured on a phone yet. */
export const TIER: Tier = TIERS.medium;

/**
 * Weeks that get their real portions, for a leading shop and for the others. Twice as many make a week
 * 0.2% cheaper on average, and take a fifth more time.
 */
export const SOLVES = { leading: 40, other: 10 } as const;
/** Other dishes that the exact check tries for each slot. */
export const ALTERNATIVES = 5;
/** Pairs of dishes that change places in the exact check, for the whole week. */
export const EXCHANGES = 10;

/** So many weeks refused for the same dish on the same day, and none taken with it: others are looked for. */
export const REFUSALS = 3;
/** How often that is done for one shop. */
export const LOOKS_WITHOUT = 3;

/** The emergency brake of the worker; only such a result may differ between phones. */
export const BRAKE_MS = 10_000;
