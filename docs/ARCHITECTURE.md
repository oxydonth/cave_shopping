# Shared contracts

These rules let work packages be planned and built in parallel. A plan may not change them on its own; it lists a "Contract change request" instead. Version 5: the change requests of all plans are settled here, including the food selector per person and the small own server instead of Supabase. Where a plan differs from this file, this file wins.

## Conventions

- TypeScript strict, ES modules, Node 22, npm, Vite, React, Vitest. New runtime dependencies need a reason in the plan.
- Money is whole cents. Weights are grams. Energy is kcal. No rounding before display.
- Dates are `YYYY-MM-DD` strings in Europe/Berlin. A planned week starts on the day after the regular shopping weekday (`Settings.shoppingWeekday`, default Saturday, so Sunday to Saturday); `weekStart` is the latest such day not after the date, and a holiday moves only the shopping day. When a household starts, or changes the weekday, in the middle of a week, past days are skipped without questions, `shoppingDay` is the next open day, and where two plans overlap the newer one wins from its first day. Offer weeks of the shops (WP7) are calendar weeks and unaffected. Never derive a date with `toISOString`.
- Logic packages are pure functions: no network, clock, randomness or storage. Callers pass in `today` and a seed.
- Interface text goes through `t(key)`. Layout uses logical CSS properties, so right-to-left works later.
- **Where shared types live:** in `src/domain/types.ts`, with two exceptions: `SyncData` and `Row` are defined by WP5 in `src/sync` and imported from there. Names that would clash are prefixed: WP3 `RecipeFinding`, `RecipeRuleName`; WP12 `MeasureUnit`; WP11 `StockQuestion`. The plain names belong to WP2 (`Finding`, `RuleName`), WP15 (`Unit`) and WP8 (`Question`), whatever a package plan says.
- `diffDays(a, b)` is the number of days from `a` to `b`, positive if `b` is later.
- **Persian is postponed** (owner, 2026-12-30), and this overrides every package plan: `fa` stays in the types and in `normalizeDigits`, but is not offered as a language. No Persian texts, titles, labels or search words in Persian script are written, shipped or tested, no right-to-left screenshots are made, and no step waits for a Persian reader. Persian dishes stay, shown by `faLatin` beside the English or German title. Latin Persian names of foods stay in `aliases`. What people type in Persian script is stored and shown unchanged.
- Public files hold no personal data. Samples use invented people `person-a` and `person-b` with invented targets.

## Folder ownership

| Folder | Package |
|---|---|
| `tools/privacy`, `.claude`, `docs/PRIVACY.md`, `.github/workflows/privacy.yml` and the hook files as named in WP-0 | WP0 |
| `src/domain` (the types below, `dates.ts`, `random.ts`), `src/app` shell, `src/i18n`, `package.json`, build files, `tools/build`, `public`, `tests/e2e` (each package its own test files), `.github/workflows/{ci,release}.yml`, `docs/DEVELOPMENT.md`; the first small `server/app/main.ts` that only serves files, headers and `/config.json`, until WP5 takes it over | WP1 |
| `src/data/ingredients`, `tools/nutrition` | WP2 |
| `src/data/recipes` | WP3 |
| `src/logic` | WP4 |
| `server/app`, `server/accounts`, `server/migrations`, `server/tests`, `src/sync` | WP5 |
| `src/ui` (except the folders below) | WP6 |
| `server/offers` (with `hints.ts`, no imports, also read by WP8), `src/ui/offer-entry` | WP7 |
| `src/prices`, `src/ui/receipts`, `tools/prices` | WP8 |
| `src/optimiser` | WP9 |
| `src/inventory`, `src/ui/stock` | WP11 |
| `src/own-recipes`, `src/ui/own-recipes` | WP12 |
| `src/progress`, `src/ui/progress` | WP13 |
| `src/i18n/fa`, `src/i18n/de`, `src/i18n/{format,digits,lang,check,released}.ts`, `tools/i18n`, screenshot tests | WP14 |
| `src/barcode`, `src/ui/barcode`, `server/barcode` | WP15 |
| `deploy` | WP16 |
| `src/ui/offers`, `docs/TRIAL.md` | WP10 |

A package edits only its own folders, with these exceptions:

