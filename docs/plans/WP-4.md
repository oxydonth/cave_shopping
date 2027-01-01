# WP4: Calories, portions and shopping list logic

<!-- privacy: sample-data (all targets below are invented ranges for tests) -->

Goal: pure functions in `src/logic` that turn recipes into a valid week for two people with different targets and tastes, that week into a shopping list, and an evening out into a repaired week. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md) and [PLAN.md](../PLAN.md), section 4.

## 1. Decision and measurements
**Portions: closed form with a small bounded repair.** Without whole pieces, each person's day is independent: a batch is simply the sum of what is eaten from it. Only whole pieces (eggs, rolls) and dishes already cooked tie days and people together, so only those need repair.

All figures come from a scratch prototype on a laptop, with invented people: targets 1,500 to 3,000 kcal minus a buffer of 0 to 15%, protein 10 to 17% of energy.

**Choice of method,** 1,000 random dish combinations chosen without looking at calories, with invented foods, before guests, stock and avoided foods were added. An integer model showed 551 to be impossible, 401 are known to be solvable, 48 are undecided.

| Method | Solved of 401 | Time per week |
|---|---|---|
| Closed form, no repair | 90% | 0.02 to 0.06 ms |
| **Closed form with repair (chosen)** | **97%** | **0.03 to 0.10 ms** |
| Random local search, 20,000 steps | 94% | 16 to 29 ms |

**`buildWeek` with the 74 dishes of [WP-3](WP-3.md)** (nutrition approximate, keeping times estimated, `freezerSpace` factors on): weeks found in %, 200 per cell, with guests, stock, time limits and meals out. Columns are `freezerGrams`; 1,500 is the default. "Earlier" means that a holiday moves the trip while the week stays where it is.

| Setting | Normal trip 0 / 1,000 / **1,500** / 3,000 | One day earlier 0 / 1,000 / 1,500 | Two days earlier 0 / 1,000 / 1,500 |
|---|---|---|---|
| Random targets, nothing avoided | 96 / 96 / **97** / 96 | 90 / 92 / 93 | 87 / 91 / 92 |
| Random targets, 3 avoided foods each | 91 / 94 / **95** / 95 | 87 / 91 / 92 | 81 / 87 / 89 |
| Random targets, 8 avoided foods each | 84 / 84 / **89** / 92 | 75 / 75 / 85 | 58 / 67 / 74 |
| Eight pairs of targets, four meals a day | 100 / 100 / **100** / 100 | 94 / 99 / 100 | 77 / 93 / 94 |
| 3,000 kcal without snack; without breakfast 0 everywhere | 12 / 21 / **23** / 29 | 2 / 5 / 6 | 1 / 2 / 2 |
| One person each: "not raw" for 14 foods; lactose; alcohol; gluten; lactose while the other never eats 3 foods and weekdays allow 30 min | 100 / 100 / **100** / 100 | 100 / 100 / 100 | 100 / 100 / 100 |
| Lactose, both | 100 / 100 / **100** / 100 | 100 / 100 / 100 | 99 / 100 / 100 |
| Never onion | 100 / 100 / **100** / 100 | 100 / 100 / 100 | 99 / 100 / 100 |
| Never onion and garlic | 99 / 100 / **100** / 100 | 93 / 100 / 100 | 42 / 88 / 98 |
| Lactose and egg, one person | 98 / 100 / **100** / 100 | 94 / 99 / 100 | 88 / 98 / 99 |

- **As built** (`build-weeks.test.ts`, 200 weeks per row, `SIM_SIZE=full`, 1,500 g): nothing avoided 99%, 3 avoided 99.5, 8 avoided 94.5, lactose and egg 99.5, all other rows and the usual breakfasts 100. With 0 g: 100, 8 avoided 91.5. Two days earlier 98.5, three 97.5. The rows of the table above are from the prototype.
- **A small freezer is enough, and even none works in most normal weeks.** What still fails are mostly random targets beyond the portion limits or many avoided foods at once.
- 3,000 kcal in three meals fails because of the portion limits: with a day's largest portions still too small, the message says so.
- **Food for the last dinner, bought on the next trip,** occurs in 48 to 79% of weeks: one or two foods, 150 to 290 g. It costs one extra rule in `allocate` and lifts the eight pairs at 0 g from 95 to 100% (60 weeks), so it is built now.
- A found week has about 1 warning "buy it on the day", 2 to 3 after a trip one day earlier, 3 to 5 after two days; more without onion.
- **`freezerSpace(ingredient, grams)`** = grams × 3 for bread and fresh herbs, × 1.5 for vegetables and berries of the `frozen` aisle, × 1 otherwise. My estimates, not measured.
- **`usual` breakfast** (invented: oats, or bread with a topping that keeps 3 days once opened; 1,500 g; 130 to 160 weeks per cell). Found with 0 / 3 / 8 avoided foods: none 99 / 97 / 93%; one person 250 kcal 88 / 82 / 73, 400 kcal 95 / 94 / 85, 600 kcal 98 / 98 / 92; both 250 kcal 81 / 75 / 62, 400 kcal 95 / 91 / 84, 600 kcal 98 / 97 / 92; eight pairs 100% from 400 kcal, 94 and 74% at 250. That person's portions at a limit, nothing avoided: lunch 12% without, 31, 27 and 21% with 250, 400 and 600 kcal; dinner 20%, then 46, 40 and 25%. Protein is met in every found week. **It works while about 700 to 2,400 kcal are left for the other three meals:** a target of 1,300 fails from 700 kcal, 1,500 from 900; 3,000 needs about 600, 3,400 about 900.
- **Fewer dishes, fewer packs:** 200 weeks for 1,750 and 2,650 kcal, first version → now: dishes 28.4 → 17.8, breakfasts and snacks among them 19.8 → 8.8, foods on the list 72.4 → 53.3, packs and pieces 133.5 → 115.8, short-lived leftovers 4.9 → 2.6 kg, foods of which the last pack is used by less than 10% 11.3 → 5.7 (4.8 of these need only that one pack, spices for example).
- Time per call as built: median 12 ms, 95th percentile 21 ms on the test computer. Prototype: median 3 to 5 ms, 95th percentile 26 to 61 ms, worst 268 ms. `solve`: median 0.04 ms, 99th percentile 0.10 ms. `allocate`: 0.29 and 0.58 ms.