- Each interface package and `src/sync` owns a `slot.tsx` and `messages.ts` in its folder. WP1 defines both and loads them.
- WP7, WP8, WP10, WP12, WP13 and WP15 may add migrations named `<time>_wp<n>_<name>.sql`, for new objects only, through WP5's `register_table`. WP5's access tests must still pass.
- A package that adds a table also adds its entry to `src/sync/tables.ts` and the snapshot.
- Once WP14 has released a language for a slot, whoever changes its English text also drafts the German text.
- WP14 may fix layout and literal text in any merged interface folder.
- `server/app/routes.ts`: WP15 adds its line for `/api/barcode`, WP16 the one for `/status/`. In `deploy`, WP15 may add the network and secret of its lookup, and WP7 its job.
- `src/ui/week/weekInput.ts` (WP6): WP13 adds the call of `planningScores`; until then ratings are `{}`.
- A new dependency is listed in the plan and added in that package's own pull request.
- Step L1 of [lactose-free.md](plans/lactose-free.md) is one pull request of WP4's builder after WP2, WP4 and WP5 are merged. It may edit their folders and `src/domain/types.ts`, and adds a migration of its own. So does step A3 of [cook-around.md](plans/cook-around.md) for the checks of `avoids`: a migration that is on `main` is never changed or removed ([WP-5.md](plans/WP-5.md)).

## Types

```ts
type Id = string;            // slug for public data, UUID for private data
type DateStr = string;       // YYYY-MM-DD
type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
type Label = 'pork' | 'alcohol' | 'meat' | 'fish' | 'nuts' | 'gluten' | 'lactose' | 'egg';   // lactose = made from milk; gluten includes oats;
                               // alcohol = drinks and foods made with them; vinegar of any kind does not count, and the screen where a
                               // person excludes alcohol says so and offers to avoid vinegar as well

interface Ingredient {
  id: Id;
  name: { de: string; en: string; fa?: string };
  source: { kind: 'bls' | 'label' | 'other'; ref: string };
  per100g: { kcal: number; protein: number; fat: number; carbs: number; fibre: number; alcohol: number };
                               // edible part, in the state it is bought (dry rice, raw meat)
                               // carbs = available carbohydrate; kcal also counts organic acids, so it can differ from the sum
  edibleShare: number;         // 0..1, bought weight to edible weight
  gramsPerPiece?: number;      // bought weight, with peel, shell or bone; times edibleShare = edible
  pieceStep?: number;          // smallest sensible step in pieces: 1 for eggs, 0.5 for rolls; absent = any amount
  gramsPerMl?: number;
  cookedFactor?: number;       // edible bought weight times this = cooked weight; missing = 1
  packs: { grams: number; label: string }[];   // net weight; drained weight for goods sold drained
  keepsDays: { closed: number; opened: number; frozen?: number };   // at most 730
  aisle: Aisle;                // fixed list exported by WP2 in walking order, with labels
  stockUp: boolean;            // speciality item on the separate stock-up list
  labels: Label[];
  retired?: true;              // resolves in existing plans, never chosen for new batches
  rawAnimal?: true;            // raw meat, poultry, mince or fish: strict dates and wording, never refrozen after thawing
  family?: string;             // varieties a person sees as one food, e.g. all kinds of onion
  meat?: ('beef' | 'pork' | 'lamb' | 'poultry' | 'fish')[];           // only food that is meat or fish itself (mixed mince: beef and pork), not a jar
                               // that contains some; for "never", "less often", swap notes and `meatDinners` (plans/cook-around.md)
  versionOf?: Id;              // a product of its own that replaces this food, such as lactose-free milk; one level only. Values, labels and family
                               // are inherited unless known. Built-in recipes never name one
  lactose?: 'butter' | 'ripened' | 'hidden' | 'free';                // only with the label `lactose`. free = lactose-free product; the others =
                               // little lactose, see plans/lactose-free.md. Absent with the label = full lactose, the careful side
}

interface Recipe {
  id: Id;
  title: { en: string; de: string; fa?: string; faLatin?: string };
  cuisine: 'german' | 'persian' | 'other';
  slots: Slot[];
  items: { ingredientId: Id; grams: number; group?: string;          // group = part weighed separately, e.g. rice and stew
    raw?: true;                // eaten uncooked in this dish; never set for bread, preserved food or pantry goods
    plate?: true }[];          // added on the plate, so one person's portion can go without it; has no `group`, is never
                               // in a weighed pot, and its grams are shown directly
                               // edible grams as bought, for scale 1 = 2 servings
  steps: string[];             // may hold {ingredientId} or {ingredientId:0.5} for all or part of that amount
  prepAhead?: { hours: number; text: string };                      // soaking; not in minutes
  minutes: { active: number; total: number };
  leftovers: { days: number; freezable: boolean };                  // days after cookDate; 0 = eat at once
  cookEarly: boolean;          // fresh fish, mince, raw poultry
  retired?: true;              // as for ingredients; `keep` may still hold it
  rootId?: Id;                 // own recipes: every saved change of items is a new, unchangeable version with its own id;
                               // rootId is the first one. Batches point to a version, ratings and exclusions to the root.
                               // Same dish = same `rootId ?? id`: variety, recentRecipes, ratings, prefer, exclusions and swaps compare that
}                              // labels and kcal are calculated, never typed in

interface Person { id: Id; dailyKcal: number; proteinMinG: number;
  bufferKcal: number;          // kept free for untracked extras; planned meals aim at dailyKcal - bufferKcal
  slotShares: Record<Slot, number>; excludedLabels: Label[]; excludedRecipes: Id[]; avoids: Avoid[];
  usual: Partial<Record<'breakfast' | 'lunch' | 'snack', { recipeId: Id; servings: number }>> }   // eaten every day in this slot until
                               // changed; weekInput.ts turns it into `keep`, amount fixed. recipeId is the root; the newest version is used
// Person also has `lactoseFree?: { fine: ('butter' | 'ripened' | 'hidden')[] }`: dairy only lactose-free, except the groups in `fine`.
// "No milk at all" is the label `lactose` in excludedLabels. Both come from the one stored field `people.milk`. Health-related: private to the household
interface Avoid {              // the food selector: what one person does not want to eat
  what: { ingredientId: Id } | { family: string };                   // family: every variety, also ones added later
  when: 'always' | 'raw' | 'cooked' }                                // raw: does not want it raw, cooked is fine
// `what` may also be `{ meat }`, one value of `Ingredient.meat`. Person also has `lessOften?: Avoid['what'][]`: weekInput.ts lowers `ratings` of
// dishes with it by 1, once and never below -1; a preference, never read by fitFor

interface Batch { id: Id; recipeId: Id; scale: number; cookDate: DateStr; cooked?: boolean;   // recipeId, cooked and swaps merge together, cooked wins
  swaps?: Record<Id, Id>;            // recipe's food -> food used instead, for the whole pot, same edible grams and marks. A person may choose one
                                     // (another meat); lactose-free versions are worked out in the same edit. Fixed once cooked
  swapsFor?: string;                 // what the swaps were worked out from, a fingerprint, written with them (plans/lactose-free.md)
  ordinary?: Id[]; marked?: string[];  // foods of which a person took the ordinary product: no version for them until the dish is
                                     // picked anew. Merges apart from `swaps`, so that no other change takes it away
  records?: { tapped: Id[];          // of a pot shown from the records of its cooking, as read and never stored: what was tapped
    said: { recipeId?: Id; swaps?: Record<Id, Id>; ordinary?: Id[] }[] } } // on the pot, and each different thing the standing records say
interface Meal { personId: Id; date: DateStr; slot: Slot;            // these three are the key: at most one meal each
  kind: 'batch' | 'eatenOut' | 'skipped';
  batchId?: Id; share?: number;      // part of the batch, 0..1; the shares of a batch add up to at most 1.
                                     // `eatenOut` with `share: 0`: set by the planner, not by a person (`isByPlanner`), see buildWeek
  without?: Id[];                    // `plate` items this person goes without: not counted, not bought, not on this plate
  kcalAssumed?: number }             // for eatenOut
interface GuestMeal { date: DateStr; slot: Slot; batchId: Id; servings: number }   // on top of the household's shares;
                                                                    // a guest's share of the batch is servings / (2 * scale)
interface WeekPlan { id: Id; weekStart: DateStr; shoppingDay: DateStr; batches: Batch[]; meals: Meal[]; guests: GuestMeal[] }

interface Keep { batches: Batch[]; meals: Meal[] }                   // `scale: 0` or a missing `share` = still to be chosen; the one name for pinned, cooked, eaten-out and skipped
interface WeekInput { id: Id; weekStart: DateStr; shoppingDay: DateStr; people: Person[];
  recipes: ReadonlyMap<Id, Recipe>; ingredients: ReadonlyMap<Id, Ingredient>;
  today: DateStr; open: WeekPlan[];     // open: other plans with uncooked batches; their food is reserved, and this trip brings what they left for it
  nextOpenDay?: DateStr;                // set while the shops are closed today: nothing is bought before it (see buildWeek)
  stock: StockItem[];                   // the whole stock, food for `open` included, as in eatOut
  seed: number; freezerGrams: number; cookDays: number; keep: Keep; recentRecipes: Id[] /* cooked in the last 3 weeks */;           // cookDays 3..7, default 5
  guests: GuestMeal[];         // `batchId` is ignored here and filled in by buildWeek
  timeLimits: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, number>>;    // minutes.total for a batch cooked on that weekday
  ratings: Record<Id, number>;                                       // recipe to -1..1, a preference and never a rule
  eaten?: string[];                                                  // meal keys of today known to be eaten; what is missing is still to come, cooked or not
  prefer?: Record<Id, number>;                                       // recipe to 0..1, how well it uses what is at home
  atLeast?: { dishes: { recipeId: Id; swaps?: Record<Id, Id> }[];    // "build around this" (plans/cook-around.md): `count` of these are cooked as
    count: number; until?: DateStr }[];                              // dinner or lunch, the first by `until`, kept ones count; missed only in `closest`:
                               // `atLeastMissed`. `swaps` = the meat a person chose. The planners never choose another meat themselves
  meatDinners?: { min: number; max: number } }                       // dinners at home with food that has `meat`, per week, kept ones included; each dinner
                               // out lowers min by one. After safety, calories and atLeast, before ratings and price; missed: warning `meatDinnersMissed`
interface Problem { code: string; severity: 'error' | 'warning';    // codes are listed in WP-4; never finished sentences
  personId?: Id; date?: DateStr; slot?: Slot; batchId?: Id; recipeId?: Id; ingredientId?: Id;
  actual?: number; limit?: number }

// StockItem is calculated by WP11 from stored lots and movements. grams = bought weight; useBy = calculated date.
// `rawAnimal` food of unknown age is left out until a person states a date.
interface StockItem { id: Id; ingredientId: Id; grams: number; opened: boolean; useBy: DateStr | null;
  place: 'fridge' | 'freezer' | 'cupboard';
  thawed?: true;               // was frozen: use soon, never freeze again
  level: 'exact' | 'plenty' | 'some' | 'low' }                       // not exact: grams is a cautious estimate
interface HouseholdItem { id: Id; text: string; place: StockItem['place']; level: StockItem['level'];
  useBy: DateStr | null; grams?: number; thrownOn?: DateStr }        // things no recipe uses; never planned with. grams: kept portions, cooked weight,
                                                                     // count towards the freezer; thrownOn: thrown away, for the trial
// HouseholdItem also has `madeOf?: { recipeId: Id; swaps: Record<Id, Id> }` for a kept portion, so notFor can tell who must not eat it
interface Need { ingredientId: Id; grams: number; firstUse: DateStr; refill?: true; usedGrams?: number; takenOverGrams?: number }     // bought weight, stock subtracted;
                                                                     // takenOverGrams: part of usedGrams that an older plan lists under `later`, not to be added again
interface ListItem { id: Id; ingredientId: Id | null; text: string; packs: { grams: number; count: number }[];
  chain: string | null; list: 'week' | 'stockUp'; checked: boolean;
  checkedPacks: { grams: number; count: number; on?: DateStr }[] | null; // what was really taken, on = day ticked; merges with `checked`
  finished: { trip: number; on: DateStr } | null;   // bought and put away; stays stored, screens hide it. "Done shopping" sets it and
                               // the shop. trip = 1 + highest finished trip of this plan and chain, so two phones finishing offline
                               // write the same number. A trip = plan, chain, trip: one prediction, any number of receipts
  part: number;                // last digit = shop (1 or 2), plus 10 for each earlier row of this ingredient that is ticked or finished
  neededGrams: number | null; source: 'plan' | 'manual'; weekPlanId: Id | null }

interface Pot { id: Id; name: string; emptyGrams: number }
interface CookLog { batchId: Id; group: string | null; cookedOn: DateStr; netGrams: number | null; potId: Id | null }
interface Settings { shoppingWeekday: 1 | 2 | 3 | 4 | 5 | 6 | 7; aisleOrder: Aisle[];
  holidayRegion: string | null;                                      // private; decides public holidays
  timeLimits: WeekInput['timeLimits']; monthlyBudgetCents: number | null;
  meatDinners: { min: number; max: number } | null;                  // 0..7, default null = off; plans/cook-around.md
  secondShopCents: number;     // default 800: least saving for an extra trip or shop
  spoilWeight: number;         // default 2: how strongly food that would spoil at home is used first
  freezerWeek: { weekStart: DateStr; grams: number } | null;   // limit for one week: "Freezer is full" stores 0, "Does not fit" what
                               // is already frozen; replaces freezerGrams in WeekInput for that week only
  freezerGrams: number;        // most a week may add to the freezer: frozen purchases, stock-up, meat frozen on shopping day and
                               // frozen portions together. Setup asks: none 0, small 1500 (default), normal 3000; see also
                               // freezerWeek. A hard limit in buildWeek, eatOut, allocate and WP9; meat then goes on early days
  usualChain: string | null;   // private; WP9 prefers it when two shops are nearly equal, and the trial compares with it
  receiptPrices: 'predicted' | 'empty';   // default predicted; empty during the trial, so a prediction is never confirmed by itself
  onlineLookup: boolean }      // default false, asked at the first scan; the server checks it too
interface Shop { chain: string; name: string; isOn: boolean; hasCard: boolean; hasApp: boolean }   // the household's shops, at most 5 on;
                               // edited in WP7's SourceSettings; `cards` in WP8 and WP9 come from here; WP7's activeShops() decides which 5 count
interface Rating { personId: Id; recipeId: Id; value: -1 | 0 | 1; ratedOn: DateStr }   // both can read it, only its owner writes it
interface WeightEntry { personId: Id; date: DateStr; kg: number }    // readable only by that person unless they share it
interface PersonProfile { personId: Id; displayName: string; language: 'en' | 'de' | 'fa';
  rulesAnswered: boolean }     // private table only; allergies and rules were asked, "none" is an answer too
// All types shared by two packages are created by WP1 in src/domain/types.ts, also those described in a plan:
// Lot, Move, StockAction, AddPrefill: see WP-11. IngredientDraft, ScanPanel: see WP-15; it also carries `traces: Label[]`, `basis: 'g' | 'ml' | null`,
// `packUnit`, the labels nobody has confirmed, and warnings such as "per serving"; WP12's form shows and checks them all.

interface Offer { id: Id; chain: string; title: string; brand?: string; priceCents: number;
  usualCents: number | null;   // crossed-out price of the same shop for all packCount packs, never a recommended retail price
  pack: { amount: number; unit: 'g' | 'ml' | 'piece'; loose: boolean } | null;   // loose = sold by weight
  packCount: number;           // packs that must be bought; priceCents is for all of them
  packText: string; articleNo?: string; hints: string[]; fatPercent?: number;   // fat content, also when only the description has it
  validFrom: DateStr; validTo: DateStr; validToAssumed: boolean;
  condition: 'none' | 'card' | 'app' | 'multiBuy'; source: 'auto' | 'manual'; fetchedAt: string }
interface OfferCoverage { chain: string; validOn: DateStr; status: 'complete' | 'partial' | 'unchecked'; checkedAt: string | null }
// src/sync joins offers: withdrawn ones never leave it; if a typed and an automatic offer of one shop describe the same product
// (same condition, overlapping days, same ingredient or equal cleaned title; in doubt both stay), the typed one wins. Coverage of a shop is the better of both, and typed offers alone are at most `partial`
// unless the person confirms "I entered everything we buy"; its `checkedAt` is the time of that entry
interface OfferSource { chain: string; mode: 'auto' | 'manual'; enabled: boolean; branchCode: string | null;
  state: 'ok' | 'failed' | 'refused' | 'never'; reason: string | null;
  lastTry: string | null; lastGood: string | null; foodCount: number | null }

interface PriceQuote { ingredientId: Id; chain: string; packGrams: number; packCount: number; loose: boolean;
  priceCents: number;          // for all packCount packs
  basis: 'offer' | 'known' | 'estimate'; asOf: DateStr; organic: boolean; offerId?: Id }
```