## 2. Files
`src/logic`: `limits.ts` (all constants, exported for WP9's fast score), `nutrition.ts` (`batchItems`, `nutrition`, `mealNutrition`, `itemsForBatch`, `cookedGrams` per group), `fit.ts` (`fitFor`, `allowedFor`, `recipeLabels`), `portions.ts` (`createPortioner`, `setPortions`), `validate.ts` (`validateWeek`, `checkPeople`), `build.ts` (`buildWeek`), `eatOut.ts`, `stock.ts` (`allocate`, `needs`, `freezerSpace`, `stockAfterShopping`, `stockAfterCooking`), `packs.ts`, `place.ts`, `holidays.ts` (`weekStartOf`, `shopOpen`, `shoppingDayFor`), `plate.ts`, `test/`. The seeded generator comes from `src/domain/random.ts`. No new runtime dependency; inputs are never changed.

## 3. Rules and constants
| Rule | Value |
|---|---|
| Planned target `T` | `dailyKcal − bufferKcal`. All tolerances and slot shares refer to `T`. A buffer below 0 or from half of `dailyKcal` is `badInput` |
| Week | 7 days from the day after the regular shopping weekday; Saturday shopping: Sunday to Saturday. Every meal is at most 7 days after a normal trip |
| Day / week tolerance | 3% / 1% of `T`; week = all 7 days, meals out included |
| Portion (1 serving = half of scale 1) | breakfast, lunch, dinner 0.5 to 1.8 servings; snack 0.4 to 2 |
| Largest plate, cooked weight, all groups together | breakfast 600 g; lunch, dinner 850 g; snack 400 g |
| Whole pieces | `pieceStep`: rounded to that step, at least one step |
| Unassigned rest of a new batch | at most 2% |
| Repetition | A dish eaten as dinner has one batch a week. Any other dish is eaten by one person on at most 4 days a week. One person eats a batch at most 3 times, never twice a day. `Person.usual` in its slot is exempt from the 4 days, also in `closest`; `buildWeek` gives that dish to nobody in any other place that week |
| Batches | A batch covers a second day only if `leftovers.days` allows it, otherwise each day has its own. People who eat the same dish on a day share a batch; two batches are `repeated`, also if they were cooked on different days |
| Same dish | same `rootId ?? id`, here and for `recentRecipes`, `ratings`, `prefer`, exclusions and swaps. Batches keep their exact version |
| **How long an item lasts,** counted from shopping | `keepsDays.closed`. After that: (1) with `keepsDays.frozen` and not `raw`: frozen on the shopping day, thawed in the fridge from the day before use. (2) `raw`, `plate` and not `rawAnimal`: warning `buyOnDay`. (3) otherwise `notFresh`; but in a `usual` meal food that is neither `rawAnimal` nor from the `frozen` aisle gives only `buyOnDay`, also if it does not fit the freezer. **Dinner on the last day,** which is the next regular shopping day: whatever would not keep unfrozen is bought on that trip, without freezing or warning |
| `cookEarly` | no rule of its own: raw mince and fish last 1 day, poultry 2, later only by (1). Fish without `keepsDays.frozen` can never come later. This is WP-11's rule for thawed food: day of thawing + the smaller of 2 and `closed` |
| `freezerGrams` | Whole packs from the `frozen` aisle + everything frozen this week + frozen portions, each through `freezerSpace`. The caller passes `freezerWeek.grams` if its `weekStart` is this plan's. Hard limit; code `freezerFull` |
| `cookDays` | Days on which a dinner is cooked. More than asked: warning `cookDaysOver` |
| Low target | warning `targetLow` below 1,200 kcal of `dailyKcal`, never a block |

**Meals out or skipped are facts, not mistakes.** If the meal out plus the smallest other portions is still above `T + 3%`, or everything at its largest is still below, the day gets a *warning* and its remaining meals go to that limit. It is a warning only if they are there, within 1.5% of `T` (5% for protein); with anything better in reach the day is an error. A week beyond its 1% is a warning only if a fixed day or a meal out puts it out of reach. A meal out without `kcalAssumed` counts as an ordinary meal of its slot, in the solver, the validator and `mealNutrition`. The other days may move up to 3% to balance the week. Without such a day's excess the week must lie within 3%; then the week message is a warning too. Protein: a meal out has unknown protein, so the minimum shrinks by its part of `T`.

## 4. Amounts, tastes and guests
- **`batchItems`:** `grams × scale` per item row; rows are never merged. With `pieceStep`, one piece has `e = gramsPerPiece × edibleShare` edible grams, because `gramsPerPiece` is bought weight. Pieces `n = max(step, floor(grams × scale / e / step + 0.5) × step)`, grams `n × e`. `nutrition` sums `per100g × grams / 100`; `cookedFactor`, 1 if missing, is used only for plate limits and the expected pot weight. Calories are not proportional to scale.
- **`fitFor`:** a row is avoided if its ingredient or `family` matches and `when` is `always`, or equals its state (`raw` mark or not). Avoided and `plate`: into `without`. Avoided and not `plate`: the dish does not fit. An excluded label or recipe always excludes the whole dish; an excluded recipe alone gives an empty `because`. New rule: if `without` would remove more than half of the calories, the dish does not fit.
- **One person's portion** is `share` of every row, minus the rows in `without`. Calories, protein and plate weight are calculated from that remainder, so the solver raises the share to close the gap. The other person's plate does not change.
- **`without` and rows:** if the recipe marks a row of that ingredient as `plate`, only those rows are left out; the same food cooked into the dish stays. If no row is marked any more, every row with that id is left out, so past days stay as they were.
- **`itemsForBatch`:** a `plate` row's grams × (1 − shares of those who go without), listed per meal; guests always get everything. Pieces are then rounded up to whole steps. Everything that cooks, buys or subtracts uses it. If nobody takes it, it is not bought.
- **Guests** eat from the batch most household members eat at that meal; ties go to the lower batch id. Their part is `servings / (2 × scale)`, so scale = household part + servings / 2. At breakfast or snack with guests both people share one dish. If nobody of the household eats there: warning `guestsAlone`, nothing is cooked.
- **`plateGrams`** divides one weighed group by share, unrounded. `plate` rows are in no pot and come from `itemsForBatch`. It throws `RangeError` if the net weight is not positive, a share is negative or they exceed 1. On later days divide each share by the sum still in the pot.

## 5. Algorithms
### solve and setPortions
1. **Settle `without`** from `fitFor` for every meal not in `keep` and not before `from`. Only then portions. **WP9's two assumptions hold:** `without` is settled first, and the result depends on plan, people, recipes and ingredients only, never on shop, price or stock (200 plans solved twice, identical).
2. **Day budget** `B = T − meals out`; each remaining meal wants `B × slot share / sum of active shares`. Bounds per meal and person from section 3, whichever of servings and plate weight is tighter.
3. **Fill the day:** `k = clip(c × wanted, lo, hi)` with `sum k = B`; find `c` by clipping the side with the larger total violation, at most one pass per meal. Outside the summed bounds use the nearer bound.
4. **Protein:** if short, blend towards the richest filling (start at `lo`, add in order of protein per kcal) by the smallest part that reaches the minimum; if that fails, repeat with the day 2.5% above `T`.
5. **Fixed first:** kept shares and cooked batches keep their place; what is left of a cooked batch is divided among its free meals, never more than is there. Then refill those days.
6. **Whole pieces,** batches with most eaters first. `f` = kcal of the full batch / kcal of this person's version, so a meal takes `k × f` of the pot. Between two rounding edges the piece count is constant and the wanted total gives a quadratic equation in the scale (because of guests). Sort the solutions by distance, stay 1e-6 off the edges, take the best, divide it as in step 3, refill the days it touches.
7. **Repair,** up to 3 rounds: for each piece batch on a day outside its limits try the 4 nearest scales and the 3 nearest to "current total plus what the days lack". Smallest violation wins: percentage points beyond 3%, + 100 × portion excess / `T`, + 2 × relative protein gap.
8. **Week:** beyond 0.95%, shift days with free meals by at most 2.9% until 0.5% is left. Undo a shift that makes its day worse.

**Fixed or free** (`keep`, in every function): a kept batch keeps dish and date. `scale > 0` fixes its amount, `scale: 0` leaves it free. A kept meal with `share` is fixed, without `share` its portion is free. `cooked` batches and everything before `from` are always fixed. `from` is a whole day; meals already eaten on that day belong into `keep` with their share. Problems caused only by fixed meals are warnings, except `avoided`, `excluded`, `freezerFull` and `notFresh` of `rawAnimal` food. `avoided` and `excluded` are warnings for meals that have been eaten: before `from`, or on that day if `eaten` names them. **Cooked is not eaten,** and what is not known counts as still to come. Then an excluded label or dish is an error, also from a pot that is ready: `buildWeek` and `eatOut` give that person another dish or leave the meal open, the others keep the pot. A dish that is not cooked yet and loses everybody leaves the week. Avoided food is left off the plate; inside a pot that is ready it is a warning, and the week is still found. Measured with 799 weeks changed on a random day: nothing before `from` moved. After a swapped dinner 94% were valid at once; new "not raw" marks left a dish that no longer fits in 49%.

**Tastes change during a week:** `setPortions(..., { from: today })` refreshes `without` on free meals, those from cooked batches included, since `plate` items go on at the table. A dish that no longer fits gives `avoided`. One tap then calls `buildWeek` with everything else in `keep`.

### validateWeek
Recalculates from scales and shares with its own sums; it shares only `itemsForBatch`, `fitFor` and `limits` with the solver. It checks ids, a meal for every active slot, shares with guests, day, week, protein, portions, exclusions, avoided food on a plate (an error unless it has been eaten), `cookDate` to `cookDate + leftovers.days`, repetition, shared batches and freshness. `setPortions` and `solve` report `repeated` by the same function, but never change dishes. **Freshness** as in section 3, counted from `tripDay ?? shoppingDay`, for whatever stock does not cover. `buyOnDay` names person, day of use, dish, ingredient and in `actual` the calories missing if it is left out; the day to buy it is the last one up to the use for which `shopOpen` is true (WP-6 shows it). If such items make up more than half of a dish, it is `notFresh`.

### buildWeek
**Starting in the middle of a week** needs no special case: the caller puts the past days into `keep` as `skipped` and sets `shoppingDay` to the next open day, from which freshness counts. Skipped days get no dish, no problem and no part in the week's sum. With 1 to 6 days skipped, 96 to 99% of weeks were found (0 and 1,000 g, 150 per case), none with a dish on a past day. If two plans overlap, the newer one counts from its first day; callers pass plans already cut that way (WP-6). While the shops are closed the caller also gives `nextOpenDay`: from today until then only food at home is cooked (`shopsClosed` otherwise, also for what would be bought on the day), and a meal that this gives nothing for is `eatenOut`, so that the other meals keep their size (`week/closed.ts`). After the search such a meal still gets a dish if the food at home is enough for portions within the limits, however small the pot, also a dish of every day. What another plan cooks before the shops open keeps its food: a dish that takes it is `shopsClosed`.

1. **Pool** per slot, day and eaters: slot, not `retired`, `minutes.total` within the weekday's limit, fits everyone who eats it, fresh, nobody's `usual`. Kept dishes skip these checks. (Without the `usual` part the other person got the same dish on the same day, or it became a dinner: `repeated`, only 33% found in the worst case.)
2. **Prove impossibility** per person and day over all permitted recipes, leftovers included, only for days without a meal out or skipped, kept meals of fixed amount counted with exactly that: no recipe for a slot; largest day under the target; smallest day over it; protein below the minimum by `min over λ of λ × kcal limit + sum of the best (density − λ) × kcal`. Pieces are rounded, and grams to freeze taken at the smallest portion, in favour of "possible".
3. **Skeleton:** kept dishes and guest dinners fix cooking days; add days up to `cookDays` so that the longest gap is smallest. Other dinners come from the last batch while it keeps, also when no new dish is left. Lunch is yesterday's dinner if it keeps, suits everyone, has portions left and is not today's dinner; otherwise a lunch dish. No shared dish: each gets their own. Breakfast and snacks are chosen per person, one new batch per dish and day.
4. **Choose** the lowest score: random 0 to 0.6; + 0 to 2 for the mood of the week, drawn once per dish, so that not every week ends with the same cheapest dishes; + 2 per use this week for lunch and dinner, for breakfast and snacks only + 0.3 per day on which the person has had it; + 0.15 per food not bought yet, + 0.35 if it keeps less than 14 days once opened; + 0.2 per dish with the same main food beyond 2; + 4 × relative miss of the slot target outside the bounds; + 1.5 × relative protein gap; + 1 if recent; + 0.5 if a stock-up item is missing; + 0.5 per dinner beyond 4 of one cuisine; + 0.1 per item in `without`; − 0.5 × `ratings`; − 0.6 × `prefer`.
   - **Short-lived food first, freezing last:** − 1 for a dish with food that keeps at most 3 days, cooked while fresh; + 1.2 and + 2 per kg for food to freeze; + 0.45 and + 1.5 per kg for new packs from the `frozen` aisle; + 0.6 per garnish to buy on the day; none of this for the last dinner; for dinners + 0.5 × the part of later cooking days on which the dish would also work (0.8 from the third start).
   - A dish that would exceed `freezerGrams` is taken only if nothing else is left, + 1 per 250 g; step 5 must then remove the excess.
5. **Portion and validate.** Up to 30 swaps per start: pick a problem, pick a free dish it concerns, try the best of 4 random permitted replacements, keep it if the weighted problems do not grow (missing meal 10; stale, freezer, repeated or avoided 8; too slow 3; other 1). All checks run each time, freshness and freezer included.
   - **A pinned dish too much for the freezer** keeps its day, but not its size: later meals get another dish, lunches first, then the pot is cooked just small enough. Of 100 pinned dinners 0 fail for this reason at 1,500 g and a few at 700 g, for which no week exists.
   - **Leftovers of a fixed amount** can make a day short, which is only a warning. Then up to 10 more starts look for a week without one, and leftovers must be enough for a whole meal.
   - **Packs that fit** (`week/fit-packs.ts`), once a week is found: if a food needs only a little more than full packs, its dishes are cooked up to 15% smaller and the solver fills the days again, so calories and list stay exact. Raw meat and fish first, then what spoils; at most 8 tries; kept and usual dishes never change. If the fitted week is not valid, the unfitted one is the answer. Not for single pieces, nor for a second pack that is needed because the open one does not keep.
6. **Fixed limit:** at most 20 starts and **250 calls of `solve`** in all, the last 30 for step 7; no clock, so results repeat. Worst case 0.27 s here, about 1.4 s on a phone if that is 5 times slower.
7. **Closest week, always,** also when `proven` (4 starts are made for it). Where no dish fits, first the time limit is ignored (`overTime`, with minutes), then the slot stays open (`missingMeal`). The best week gets 24 more swaps. After that every dish that is still stale, over the freezer limit, repeated or too old is taken out and its meal left open. Avoided foods, labels, freshness, repetition and `freezerGrams` are therefore never relaxed, except by the household's own kept dishes. Calorie misses stay and are named.

The answer is a plan, or `proven: true` with the exact limit, or `proven: false`: **the search ran out of attempts**; the interface may offer "Try again" with another seed and never says that no week exists. `tooFewDishes` names the slot; it is `freezerFull` with date and slot if a larger freezer would fill the meal. `buildWeek` counts everything before `today` as eaten, so a new dislike does not stop the rest of the week; check its answer with `from: today`. **Several seeds (WP9 uses six):** stop at the first `proven: true`, and after two failures without any plan; worst then about 0.55 s here.

Measured: in all runs every failed week had a closest one, none with a forbidden food, a stale dish or a freezer over the limit. Mean open meals per failed week, of 56: at most 2 after a normal trip at 1,500 g, 5 after an earlier one. `cookDays` 3, 4 and 5 were kept in 900 of 900 weeks. One pinned dinner of any kind on any day: found in 382 of 400 at 1,500 g, 234 at 0 g; two: 350 and 139; the pinned dish always stayed. The rest needed more freezer than allowed and says `freezerFull`.

### eatOut
Gets the **whole** stock and the other weeks in `ctx.open`, and subtracts them itself. **If `date` is today,** all meals of both people before the first changed slot (order: breakfast, lunch, snack, dinner) are fixed, with the amounts of their dishes. In 800 evenings out "tonight" none of them changed; after a large restaurant meal the day honestly shows +14%.

Then it marks the meals, takes the estimates from `kcalAssumed`, and looks for the best use of the dish that lost most calories. Other dishes of that day shrink or disappear.

| Move | Not cooked yet | Already cooked |
|---|---|---|
| `smaller` | Someone still eats it, now or as a later lunch: scale down; if nobody is left on the day, cook it on the first day it is eaten | – |
| `later` | Nobody eats it that day: try every later meal of that slot with a free dish; that dish leaves the week | The spare portion replaces the same person's next lunch or dinner within `leftovers.days` |
| `freeze` | Only after shopping: the dish leaves the week, its short-lived food that can be frozen is frozen. Only if it fits into what is left of `freezerGrams` | Only if `leftovers.freezable` and the portion's weight fits |
| `drop` | The dish leaves the week, food stays free in stock | The portion is left over |

Meals that lose their food get a new dish: score as above, after shopping + 4 × the part not at home. Then only the changed days are solved, all others fixed; this was enough in 58 to 95% of cases. Otherwise solve all days to come, then also exchange other dishes, with 30 swaps. **Order:** fewest errors, then bought grams that will spoil before the next week's second day + grams to buy again + 30 per meal at home that gets another dish + 60 per person whose week misses the target; cooked portions that are left over and not frozen count with their weight; ties `smaller, later, freeze, drop`. One option per move; without `move` if only the estimate of a meal out is new. There is always one: if no dish fits, first ignore the time limit (`overTime`), then leave the meal open (`missingMeal`).

**Food already bought** never disappears silently: each option lists in `unused` what was meant for this week and is now free (`stockId`, grams, `useBy`), apart from `freeze`, counted by food and not by pack. `portions` does the same for every cooked dish (`batchId`, grams on the plate, `useBy`, and `freeze` if it can be frozen and fits). A dish moved later keeps its food. Guests stay if somebody eats at home with them, otherwise they are removed. **Undo:** the input is never changed, so the screen restores the old plan.

**Honest days:** portions never go below the smallest serving to make room for a large meal out. What cannot be balanced is told as a warning: `dayOver`, `dayUnder`, `weekOver`, `weekUnder`, with `actual` and `limit`.

As built (`src/logic/eatOut.ts`, `eat-out/`), 1,500 cases with the real dishes at 0, 1,000 and 1,500 g (one or both, one meal or whole day, before and after shopping, some already cooked): best option without errors in all of them, always an option, past meals never changed; median 9 ms, 95th percentile 40 ms on the test computer.

### allocate, list and freezing
- **Uses:** `itemsForBatch / edibleShare`, summed per batch, ingredient and raw or not, in date order over `opts.open` and the plan. Skip `cooked` batches and dates before `today`. With `batchId` that batch counts as cooked today and first; all others keep their reservations, but only its uses are returned.
- **Opened packs:** a sealed pack that is not loose ends at its first use + `keepsDays.opened`; a pack from the home freezer at its first use + the smaller of 2 and `closed`; the `frozen` aisle has no such limit. **Freezing a part opens the pack on that day:** meals the rest would not reach are frozen as well.
- **Who gets what:** first food that lasts without freezing, earliest end first, opened first, among frozen portions the smallest that is enough. Then food that ends earlier but can be frozen: not thawed, not frozen, still good today, use within `keepsDays.frozen`; marked `freeze`. `raw` rows take neither frozen, thawed nor `freeze` food, except from the `frozen` aisle.
- **Several orders:** if something is short or has to be frozen, also try raw rows first, freezable food last, frozen food first, small or large portions first, and portions that make exactly one dish kept for it; then keep the smallest shortage. If something is still short, single uses are tried with each pack. **Ids never decide:** packs with equal dates are told apart by what they hold, since ids are given after the list was written. In 3,000 small cases all but 2 equalled the best possible (a little too much bought).
- **While cooking** (`batchId`) nothing is planned to be frozen, as the room may be used up.
- **`freezerGrams`:** new packs of the `frozen` aisle count first. If the sum is over the limit, the last dinner freezes nothing; then come raw meat, other food that cannot last otherwise, and freezing that only saves a pack, small amounts first. What no longer fits gets no mark; raw meat stays in `needs`, the rest goes to `later`. The caller passes what is left of this week's limit; without the option there is none.
- **`needs`** are enough to cook the whole week: packs from the ingredient's list are added until stock and purchases together serve every use, so milk on Monday and Sunday gives two packs. `grams` can therefore be more than the dishes use (`usedGrams`). Larger offer packs can hide this; WP9 repeats `allocate` on what it would buy.
- **`later`** holds with their date, and never in `needs`, so nothing is bought too early: (a) `raw` `plate` items that would be past their date; (b) for the dinner on the last day, everything that would not keep unfrozen, and packs of the `frozen` aisle that only this dinner uses; (c) anything else but `rawAnimal` that neither keeps nor fits the freezer, such as bread for the last two days: bought in time it would only spoil. Freshness counts from the plan's `shoppingDay`, or from `today` once that has passed; (b) stays in `later` until the next trip.
- **Stock and the last dinner:** it may use what is at home, freezing included, but is served after all other uses. Otherwise it took frozen bread from breakfasts (up to 3 of 300 weeks).
- **Next week's list takes (b) over:** its `needs` hold it already, marked `takenOverGrams`, so nobody adds it again. It takes room in the freezer, so `buildWeek` and `validateWeek` get `open`: a dish that no longer fits beside it is `freezerFull`; if the older week alone is too much, that is a warning without a dish. Cooking must pass the other plan in `open`, or the last dinner takes the new week's packs (6 to 21 of 300).
- **Cook-through:** list bought exactly, marks frozen, everything cooked day by day, garnishes of `later` bought on the day. With random ids and 12 items at home, in the reviewer's simulation: 895 runs of two weeks, 27 g missing in one, shown six days before the meal but after the trip (seven frozen portions of mince that block each other); 953 single weeks, four last dinners short, shown on the shopping day and bought on the next trip. The freezer limit was never exceeded. With a `usual` breakfast: 3 of 480, never its own food. For a topping needed on 7 days the packs equal the fewest possible in all 1,836 combinations of amount, pack and days; by weight alone 190 would be too few.
- **Dishes of open plans** stay in `recipes` even if this plan may not have them: they are kept out of the choice (`openKitchen(…, gone)`), else their food would not be reserved. For dishes that are not in `recipes` at all see the next point.
- **Dishes that this phone does not know** (from a newer app, or an own recipe that has not arrived; `isKnown` in `fixed.ts`), in this plan or another one: nothing throws, except `mealNutrition` and `itemsForBatch` when asked for exactly that dish. The dish keeps its day, eaters and portions; if somebody eats out, less of it is cooked and the others get as much as before. Its calories count like a meal out without an estimate, so the other meals keep their size. Its food is not guessed: nothing is reserved for it, nothing taken out of the stock, nothing put on the list. `deriveList` then neither removes rows of a plan nor asks for less, since another phone may have written them for that dish. What excluded labels forbid holds for all known dishes; whether the unknown one suits anybody cannot be said.
  **What the screens get to show:** `Allocation.unknown` (also in `Snapshot.allocation`) and `ListChanges.unknown` (only if there are any): `{ planId, batchId, recipeId, cookDate }` for each such dish still to be cooked, in this plan and in `open`; the same from `unknownDishes(plans, recipes, ingredients, today)`. `validateWeek` names them as `unknownId`: in this plan an error, or a warning once the dish is kept, cooked or over; in another plan a warning with the `date` it is cooked. To say: this phone does not know one dish of that day; its food may be missing from the list, and food at home may be planned twice; update the app or synchronize; allergies cannot be checked for it. After "mark cooked" its food has to be taken out by hand.
- **Open plans:** in 194 constructed cases (shopping 2 or 3 days early, food for the last meals at home) ignoring `open` made every list too short; with it none was. `buildWeek`, `validateWeek` and `eatOut` therefore get the whole stock and `open`, and see the same as `allocate` later.
- **Preview of what to freeze:** `allocate` on `stockAfterShopping` of the list.
- **toPacks:** least grams, then fewest packs; equal to an exact reference in 5,000 cases. Without packs: whole grams, rounded up. Surplus becomes stock with `id`, `defaultPlace`, `level: 'exact'`; `part` is 1, `chain` null. **`stockUp` items this week needs go on the main list** (`list: 'week'`); only the `refill`, if less than this week's use would remain, goes on the stock-up list.
- **stockAfterShopping:** one item per pack, loose goods one item, use-by `today + closed`, `defaultPlace`; items without an ingredient are skipped. Freezing is a tap in WP11, never assumed.
- **stockAfterCooking** subtracts what `allocate` with `batchId` returns and stops at 0. A started pack becomes `opened` with the earlier of its date and `today + opened`; loose goods stay as they are. The rest of a frozen pack becomes `thawed` and ends after the smaller of 2 and `keepsDays.closed` days, as in WP-11, except from the `frozen` aisle.
- **defaultPlace** follows WP-11, section 2. Stock of `rawAnimal` food with unknown age never arrives here (WP11); if `useBy` is null for it all the same, `allocate` leaves it out.

### Shopping day
`weekStartOf(date, weekday)`: the latest day after such a weekday that is not later than `date`. `shoppingDayFor`: the day before `weekStart`; while the shop is closed, one day earlier. Never later, or the first meals would lack food. In all regions from 2026 to 2035 this is at most 3 days earlier. For Saturday it is one day in 2.6% and two days in 0.2% of weeks; the week itself never moves, so its last day can then be 8 or 9 days after the trip (section 1). `shopOpen` is false on Sundays, the nine nationwide holidays and those of the region:

| Holiday | Regions |
|---|---|
| 6 January | BW BY ST |
| 8 March | BE MV |
| Corpus Christi (Easter + 60) | BW BY HE NW RP SL |
| 15 August | BY SL |
| 20 September | TH |
| 31 October | BB HB HH MV NI SN ST SH TH |
| 1 November | BW BY NW RP SL |
| Wednesday before 23 November | SN |

Region null: nationwide only; an unknown code is an error. **Open:** whether 17 June 2028 is a one-off holiday in Berlin; no source in the repository. Holidays of single municipalities are left out; 15 August counts in all of BY, though not every place there has it. The moving dates for 2027 and 2028 agree with the published list. Source: [DGB](https://www.dgb.de/service/ratgeber/feiertage/), not checked against the state laws.

## 6. Problem codes
`dayOver, dayUnder, weekOver, weekUnder, proteinLow, portionSmall, portionLarge, sharesWrong, missingMeal, unknownId, excluded, avoided, lactose, tooOld, beforeCooking, repeated, notFresh, shopsClosed, buyOnDay, freezerFull, overTime, cookDaysOver, guestsAlone, noRecipeForSlot, tooFewDishes, targetTooHigh, targetTooLow, proteinTooHigh, badInput, targetLow, wrongSlot, retired, needlessWithout`.

`lactose`: somebody who needs lactose-free food gets the ordinary one from this pot, named by `ingredientId`; an error like an excluded label, also from a ready pot, and a warning once eaten.

`badInput`: a number that is none, negative or beyond `BOUNDS` in `limits.ts` (for example a scale outside 0.001 to 100, or 10 kg of one ingredient at scale 1), in people, plan, recipes, foods or options, and `without` for food that is not added on the plate. `wrongSlot`: a dish for another meal; a dinner's leftovers may be a lunch from the next day on; a warning for kept dishes. `retired` (warning): a retired dish that is not in `keep`. `needlessWithout` (warning): the person does not avoid it. `guestsAlone` also names guests at a pot from which nobody of the household eats at that meal. `repeated` also covers one dish from two batches on one day.

## 7. Speed budget
On the development machine: `createPortioner` 2 ms per 60 recipes; 250 `solve` with the check in them under 0.2 s in all (measured 0.10 to 0.17 s on a busy laptop; most of it is the check); `allocate` 2.65 ms in the review against 1.30 for the prototype, accepted; since then 1.2 times that in the median and twice in the 95th percentile, measured side by side on a busy laptop (0.9 and 2 ms without stock; 1.3 and 1.9 ms with 25 items at home); `eatOut` 95th percentile 60 ms; `buildWeek` never more than 250 solves; on the test computer median 12 ms, 95th percentile about 0.3 s for difficult random households, slowest 0.44 s. On a phone that may be 2 to 5 s, so screens must not call it on the page's own thread: run it in a Web Worker (its input is plain data and Maps, which can be sent) as WP9 does. **WP9:** 200 solves with `allocate` cost about 0.1 s. Call `allocate` only for weeks without errors, and reuse solved weeks for every shop. Phones are assumed to be 5 times slower; not measured.

## 8. Build steps
Each step is a pull request with its own review; 2a to 2c can be three.
1. All typed signatures first, because WP6 needs them; `limits`, `nutrition`, `fit`, and invented test data (57 foods, 67 recipes) for hand-calculated cases. WP-3's drafts and estimated keeping times stand in until WP2 and WP3 deliver.
2. In parallel: (a) `validate`, then `portions`; (b) `stock`, `packs`, `place`, `plate`; (c) `holidays`.
3. `build`, then `eatOut`; the long tests and speed tests.
4. When WP2 and WP3 are finished, before WP6's real port: repeat the table of section 1 with the real values; tune only `limits.ts`. A setting below its target needs dishes, not weaker rules.

## 9. Tests
Long tests follow WP-1's `SIM_SIZE`. `small`: 40 weeks per setting, normal trip, 1,500 g, 7 s here, expected below 20 s on GitHub (not measured there), and a fifth of every other count below. `full`: 200 weeks per setting for each target below.

| Point | Test |
|---|---|
| Weeks meet the tolerances or say why not | 1,000 weeks with all inputs, checked by a second, simple checker, time limits included. Each proof is attacked with 200 random weeks; none may be valid |
| Real dishes, fixed settings | WP-3's pool, every row of section 1 except 3,000 kcal in three meals. Targets below |
| Failure is useful | Every failed week has `closest`; no closest week holds an avoided or excluded food, a dish past its date, a freezer over the limit; each open or slow meal has its problem. Planted: only one breakfast fits; nothing fits at all; every dish too slow |
| Freezer | 0, 1,000, 1,500, 3,000 g, trip 1, 2 and 3 days before the week: load, counted by a second function with the factors, never above the limit. Mince for Friday after Saturday shopping is refused at 0 g and frozen at 1,000 g; 750 g of frozen peas count 1,125, 300 g of bread 900; fish without `keepsDays.frozen` always refused after its day. A kept dish over the limit is named |
| Portions stay good | About 400 stored seeds known to be solvable: at least 95% solved |
| Search is bounded | A pool made to fail: never more than 250 solves, `proven: false`, same answer twice |
| Repetition | A breakfast that keeps 0 days on 4 days is valid with 4 batches, on 5 days `repeated`; as that person's `usual` on 7 days valid, with the same grams every day, while the same dish on 5 days for the other person is still `repeated`; both have it with 1 and 1.5 servings: one batch a day, scale 1.25, shares 0.4 and 0.6; a `usual` dish that is also a lunch or dinner dish is chosen nowhere else; daily bread at 0 g: warning, in `later` for the last two days, not in `needs`; a topping that keeps 3 days opened gets a second pack although one is enough by weight; one batch over two days gives `tooOld`; two people with the same breakfast share one batch, two batches are reported |
| Tastes | Raw carrot avoided: the sticks go into `without`, the carrot in the sauce stays; the same with cucumber and radish on the plate; same food raw and cooked in one dish; two people avoid different items of one dish; a family; an item avoided by both is not bought; a label excludes the dish; the other plate's grams are unchanged; an avoided food on a plate is an error; new `avoids` in a running week. After a mark is removed, `mealNutrition` and `itemsForBatch` of a past meal stay the same |
| Own recipe versions | Two versions of one root count as one dish for repetition, recent, ratings, `prefer` and exclusions; the batch keeps the older version's amounts |
| Pieces | Egg with `edibleShare` 0.89 and avocado 0.75: hand-calculated calories, grams and packs. Fails if the share is ignored |
| The list lasts | Buy exactly the list, freeze as marked, cook everything with `stockAfterCooking`, day by day: nothing is missing, except garnishes announced in `later`. Fails if opened packs are ignored (82 to 95% of weeks). The shortage equals full enumeration on small cases |
| Freezing | Meat for the sixth day is not bought twice; thawed food never gets `freeze`; raw herbs never come from the freezer; food that lasts goes first; the preview equals the marks after shopping; `rawAnimal` stock without a date is not used |
| Garnish to buy on the day | Chives (here 5 days) bought on Saturday for lunch on Friday: in `later`, not in `needs`; from Sunday on in `needs`. Never for `rawAnimal`, nor for items without `raw` or `plate` |
| Last dinner | Mince for Saturday's dinner: in `later`, no freezer load, no `freeze`, no problem; the same dish on Friday is frozen or refused; leftovers from an earlier day do not count as this dinner. Two weeks in a row: both lists bought, everything cooked, nothing missing in the first. Frozen bread goes to breakfast first |
| Midweek start | 1 to 6 days skipped, shopping today or tomorrow: no dish, need or problem for a past day; freshness from the new `shoppingDay` |
| Speciality items | Saffron needed on Tuesday and not at home: on the main list; only a refill: on the stock-up list |
| Hand-calculated `itemsForBatch` | Three dishes with `plate` items, two people who go without different ones, guests, pieces: written down as numbers, since solver and validator share this function |
| Cooking days | Asked for 3, 4, 5; a pool whose dishes keep 0 days gives `cookDaysOver` |
| Two weeks on one list | Shopping on Friday with Saturday uncooked: Saturday's food is not free. Fails if `open` is ignored |
| Cooked late | Dated two days ago, marked today: subtracted with `batchId`, skipped without. One ingredient in two groups gives one use per stock item |
| Eating out | Tonight: breakfast, lunch and snack keep their grams, for both. The whole stock and an open week with 300 of 500 g rice reserved: 200 g are free, not less. Every move, before and after shopping, one person, both, whole day; past amounts unchanged; food bought for a moved dish is not on the list again; always at least one option |
| Pot to plate | Hand-calculated, two groups with different net weights; `plate` items never included; the sum is at most the net weight |
| Week start, shopping day | `weekStartOf` for all 7 weekdays, on, before and after the day, over new year; Easter Monday, 25 December to a Sunday, each region's holidays, new year; a holiday moves the trip, never `weekStart` |
| Mistakes are noticed | Break a valid week once per code; `validateWeek` reports exactly that code |

**Invariants:** same input, same output; inputs unchanged; shares and guests add up to at most 1; pieces are whole steps; fixed meals and scales do not move; more stock never increases a need; no stock item is used beyond its grams; nothing excluded, avoided or retired is served; `prefer` and `ratings` never make a week invalid; no NaN for empty weeks or a protein minimum of 0; unknown ingredient ids in stock are ignored.

**Targets,** three standard errors below section 1, so that chance alone hardly fails a run. Random targets with 0 / 3 / 8 avoided foods, then every other row:

| Run | 0 / 3 / 8 avoided | Other rows |
|---|---|---|
| `small`: 40 weeks, 1,500 g, normal trip | 89 / 84 / 74% | 95% |
| `full`, normal trip, 1,500 g | 93 / 90 / 82% | 97% |
| `full`, normal trip, 1,000 g | 91 / 89 / 76% | 97% |
| `full`, normal trip, 0 g | 91 / 85 / 76% | 95% |
| `full`, one day earlier, 1,500 g | 87 / 86 / 77% | 96% |

## 10. Risks and known limits
- **Late in the week depends on the pool,** keeping times above all: many vegetables keep 7 days by estimate and are needed on the seventh. If WP2 gives them 6, the table looks more like "one day earlier".
- `freezerGrams` counts what goes in this week. It does not know how full the freezer is; `freezerWeek` covers that.
- The last dinner assumes a trip that day or shortly before. If a holiday moves it by two days, fresh mince or fish no longer lasts: the next week's list then freezes it or the dish is swapped.
- `plate` items for a leftover meal are counted as used on the cooking day.
- `plate` pieces can give one person "about 1.1 eggs"; the list rounds up.
- If a mark is removed from a dish that also contains the same food cooked, past meals leave out both.
- `cookDays` 3 to 7 was tried. Leftovers do not cross into the next week.
- The list is strict: 505 g needed with 500 g packs means two packs. `buildWeek` avoids most such cases by cooking less; `allocate` never leaves a shortfall, or the list would not last. What remains is mostly a second pack because the open one goes off before the last use.
- Many guests can need more than one pot; the app does not check pot size.

## 11. Contract change requests
**Lactose-free versions:** `Batch.swaps`, `deriveSwaps`, `notFor`; owner of step L1: [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** `aroundDishes`, `atLeast`, `potStep` and `meatDinners`, which the repair in step 5 of `buildWeek` must check too, in step A2. With `potStep` 2 these read scale 2, not 1: the proof and the score of `buildWeek`, the half-of-calories rule in `fitFor`, and `solve`, which then only chooses among scales 2, 4 and so on and leaves a rest: [cook-around.md](cook-around.md).

None.

## 12. Questions for the owner
None that block building. Defaults to confirm with WP6: 5 cooking days, lunch from the previous dinner, portions up to 1.8 servings.