## Functions between packages

```ts
// WP2 and WP3
ingredients: ReadonlyMap<Id, Ingredient>;   recipes: ReadonlyMap<Id, Recipe>;
checkIngredient(i, { quality, otherKcal?, fibreKnown?, only? }): Finding[];   sharedAliases(aliases, ingredients): { word; ids }[];
aliases: Record<Id, string[]>;                         // src/data/ingredients/aliases.ts, WP2: the one list of other names
                                                       // (Persian script, Latin Persian, synonyms) for WP8, WP11 and WP12
FAMILIES: { id: string; de: string; en: string }[];                               // food selector; Persian labels from WP14
VINEGAR: { itself: Avoid['what'][]; contains: Id[] };                            // offered when someone excludes alcohol
AISLES: { id: Aisle; de: string; en: string }[];   attribution: string;           // WP6 must show the attribution
MEAT_SWAPS: { from: Id; to: Id; recipes: 'all' | Id[] }[];                         // src/data/recipes/swaps.ts, built-in dishes only:
                                                       // the only meats a person may put into `Batch.swaps`; times and steps stay true
// WP4
aroundDishes(ingredientId, recipes, people, ingredients): { recipeId: Id; swaps?: Record<Id, Id> }[];   // for `atLeast`: dishes with this food, swaps included
recipeMeat(recipe, ingredients, swaps?): NonNullable<Ingredient['meat']>;          // the kinds in one pot
nutrition(recipe, scale, ingredients): { kcal; protein; fat; carbs; fibre };      // not proportional to scale: whole pieces
batchItems(recipe, scale, ingredients): { ingredientId; grams; pieces?; group?; raw?; plate? }[];   // at most one `plate` row per ingredient and recipe
mealNutrition(plan, mealKey, recipes, ingredients, people): { kcal; protein; fat; carbs; fibre };   // share x total is wrong once `without` is set;
                               // here and in itemsForBatch every id in `without` is left out, even if its `plate` mark was removed later.
                               // a meal out without `kcalAssumed` counts as an ordinary meal of that slot, as in solve and validateWeek; hence `people`
potStep(recipe, ingredients): 2 | null;           // 2 = raw animal food with `pieceStep` is under one piece at scale 1 (half a chicken): every batch has scale 2, 4
                               // and so on, and one serving is a quarter of scale 2, never half of scale 1. null = any scale. plans/cook-around.md
itemsForBatch(plan, batchId, recipes, ingredients):
  { ingredientId: Id; grams: number; pieces?: number; group?: string; raw?: true; plate?: { mealKey: string; grams: number }[] }[];  // batchItems minus `without`, plus grams per meal for plate items;
                               // cooking screen, list and stock all use this one
                               // here, in mealNutrition and in the labels `Batch.swaps` is applied first; a replaced row carries `insteadOf: Id`.
                               // `Meal.without` and the marks in steps keep the recipe's id
swapsFor(recipe, eaters: Person[], ingredients, chosen?): Record<Id, Id>;         // for one pot: chosen swaps kept, versions added for the eaters. Also for a
                               // recipe opened without a batch (all people) and trial plans; batchItems takes it as optional last argument `swaps`
deriveSwaps(plan, people, recipes, ingredients, today): { plan: WeekPlan; ask: { batchId: Id; foods: Id[] }[] };   // uncooked batches after today: swapsFor.
                               // Due today or earlier: stored swaps stay, `ask` names foods whose version would be new; no answer = ordinary.
                               // Reading takes only `ask` from it: stored swaps change in edits only (lactose-free.md); buildWeek, eatOut and WP9 call swapsFor for dishes they place
notFor(recipe, swaps, person, ingredients): Id[];                                 // foods really in this pot that the person must not get; [] = fine
validateWeek(plan, people, recipes, ingredients, opts: { tripDay?: DateStr | null; stock?: StockItem[]; freezerGrams?: number;
  open: WeekPlan[]; today: DateStr; keep?: Keep; from?: DateStr; timeLimits?: WeekInput['timeLimits']; cookDays?: number; meatDinners?: WeekInput['meatDinners'];
  nextOpenDay?: DateStr }): Problem[];   // as in WeekInput: food cooked before it that is not at home is `shopsClosed`
                               // later trip: fresh from that day; null = no trip, all must be covered; stock = what is at home counts
                               // open, today: as in WeekInput, always given; open is [] if there is no other plan. Without them the
                               // freezer limit would be checked without that week's last dinner
                               // keep, from: as for setPortions; what only they cause is a warning. eaten?: as in WeekInput. timeLimits, cookDays: checked only if given
buildWeek(input: WeekInput): { plan: WeekPlan } | { impossible: Problem[]; proven: boolean; closest: WeekPlan; problems: Problem[] };
                               // closest is always usable; problems are its own, every relaxation included; impossible says why
                               // nextOpenDay: from today until then only food at home is cooked, the usual dishes included; a meal that
                               // this gives nothing for is `eatenOut` with `share: 0` (counted like any meal out, so the others keep
                               // their size), and the week counts as found. Nobody chose such a meal: it is not carried to the next
                               // week, planning again plans it anew, and a person's own "eating out" replaces the mark
setPortions(plan, people, recipes, ingredients, opts?: { keep?: Keep; from?: DateStr }): { plan: WeekPlan; problems: Problem[] };
eatOut(plan, who: Id[], date, slots: Slot[], as: 'eatenOut' | 'skipped', kcalAssumed: Record<string, number>, ctx: WeekInput & { bought: boolean }):
  { options: { plan: WeekPlan; move?: 'later' | 'freeze' | 'drop' | 'smaller'; problems: Problem[];
    freeze?: { stockId: Id; grams: number }[];
    unused?: { stockId: Id; grams: number; useBy: DateStr | null }[];
    portions?: { batchId: Id; grams: number; useBy: DateStr; freeze?: true }[] }[] };   // unused: food at home that no meal needs any more;
                               // portions: the same of cooked dishes. No `move`: only the estimate of a meal out is new. With move `freeze` the dish leaves the week, so nothing is reserved.
                               // ctx.stock is the whole stock, as in buildWeek: food of the plans in ctx.open is subtracted
                               // inside. ctx.freezerGrams is what is left of this week's limit;   // best first
createPortioner(people, recipes, ingredients): { solve(plan, opts?): { plan: WeekPlan; problems: Problem[] } };
allocate(plan, stock, recipes, ingredients, today, opts?: { open?: WeekPlan[]; batchId?: Id; freezerGrams?: number }):   // which stock serves which meal; freezes no more than freezerGrams
                               // open: other plans with uncooked batches; all are served in date order, so next week never
                               // takes this week's food. batchId: only this batch, also when its date has passed ("cooked late")
  { uses: { stockId; ingredientId; batchId; date; grams; freeze?: true }[]; free: StockItem[]; needs: Need[]; later: Need[];
    unknown: UnknownDish[] };  // { planId; batchId; recipeId; cookDate }: dishes of any of these plans that are not in `recipes`; their food is in none of the others
unknownDishes(plans, recipes, ingredients, today): UnknownDish[];                 // those still to be cooked
                               // later = raw garnishes and other food that neither keeps nor fits the freezer: buy on the last open day before the use, or leave out;
                               // also food for dinner on the next regular shopping day, bought on that trip and shown on the next week's list
                               // freeze = freeze before it expires, thaw for this use; so it is not bought again; never for items eaten `raw`.
                               // Dividing a pack for the freezer opens it: the rest lasts only keepsDays.opened. `refill` comes from one plan only, the next to be shopped for
needs(...same): Need[];                                                           // = allocate(...).needs
defaultPlace(ingredient, opened): StockItem['place'];   recipeLabels(recipe, ingredients): Label[];
fitFor(recipe, person, ingredients): { fits: boolean; without: Id[]; because: { ingredientId?: Id; label?: Label }[] };
                               // an avoided item marked `plate` goes into `without`; any other avoided item: the dish does not fit.
                               // excludedLabels (allergy, religion) always exclude the whole dish
                               // optional last argument `swaps`. Full lactose with a version fits, without one it counts as avoided. Also returns
                               // `checkPack: Id[]`: foods with little lactose that the person has not ticked. A food avoided by id includes its versions
allowedFor(recipe, person, ingredients): boolean;                                 // = fitFor(...).fits
toPacks(needs, packsFor, { ingredients, shoppingDay }): { items: ListItem[]; leftovers: StockItem[] };
freezerSpace(ingredient, grams): number;   // room a food takes, in grams of compact food; every sum against freezerGrams uses it
stockAfterShopping(items, stock, ingredients, today): StockItem[];
stockAfterCooking(plan, batchId, stock, recipes, ingredients, today, opts: { open: WeekPlan[] }): StockItem[];   // open is required, [] if there is no other plan
weekStartOf(date, weekday): DateStr;   shopOpen(date, region): boolean;   shoppingDayFor(weekStart, weekday, region): DateStr;   // Sundays and public holidays;
                               // region: one of REGIONS or null; anything else throws
plateGrams(netGrams, shares: { mealKey: string; share: number }[]): Record<string, number>;   // called once per group
// WP5
// Repetition limits (WP4, limits.ts; buildWeek, solve, validateWeek and WP9's fast score use the same ones): a dinner recipe has one
// batch a week; any other recipe is eaten by one person on at most 4 days a week, however many batches that takes; a person's `usual` dish in its slot never counts as repeated. A batch covers a
// second day only if leftovers.days allows it, otherwise each day has its own batch. People who eat the same on a day share a batch.
// Meal.without is filled from fitFor by buildWeek, eatOut and solve, except for meals in `keep`; buildWeek and eatOut fill it there too, unless the meal has been eaten (before today, or named in `eaten`). A kept meal still to come whose dish the person now excludes is replaced, cooked or not. Meal key: person|date|slot
Sync (WP5, src/sync) and AppPort (WP6, src/ui/port.ts, built on Sync; its deriveList recalculates the list after every plan, stock, people or
// settings change, own or remote; nobody else merges lists): lookupBarcode(code) (reply types: WP-15), exportOwn() (weight and own private data only), setShare(on), keepWeightHere(on) (this phone only), snapshot (joined maps, lots, moves), changes with an operation id (several rows in one undoable step), status (also `full`: the server takes nothing more, changes stay on the phone; `storageFull`: the phone's own storage takes nothing more), notices from `/api/me` (backup too old, server restored), conflicts, "finish shopping" and "mark cooked" that count once
// two plans for one week are both kept and shown as a conflict; choosePlan resolves it. Nothing is refused while offline.
// WP8
createPriceBook(data): { quotes(ingredientId, chain, on: DateStr, cards: string[]): PriceQuote[] };
                                                    // cards: "<chain>:card" or "<chain>:app". No quote never means free.
matchOffer(product: ProductText, ctx: MatchContext): MatchResult;                 // also used by WP15 for scanned products
receiptSummary(receipt), stockFromReceipt(...), Receipt, ReceiptLine: see WP-8    // read by WP10 and WP13
// WP11
stockItems(lots, moves, ingredients, today): StockItem[];   preferences(recipes, stock, ...): Record<Id, number>;
rankByStock(...), searchItems(...): see WP-11
// Panels between WP11, WP12 and WP15
StockAdd: ScanPanel;   IngredientPrefill: ScanPanel;      // from WP15; rendered by WP11 and WP12. onStock takes AddPrefill;
                                                          // onStock and onHousehold take `also: Write[]`, saved in the same undoable step
StockUnknownItem: { text; packGrams?; draft?: IngredientDraft; onCreated(ingredientId) };   // from WP12, rendered by WP11;
                                                          // WP11 passes a scanned draft on complete
// Label values, typed or scanned: one check for all, WP2's checkIngredient with quality `label` (5 kcal or 5%, the larger)
// Own and scanned products only (built-in foods: WP-2): "may contain traces" counts as "contains", and so does "not known" until a person confirms the pack
// WP12: own recipes and ingredients use the same types with UUIDs; createCatalogue joins them into the two maps
// its exclusionsFor(person) lists own dishes whose raw/cooked marks are unconfirmed and matter to that person; items from its unconfirmed() count as
// both raw and cooked when a screen offers "Not raw" or "Not cooked";
// WP6's real port adds them to `excludedRecipes` before calling WP4, WP9 or WP11
// WP2 checkIngredient and WP3 check rules can run in the app, so own entries pass the same checks
// WP14
all display formatting: src/i18n/format.ts. Digits and number input: src/i18n/digits.ts, without imports, so pure packages,
                                                       // workers and Node can use it (Latin, Persian and Arabic digits; "1.500" is asked)
                                                       // built with lang.ts as step 0, right after WP1; WP1 ships small stand-ins until their owners replace them: lang.ts and format.ts (WP14), store-version.ts (WP5), src/ui/fake (WP6)
withPersianNames(ingredients)                          // called by WP6's real port before the catalogue is built
// src/i18n/index.ts stays with WP1: loads the dictionary for getLang(), isolates text parameters in every language and passes numeric ones through formatNumber
// WP13
ratingScores(ratings): Record<Id, number>;   targetAdvice(entries, person, ctx, today): Advice | null;
planningScores(...), monthView(...): see WP-13
// WP9
optimise(input: OptimiseInput, onProgress?, signal?): OptimiseResult;             // all types: see WP-9, section 7
startOptimise(input, onProgress?): { result: Promise<OptimiseResult>; cancel(): void };   // Web Worker; screens use only this one
coverWithQuotes(...): see WP-9 (pack choice, src/optimiser/packs.ts), also used by WP10
collectQuotes(book, ingredientIds, chains, tripDay, cards): PriceQuote[];   reprice(option, input, quotes): ShopOption;
// `notSold` (chain, ingredient) is stored by WP8 and set in WP10's screens with "never sold here"
```

## Data flow

The phone keeps a local copy and an outbox of changes, so everything works offline. `src/sync` is the only code that talks to the server's `/api/` (routes: WP-16, section 3). Planning and optimising run on the phone. The server is plain PostgreSQL and one small Node service with its own sign-in, in Docker with fixed limits; the home automation there has priority. The offer job runs there too and writes only offers, coverage and source status, through one database function. Each job has its own database role that may only run its own functions; there is no secret key. A product lookup passes one barcode to Open Food Facts through the server, so it sees the household's internet address but no phone, name or account; a household setting switches lookups off. There are no push notifications in version 1, so no push keys, subscriptions, reminder job or `caveshop_reminders` role.

After a restored backup the server answers `restored`; phones then keep their rows and send everything again.

Every private table has a `household_id` and is protected by row-level security. The database finds the person from the session's hash itself; the app service never names a user. Each account belongs to one person (`claim_person`). Weight is stored per owner and unreadable for the other person unless shared; person B's phone never receives it. Sharing is off by default, a restored backup sets every share to off, and correcting a wrong "I am …" erases that person's owner-only rows. The household export never contains weight; each person exports their own.

**Hosting.** The home server delivers app and API from one address over a private network, so there is no public website. A build contains no server address and no key: the app loads `/config.json` from the server that delivers it: `{ format: 1, release }`. The API address is always `location.origin`. Releases are built and checked by GitHub and fetched by the server: `release-<version>.tar.gz` with `app/`, `server/`, `migrations/`, `deploy/`, `release.json` (with `api`, false until WP5's API is part of the release, and `storeVersion`, the version of the phones' local store; the server never goes back below it) and `headers.json` (which the server applies), plus `.sha256` and the attestation `.sigstore.json`; GitHub never connects to the server, and no GitHub runner is installed there, because strangers can open pull requests in a public repository. No other website may use the same address and port. Everything of ours on the server is named `caveshop` (Compose project, slice, units, folders, command), never just `cave`, because other software there may use similar names.
