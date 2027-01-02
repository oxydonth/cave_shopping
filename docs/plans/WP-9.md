# WP9: Shop and meal optimiser

Goal: choose the week's dishes and the shop together, so that food at home is used first and the rest costs little, without breaking any calorie, protein, variety or freezer rule. See section 4 of [PLAN.md](../PLAN.md); contracts in [ARCHITECTURE.md](../ARCHITECTURE.md).

**Built** on 2027-01-01; where the code showed something better than this plan, the text was changed. **Evidence.** All figures come from a prototype with exactly the score below, the 74 dishes of [WP-3](WP-3.md), and invented prices, offers, shops, stock and people. Keeping times are estimates, not WP2's final values. WP4's real portions were not connected. Unless stated otherwise the week starts on the day after shopping, and `freezerGrams` is 1,000.

## 1. What is minimised

`score = food cost + spoilWeight × food at home that will spoil + preferences`, in cents. Lowest score wins. Screens show the money parts, never the score.

| Part | Definition |
|---|---|
| Food at home | Costs **nothing** when used. This alone puts it before anything bought |
| Food cost | Till price of everything bought, minus the value of leftovers that keep, plus `later` food (section 2) at the usual price |
| Leftover that keeps | Opened rest with `keepsDays.opened` ≥ 10, or unopened packs with `closed` ≥ 10: still good three days into next week. Any other leftover has no value, also if it would keep in the freezer |
| Value of a leftover | Per gram the lower of 80% of the usual price and the cheapest price paid in this purchase. At most `cap` grams count: the smallest usual pack or 4 × the median recipe amount, whichever is larger |
| Usual price | Median over all shops of their cheapest non-offer price per gram. The same for every shop, so stock never favours one |
| Will spoil | At the usual price: food at home whose date passes unused this week, **and the rest of a home pack this week opens** if `opened` is under 10 days (200 g from a sealed 1 kg yoghurt leaves 800 g). Half if it can be frozen. `spoilWeight` is a setting, default 2 |
| Till total | Shown separately. Always `till = food cost − later food + value added to stock` |

**Hoarding does not pay.** A leftover is never worth more than was paid for it, and `cap` does not depend on the plan. In 58,000 random checks no cost was negative, and cost never fell when the need grew. This needs `closed ≥ opened`; the code uses the larger of the two.

**Rules, never broken**
- Everything `validateWeek` checks, `fitFor` for each eater, `timeLimits`, `keep`, no `retired` recipe unless kept.
- **Repetition** as at `Meal.without` in ARCHITECTURE, with WP4's constants: a dinner recipe has one batch a week; one person eats any other dish on at most 4 days. A person's `usual` dish is exempt, arrives in `keep`, costs no repeat penalty, and is never chosen elsewhere in the week, for anybody (WP-4). For such a dish, and for a kept one, `later` also holds food that does not keep; it is priced like other `later` food.
- **Freshness** as WP4 rules it; section 2 says what happens to food that does not keep.
- **`freezerGrams`** (section 2).
- Every ingredient is at home or sold in the chosen shop. An item in `notSold` rules out dishes that need it there.
- **Speciality items** (`stockUp`) count as available if they are at home or in `stockUpTrip`, the ids the household agrees to buy this time. Agreed ones cost nothing here, appear in `ShopOption.stockUp`, and never influence the choice of shop. A dish that needs any other missing one stays out, never silently: `blockedByStockUp` lists each item with the number of dishes that this one item would unlock, most first.

**Preferences, in cents.** Same dish = same `rootId ?? id`.

| Preference | Weight |
|---|---|
| Every further slot with a dish already in this week, all meals | +200 |
| Dish in `recentRecipes` | +200 |
| Rating (`planningScores`, −1 to 1) | −50 × score, the limit in WP-13 |
| Third and further batch with the same main ingredient (the item with most protein) | +150 each |
| Fifth and further dinner of one cuisine | +50 each |
| Raw garnish to be bought on the day (section 2) | +50 each: 0.3 a week, instead of 1.2 without this |

Cooking time is only a rule, through `timeLimits`. All constants, also the default of `priceMargin` (0.15), are exported from `src/optimiser/limits.ts`.

| Weight tried | Result |
|---|---|
| Repeat 0 / 100 / **200** / 300 | Food cost per week €43.30 / 45.40 / **48.80** / 49.70. One breakfast on 4 or more days: 40 / 28 / **10** / 2 of 60 person-weeks |
| Recent 0 / 100 / **200** / 300 | Till per week €51.90 / 51.80 / **52.00** / 53.40. Different main dishes in 10 weeks: 14 / 18 / **21** / 22 |
| `spoilWeight` 0 / 1 / **2** / 4 | Home food spoiled €170 / 135 / **112** / 94. Till per week €52.00 / 52.60 / **52.00** / 54.10 |

First row 30 weeks; the others 6 households over 10 weeks. Valuing leftovers at 50% or 100% moved the till by at most €2.40 a week.

## 2. Prices, packs, freezer
- `collectQuotes` asks WP8's price book for every ingredient, shop and **the real shopping day** (`tripDay`, already moved off holidays). It always answers for an ingredient with a pack; a missing quote is a `badInput` warning, never a free item: that shop counts as not selling it. An offer quote not valid on that day is dropped with the same warning.
- No second trip is planned for an offer that starts later. `reprice` prices a finished week for another day, for a moved shopping day or "Thursday would be €4 cheaper".
- Card and app offers are already filtered by `quotes(..., cards)`. **Multi-buy:** only in whole sets of `packCount`. **Loose goods** are priced by the gram; on the list, rounded up to whole pieces if `gramsPerPiece` is set.
- **Opened packs.** A pack that is not loose ends at first use + `opened`. Milk for the first and the last day of the week needs two packs, not one. Only items that are not frozen follow this.
- **Pack choice:** all combinations of at most two different quotes that last through the week's uses; lowest food cost, then lowest till, then fewest packs. Packs are opened largest first; if that fails, smallest first. In 3,941 random cases this was dearer than the exact best in 39 (1%), never too cheap.
- For each ingredient and shop, cost over grams is one table of straight segments, built once per shop. If all uses fall within `opened` days, the table is exact. Only otherwise are the packs played through day by day, about once per evaluation. One evaluation costs about twice as much as without the opened-pack rule.

**Food that would not keep until its cooking day,** counted from `tripDay`. The first matching line applies:

| Case | Treatment | Price |
|---|---|---|
| For dinner on the next regular shopping day, the last day of the week | `later`: bought on that trip, no freezer space | Usual price per gram |
| Has `keepsDays.frozen` and is not `raw` | Frozen on shopping day, if it fits | As bought |
| `raw` and `plate` | `later`: bought on the last open day before its use | Usual price per gram, +50 cents |
| Anything else | The dish is not possible on that day | |

What an earlier plan left for this trip arrives in `carried`. It is bought in every shop compared, on top of the week's own food. What the plans in `open` leave for it (`takenOverGrams`) is known already and counted once.

**Freezer.** Three things add up to at most `freezerGrams` a week, **each counted with WP4's `freezerSpace`** (bread and herbs × 3, frozen vegetables and berries × 1.5): whole packs bought from the `frozen` aisle, fresh food frozen for a later day (bought or from home), and frozen portions. Food already in the freezer does not count. A week over the limit counts like a broken rule in the search, and is refused in the exact check. Combinations of frozen goods above the limit are removed before the search, so a cheap large pack or multi-buy that does not fit is no saving. A 750 g bag of frozen vegetables takes 1,125 and never fits into 1,000; a 450 g bag does.

| `freezerGrams` | 0 | 500 | **1,000** | 3,000 |
|---|---|---|---|---|
| **Cost per week against 1,000** | **€1.25 ± 0.40 dearer** | €0.80 ± 0.30 dearer | – | no difference (€0.10 ± 0.30) |
| The same when a holiday moves shopping one day earlier | €1.25 ± 0.40 dearer | €0.40 ± 0.40 dearer | – | no difference (€0.20 ± 0.30) |

40 weeks each, and a valid week was always found. Cost is food cost plus home food spoiled; ± is one standard error. **A small freezer costs next to nothing, a full one about €1.25 a week.** Of the 1,000 about 540 is used, for 360 g of food. The week start makes the difference: without a freezer 54, 44, 36, 30, 25, 14 and 54 dinners are possible from the first to the last day; with 1,000 never fewer than 50. These weeks had hardly any excluded foods. With allergies or many avoided foods the pool is smaller; WP-4's table shows how often a week is then found.

## 3. Food at home
- `allocate` decides which item serves which meal. The search uses the same order: earliest date first, only while still good on the cooking day, sealed home packs ending at first use + `opened`.
- **Rough amounts** (`plenty`, `some`) count with WP11's cautious grams, `low` with nothing. Every rough item the week relies on is listed in `toCheck`. If something is short but a rough lot is at home, the line gets `confirm: true` ("check at home first").
- **Nothing to buy** is a normal result with its own search: dishes limited to those stock can cover, each missing ingredient counted like a broken rule. If a meal has no such dish, this step ends. It starts from one more `buildWeek` that may only choose dishes for which there is food at home. Tests ask for 80% of the hidden weeks.
- **Every trip must earn its way.** If a week without shopping exists, a shop is recommended only if its score is lower by `thresholdCents`. `trip` is `no`, `ifConfirmed` (only `confirm` lines) or `yes`. Scores are compared, so a dull week at home can lose to a more varied one from the shop; it stays in `ranked`.

## 4. Shops
| Offer data for `tripDay` | Treatment |
|---|---|
| `complete` | Ranked |
| `partial` | Ranked with the offers known, always marked. Missing offers can only make it cheaper, so a win is safe; if it loses, it is listed in `couldBeCheaper` |
| `unchecked` or no row | Not searched, not ranked, only named in `unchecked` |

With `useUsualPrices`, offers are ignored for all shops, and the result says `basis: 'usual'`. More than 5 shops is `badInput`. A shop goes to `noWeek` only if no starting week can be bought there (section 5, step 8), and only if the search was finished. After the emergency brake the shops without a week are in `notSearched` instead: nothing can be said of them.

**Price error.** Two things can be wrong. First, single estimates: between two options, `error = priceMargin × √(Σ d²)`. `d` is the difference in estimated cents for one ingredient in one shop, summed over all of them. These are treated as independent; an estimate both options share cancels out. Offers with an assumed end date count as estimates. **How old a known price may be** is the price book's rule (WP-8), not a second one here: 42 days for fruit and vegetables, 90 for meat, fish and dairy, 180 for the rest; older ones come as estimates. In half a year an ordinary price moves by a few percent, far less than `priceMargin`.

Second, **all guesses of a shop at once,** as it may simply be a dear one. `guessedLead` asks: would the lead remain if the guessed prices were what the other shop asks on an ordinary day? What would be lost rests on guesses. This also covers a small pack that nobody has seen there. Example: A is known and dear, C known and cheap, B has no known price, so its estimates lie in the middle. B looks cheaper than A, only by guessing; without this rule it won over A in the first invented week tried.

**Which shop.** Shops are ranked by score. One is **surely dearer** than another if its score is higher by more than `guessedLead + error`; an unknown shop looks average, so a small lead over a known one means nothing. "Cheaper" also counts if the other shop has the lower score and surely the lower food cost. **The rule, in this order:**
1. A shop that is surely dearer than any other is out. Nothing below may bring it back.
2. Of the rest, nobody can say which one is cheapest. `usualChain` wins if it is among them, also if more of its prices are estimated: else the one chain that publishes its prices would win every tie for ever.
3. Without a usual shop among them: those whose prices are known about as well as the best known one's (an estimated share of the till at most 10 percentage points larger) come into question, and of these the lowest score wins.
4. No shop wins because its prices are missing. **The line for rule 2:** while at most half of its till is estimated (`MOST_GUESSED`), the usual shop has the benefit of every doubt. Beyond that it loses to a shop with a **real lead**, one of more than `own + 2 × error`. `own` is what of the lead rests on guesses of the leading shop itself. So guesses of the usual shop that are dearer than what the other shop asks excuse no more than the error once again.

Why there: the guesses of a shop without published prices often are a little too dear, as it is estimated with a larger pack or a dearer kind. Without rule 4 they excuse any lead, and a really cheap shop never wins. If they excused nothing, the usual shop would lose to a lead that nobody has seen. In both cases offers elsewhere that are worth more than the error beat the usual shop: the lead at equal prices is then larger than the error.

Measured in 600 invented weeks with three shops, each taken once as the usual one (`small`). In 110 cases one cheap and one dear shop published their prices and most of the usual one's were guesses. Without rule 4 it beat the lowest score 46 times and truly cost €2.65 a week more; with the line 12 times and €0.84. In all 1,130 cases in which another shop had the lowest score it won 218 times and truly cost €1.27 more, which is the price of rule 2.

So the recommended shop is never surely dearer than any other. A shop that does not win turns two others round in two cases only: it would itself win over the one that won before, or it is surely cheaper than a better known one that kept the new winner out. "Than any other" matters: compared with the lowest only, an unknown shop let the dearer of two known ones win.

`choice` says what decided: `price` (the lowest score), `betterKnown` (than the shop with the lowest score) or `usual`.

**What is said of each other shop:** `others` has one statement for every other shop in `ranked`, in the same order, made with the doubts of `explainShop`: `doubt = guessedLead + error`. It is about the money for food, not the score, and holds also if the prices are wrong by all of that. `foodCents` is the food cost there less that in the recommended shop.

| `kind` | True if | May be said |
|---|---|---|
| `dearer` | `foodCents` is at least 100 and more than the doubt | "food about €6 more" |
| `cheaper` | the same the other way round; the shop was chosen for food about to spoil, or for the dishes | "food about €2 less" |
| `same` | both are at most 300 cents apart, doubt included | "about the same" |
| `unsure` | none of these, or no price of either is known | "cannot be said". After the brake (`finished: false`) everything but `cheaper` is `unsure`, as that shop was perhaps searched less: then do not name guessed prices as the reason |

`nearlySame` speaks of `runnerUp` only: its statement is `same`, and the recommended shop is not surely better in the score either. `choice` alone never means "about the same": only the statement of that shop says so. A shop in `couldBeCheaper` keeps its statement, which then counts the known offers only.

**Measured** in 1,274 invented comparisons of three shops, from all prices known to none (`medium`): the recommended shop was never surely dearer than another, no pair that holds the four rules below was missed, and every statement fitted `explainShop`. At the true prices the recommended shop cost €0.36 a week more than the really best one in the mean, €10 at worst; with the better known shop before the usual one it was €0.38. `dearer` was said 1,758 times, and food there was truly over €3 cheaper 7 times; `same` 180 times, and truly over €3 apart 22 times.

**Second shop.** Each ingredient is bought in one of the two. A pair is returned only if all of this holds:
1. Both shops and the best single shop are `complete`; otherwise the saving could be an illusion.
2. The best single shop was searched again starting from the pair's dishes, so the saving is not search luck.
3. **Expected** food cost and score are lower by at least `thresholdCents` (`Settings.secondShopCents`, default 800).
4. The pair still saves money if the estimates are wrong: `saving − guessedLead − error > 0`. `errorCents` is the sum of both. Without offers (`useUsualPrices`) there is no pair, as no shop is `complete`.

**Two shops are never worse than one.** The best week of every shop is also simply bought in each two shops. Of all good weeks in two shops, the one with the lowest score that holds all four rules is returned, not the lowest score alone: that one may save too little on food. It misses no more calories than the week in one shop.

**In 160 weeks a threshold of 500 cents gave 19 pairs:** all really saved money, 15 really at least €5, on average €6.00. **At 800 cents there was none;** the largest expected saving was €7.06. (Four shops, median till €59, 40% to 100% of prices known.) Asking that the threshold survives when every estimate is wrong in the bad direction would keep 12 of the 19. Rule 4 removed none of these pairs; it guards against thin data and small thresholds.

## 5. Search
**Unit of change: a slot,** one dish over given days with explicit batches. A week has 17 to 20.

| Slot | Meals | Batches |
|---|---|---|
| Main | A dinner and the later meals its leftovers serve | One; the dish needs enough `leftovers.days` |
| Lunch | One lunch that is not a leftover | One |
| Breakfast, snack | Days 1–2, 3–4, 5–6 and 7 of the week | One for both days if `leftovers.days` ≥ 1, otherwise **one per day** |

Both people share a slot and its batches if at least 4 dishes suit both; otherwise each has their own.

**From `buildWeek` to slots.** Only the pattern is taken: cooking days, which batch serves which meal, who eats, kcal per meal. The dishes are chosen anew. Meals in `keep` are a fixed load and count for all limits; if one day of a pair is kept, eaten out, skipped or already past (start in the middle of a week), the slot covers the other day.

**Fast amounts.** For recipe `r`, a person's part of the scale is `kcal of the meal ÷ kcal of r at scale 1`, without the `plate` items they avoid. Each guest serving adds half a scale. A `plate` item is bought only for those who eat it. Protein uses 97% of the minimum. The exact check may make one meal larger and another smaller, so a day's calories count as a range, from the smallest to the largest portions, and only a target outside costs something. In the exact check a day beside a meal out, or its week, may miss the target with a mere warning if the dishes cannot be made larger or smaller. Such a miss costs there what it costs in the search, so another dish is taken if it comes closer. A broken rule costs 2,100 cents plus an amount that grows with the miss, so the search can pass through but does not stay there.

**Method: repeated local search.**
1. Start: fill the slots one by one with the dish that adds least, fewest options first.
2. Improve: take out one slot, put in the best dish for it, until a full round changes nothing. Then let two dishes change places if that is cheaper, and start the round again. Without this last part weeks stayed from which no single dish could be exchanged, because both dishes may be there only once.
3. Shake: replace 2 to 4 random slots by random dishes, improve again. Keep the result if it is at most `random × 60` cents worse; otherwise go back. Remember the 60 best different weeks.

| Method, same number of evaluations | Free slots of 60 small cases, 5,000: mean gap | 30 full weeks, 120,000: mean / worst gap |
|---|---|---|
| **Repeated local search** | **0.0%** | **1.3% / 4.2%** |
| Take out 2–3, refill | 0.5% | 1.6% / 4.8% |
| Many starts, one swap | 0.1% | 2.9% / 7.4% |
| Many starts, two swaps | 1.3% | 2.8% / 7.2% |
| Simulated annealing | 0.4% | 2.4% / 7.2% |

Small cases have 5 free slots, every combination tried (350,000 in the median, up to a million). The gap is measured on the cost of the free slots only; full weeks are compared with the best of two runs of 1,000,000. Refinements that looked better on 24 weeks were no better on new ones, so none of those is used. The table is from the prototype, before dishes could change places. As built, 30 full weeks with 120,000 evaluations are 0.9% dearer on average than with 1,000,000; one is 8.2% dearer, the others at most 3.4%.

**Fixed work.** Work is counted in evaluations and solves, never in seconds, so the same input and seed give the same week on both phones.

| Tier | Evaluations | Gap over all shops, 20 weeks: mean / worst | Other shop than the long search | Laptop: median / worst |
|---|---|---|---|---|
| `large` | 890,000 | 0.6% / 5.2% | 2, at most 45 cents dearer | 1.1 / 1.5 s |
| **`medium`** | 420,000 | 1.8% / 6.3% | 2, at most 45 cents dearer | 0.5 / 0.7 s |
| `small` | 211,000 | 2.2% / 7.7% | 2, at most 11 cents dearer | 0.3 / 0.4 s |

**Choosing the tier.** `limits.ts` holds one tier for everyone, `medium` until measured. In build step 4 the slower of the two phones runs 20 weeks per tier; the largest tier whose worst run stays under 4.5 s is entered. It is never chosen at run time. If even `small` fails, stop and report it instead of loosening the limit.

**The clock is an emergency brake only.** `worker.ts` looks at it between steps and between seeds. After 10 seconds it skips the remaining steps and returns the best checked week with `finished: false` and no pair. Only such a result may differ between phones, and it is marked.

**Order of work** (`medium`)
1. **Patterns:** `buildWeek` with up to 8 seeds and `prefer`; WP4's rule for callers applies: stop at the first `proven: true`, and after two failures without a plan. When re-planning, `current` is one more pattern, with its dishes as a start; so is the week made for the food at home.
2. Price tables, once per shop.
3. Without shopping (40,000).
4. Every shop: each pattern (3,000), then the best one again (10,000).
5. The best shop's week is tried in every other shop, and after the exact check the best real week again. The two leading shops continue (100,000 each). The others are searched less, so their cost can be a few percent too high.
6. All pairs from the best single week (3,000 each), the best pair in depth (40,000), then rule 2 of section 4 (10,000). After the exact check of the single shops, their best weeks are tried in every pair.
7. **Exact check** with WP4 for the week without shopping, the two leading shops and the pair: solve the first 20 remembered weeks, exchange single dishes (up to 5 others per slot) as long as that helps, then the other 40; at most 40 solves each. Pairs of dishes that change places (the 10 best) are tried as well. **A dish to blame:** the quick amounts can be a few grams off, and then every one of their best weeks fails for the same dish. After three refusals for a dish on its day, and no good week with it, the search looks for weeks without it (10,000 each, at most three times a shop). 80 solves make a week 0.2% cheaper on average and take a fifth more time, so it stays at 40. For weeks without errors only: choose packs, put them into the stock on the day of the trip, ask `decide` of WP4 again, and buy what is missing now, until nothing changes. In the end one place looks at **every** use of the week: it is served, it may wait for `later` (section 2), it is on the list for speciality items, or the week has a problem that names the food. This matters because what is bought takes room in the freezer, and then food from home may not last until its day. `validateWeek` sees every week before it is taken. For the other shops, the first remembered week that passes, at most 10 solves each. Solved weeks are reused between shops.
8. **Fallback.** If nothing passes, take the valid starting week from step 1, priced in this shop with the same checks, then the next pattern's. Only if none can be bought there does the shop go to `noWeek`, with the problems of the closest one; after the brake to `notSearched`.

With portions shifted at random by up to 5%, the fast winner broke a rule in 2 of 30 weeks, at 10% in 5 of 30; some remembered week always passed. The result was then 1.5% (worst 6.7%) and 2.6% (worst 7.7%) behind a long search on the shifted portions, after 120 to 130 solves.

**How close it comes, as built,** with real portions, one shop and ten kinds of households. Missed calories count:

| Compared with | Cases | Dearer, mean / median / worst |
|---|---|---|
| Every dish in three open places, all else kept | 34 | 29 are the cheapest, 4 are more than 1% dearer / 0 / 10.5% |
| A search 20 times as long, 30 patterns, and every single other dish | 95 | 2.0% / 1.5% / 12.3% |
| The best of 20 settings | 243 | 0.9% / 0.1% / 10.3% |

So the week is good, not proven to be the cheapest. In 39 of the 95 weeks one other dish would still be cheaper, by 0.8% in the median and 4.3% at most; to find it takes some 700 solves instead of 40. The worst small case needs cooking days that `buildWeek` did not offer. With six patterns instead of eight the mean of the last row was 1.4%. Before weeks were looked for without a refused dish (step 7), its worst week was 45% dearer: all 40 solves went to weeks with the same mince, for which the freezer had no room.

**Time, as built.** `medium` on the test computer, 40 invented weeks each: three shops 1.4 s in the median, 1.9 s at worst; five shops 1.7 s and 2.4 s. **The worst five-shop week took 5.7 s:** 46 mixed households, with a full kitchen, guests or meals out, on a busy computer, 2.0 s in the median, one in ten over 3.4 s. About 0.2 s of it are the reasons per meal. **Not measured on a phone:** one that is five times slower needs more than 5 seconds, and its worst weeks reach the brake, which comes after 10.

**What it saves,** in the same 80 weeks, at the invented true prices: food costs €4.00 (three shops) and €4.70 (five) a week less than the best week of the usual shop, and €5.20 and €5.60 less than the mean of the other shops. In single weeks it was up to €1.90 dearer, as preferences and food at home count too, and guesses can be wrong. The week of the really best shop was missed by €0.23 (three shops) and €0.82 (five, of which one 10% known) in the mean. A second shop was worth it in 3 of 80 weeks.

**Time, as planned.** To the search add at most 0.35 s for price tables, 0.05 s (worst 0.55 s) for `buildWeek` and about 0.3 s for the exact check by WP4's figures. The laptop did other work meanwhile. For a phone 5 times slower that makes about 6 s with `medium` and 5 s with `small`, so the 5-second goal is at risk. **Not measured on a phone.** If it fails, build tables only for foods in the remaining dishes and solve fewer weeks before touching the tiers.

## 6. Re-planning and explanations
- Everything in `keep` stays. If this makes a week impossible, `problems` names the kept meals; none is dropped silently.
- **After shopping,** what was bought is stock and costs nothing, so it is used first. `tripDay` is the next open day, or `null` for "use what is there"; freshness counts from it, also for a start in the middle of a week. Meals cooked before `tripDay` must be covered by stock. `stock` is already free of other open plans.
- **Reasons per meal:** which stock it uses up (from `allocate.uses`), which offers it uses and what each saves against that shop's shelf price (`known` or `estimate`, else the offer's `usualCents`, which also covers all `packCount` packs), and `why`. `why` is found by testing: take away the use-by weight, then the offer, then the stock; the first one without which another dish would win is the reason. Tested with the quick amounts: planning again without the named thing gave another dish in 22 of 24 cases.
- **Why this shop:** `explainShop(input, option, other)`, pure, about 5 ms on the test machine. It splits the lead into food, spoiling and taste, and says how much rests on guesses (`guessedCents`), the error of single estimates, whether the lead is more than both (`isSure`), the estimated share of the till, the foods without a known price there, and what the other option buys that this shop does not sell.

## 7. Files and interfaces
In `src/optimiser`: `limits.ts`, `quotes.ts` (`collectQuotes`), `packs.ts` (`coverWithQuotes`, tables, freezer use), `world.ts` (what all weeks of a comparison share), `food-cost.ts` (quick cost of a food), `model.ts` (slots, fast amounts, score), `search.ts`, `price.ts` (real prices of a real week), `exact.ts` (portions and rules), `shops.ts` (order of work), `choice.ts` (ties, pairs), `explain.ts`, `reprice.ts`, `in-order.ts` (so that the order of rows does not matter), `index.ts` (`optimise`), `worker.ts`, `client.ts`. The types below live in `src/domain/types.ts` (WP1). No new dependency.

```ts
interface OptimiseInput extends WeekInput { tripDay: DateStr | null; current?: WeekPlan;
  chains: string[]; onlyChain?: string; usualChain: string | null; useUsualPrices?: boolean;
  stockUpTrip?: Id[]; carried?: Need[];           // speciality items agreed for this time; `later` food of the plan before
  quotes: PriceQuote[]; offers: Offer[]; coverage: OfferCoverage[]; notSold: { chain: string; ingredientId: Id }[];
  thresholdCents: number; priceMargin: number; spoilWeight: number }
interface PlannedLine { id: Id; ingredientId: Id; chain: string; packs: { grams: number; count: number }[];
  quote: PriceQuote;                              // the one with most cents; `buys` has all
  buys: { quote: PriceQuote; times: number }[]; neededGrams: number; cents: number; estimatedCents: number; confirm: boolean }
interface MealReason { batchId: Id; why: 'kept' | 'useBy' | 'offer' | 'stock' | 'price';
  usesUp: { stockId: Id; ingredientId: Id; grams: number; useBy: DateStr | null; rough: boolean }[];
  offers: { offerId: Id; ingredientId: Id; savingCents: number | null; estimated: boolean }[] }
interface ShopOption { chains: string[];          // [] = nothing to buy
  plan: WeekPlan; lines: PlannedLine[]; foodCostCents: number; tillCents: number; estimatedCents: number;
  spoilingCents: number; scoreCents: number; freezerUsed: number;      // sum of `freezerSpace`
  later: Need[]; laterCents: number; stockUp: Need[]; coverage: 'complete' | 'partial' | null;
  meals: MealReason[]; unusedStock: { stockId: Id; grams: number; useBy: DateStr; cents: number }[]; toCheck: Id[] }
interface OptimiseResult { best: ShopOption | null; runnerUp: ShopOption | null; ranked: ShopOption[];
  others: { chain: string; kind: 'dearer' | 'cheaper' | 'same' | 'unsure'; foodCents: number }[];   // `ShopComparison`, section 4
  choice: 'price' | 'betterKnown' | 'usual'; nearlySame: boolean;
  pair: { option: ShopOption; savingCents: number; errorCents: number } | null;
  trip: 'no' | 'ifConfirmed' | 'yes'; basis: 'offers' | 'usual'; finished: boolean;
  unchecked: string[]; couldBeCheaper: string[]; noWeek: { chain: string; problems: Problem[] }[];
  notSearched: string[];                          // after the brake: no week found there yet
  blockedByStockUp: { ingredientId: Id; recipes: number }[]; problems: Problem[] }

collectQuotes(book, ingredientIds, chains, tripDay, cards): PriceQuote[];
coverWithQuotes(quotes: PriceQuote[], grams: number, opts?: { ingredient: Ingredient; usualCentsPerGram: number;
  uses: { date: DateStr; grams: number }[]; freezerLeft?: number }):
  { buys: { quote: PriceQuote; times: number }[]; packs: { grams: number; count: number }[];
    cents: number; estimatedCents: number; surplusGrams: number } | null;      // null: no quote, or nothing fits the freezer
reprice(option, input, quotes): ShopOption;    // same week, other prices; throws if it cannot be bought there that day
explainShop(input, option, other): ShopReasons;                   // `ShopReasons` stands in explain.ts
startOptimise(input, onProgress?): { result: Promise<OptimiseResult>; cancel(): void };      // client.ts, used by screens
```

- `coverWithQuotes(quotes, grams)` takes the quotes of one ingredient in one shop and returns the lowest till price, then fewest packs. With `opts` it follows section 2: dated uses, value of leftovers, freezer limit. `cents` is always the till price; `times` counts whole sets.
- `best` is the shop chosen in section 4, `ranked` is sorted by score, `runnerUp` is the lowest score besides `best`. `spoilingCents` is home food only; bought food that spoils is already in the food cost.
- `onProgress` gets the part that is done, from 0 to 1.
- `onlyChain` searches one shop: no runner-up, no pair. If every shop is unchecked, `best` is `null` unless no trip is needed.
- **Cancel** ends the worker with `terminate()` and rejects with `AbortError`; the next run starts a new worker. Tried in Firefox: an `AbortSignal` cannot be sent to a worker (`DataCloneError`), a message is not read while the worker calculates, but progress messages arrive and `terminate()` works at once. The `signal` of `optimise` therefore only serves callers in the same thread.

## 8. Build steps
1. `limits`, invented data generator, `packs`. Needs WP1 only.
2. In parallel: (a) `model` and `search`; (b) `quotes`, `reprice`; (c) `worker`, `client` with a slow fake. An invented price list stands in for WP8, a simple linear portion function for WP4.
3. `shops`, then the exact check with the real `createPortioner`, `allocate` and `validateWeek`. Needs WP4.
4. `explain`. Then WP3's recipes with WP2's real keeping times and the price book (WP8). Repeat the tables of sections 1 and 2 with everyone's excluded foods, measure on both phones, set the tier.

## 9. Tests
Seeds used for tuning are listed in the test folder; tests use others. Long runs are small on each push and complete on `main`.

| Done when | Test |
|---|---|
| Within 2% of the exact best on small cases | 200 weeks with all but 5 slots fixed, up to 16 dishes each, every combination tried; budget fixed at 30,000 evaluations. The gap is taken **on the free slots' cost alone** (whole week minus fixed part), cases under €2 left out. Limit 2% for each. In scratch: exact in 145 of 145; worst 1.9% at 15,000. Without the shake 18 of 55 cases are over 2%, so a broken search fails |
| Full weeks | 16 weeks, one shop, 120,000 evaluations against 1,000,000: mean gap at most 2%, none over 9%. No week is left in which another dish, or two that change places, cost less by the quick amounts |
| Fast score agrees with WP4 | 100 returned weeks: fast and exact food cost differ by at most 5% in the median. If not, fix the fast amounts first |
| Missing data never ranked as complete | Same week with a shop as complete, partial, unchecked and without a row: the last two never appear in `ranked`, `best`, `runnerUp` or `pair`, even as the cheapest; partial is always marked and never part of a pair |
| Under 5 seconds on a phone | CI: evaluations and solves stay within the tier. By hand, on both phones: 5 shops, 20 weeks, worst under 5 s and **`finished: true` in all 20**. Both phones return the same weeks |
| Emergency stop | A clock moved forward between any two steps gives `finished: false`, no pair and a week that passes `validateWeek`; a shop without a week is in `notSearched`, never in `noWeek`. The worker itself runs with a clock that the test turns: 10 seconds are not late, a millisecond more is |
| What is said of a shop | 120 comparisons: each statement is true by `explainShop` in both directions, and the recommended shop is never surely the worse one |
| No pair is missed | 30 weeks with two to four shops: if the best week of a shop, bought in two, holds the rules, there is a pair, and it is not dearer |
| No second shop below the threshold | 300 random inputs: `pair` implies the four rules. Boundary cases at 799 and 800 cents; a saving of 800 with an error of 801 gives no pair; a larger margin only ever removes pairs |
| Choice of shop | Unknown shop 1 cent cheaper: the known one wins with `betterKnown`. Of shops that nobody can tell apart `usualChain` wins, also with more estimates, up to the line in section 4, which is tested cent by cent. A lead larger than the error: `price`. 20,000 random sets of up to five options keep the four rules and the sentence on one more shop |
| The usual shop | 25 weeks in which only the other shop publishes its prices: the usual one wins some, loses each time the lead is over twice the error, and loses nearly always if the offers are only at the other one |
| Fallback | A stub solver refuses every remembered week: the starting week comes back, priced, and the shop is not in `noWeek`. With one of its foods in `notSold` the next pattern is used |
| Repetition | A breakfast with `leftovers.days` 0 on two days has two batches; never a fifth day for one person; two versions of an own recipe count as one dish |
| Freezer | At 0, 1,000 and 3,000 no returned week exceeds the limit, recounted with `freezerSpace` from `lines` and `uses`. 340 g of bread to freeze does not fit into 1,000, 330 g does. A half-price 750 g bag of frozen spinach is not bought at 1,000 and may be at 3,000 |
| Food for later | Mince for dinner on the next shopping day is in `later`, not in `lines`, at 0 and at 1,000; one day earlier it is frozen or the dish is not planned. A raw garnish past its date is in `later` and never makes a week invalid. `carried` food is bought in every shop compared |
| Speciality items | Without saffron no dish needs it and `blockedByStockUp` gives the exact number of dishes it alone unlocks; with its id in `stockUpTrip` they are possible and a dish that also lacks another item is not. Shop order and `foodCostCents` of unchanged weeks stay the same |
| The basket lasts | In ten kinds of households, half of them with much at home and a small freezer: buy exactly `lines`, freeze as marked, cook day by day with `stockAfterCooking`: `allocate` never reports a need, every dish gets all it takes, and `later` only holds what may wait. Last long run: 10,400 good weeks without a fault. Milk on the first and last day gives two packs |
| Home food first | A hidden week without shopping gives `trip: 'no'`; removing one needed item gives a list. An item near its date pulls in a dish at weight 2, not at 0, and never when that breaks a rule. A large sealed pack opened for a spoonful raises `spoilingCents` |
| Rough is not exact | `low` never covers a need; relying on a rough item fills `toCheck`; a shortage with a rough lot gives `ifConfirmed`, never `no` |

**Also:** every returned plan passes `validateWeek`; same input and seed, same output; inputs unchanged; kept meals unchanged; order of shops, recipes, quotes and a week's meals does not matter; ratings never make an invalid week; offers one day before and after their dates do not count; a card offer needs the card; an item not sold anywhere never appears; the quick score after 1,000 random swaps equals a fresh calculation; the table shortcut equals playing the packs through; `till = food cost − later food + stock value`.

## 10. Risks and known limits
- Prices, offers and keeping times are invented. Real ones change every euro figure here, less so the order of the methods.
- The cooking pattern comes from `buildWeek` and is chosen among eight, never changed during the search.
- Estimates are treated as independent. A shop that is dearer throughout breaks this until some of its receipts are known. In the shop trial its price level was wrong as a whole, and the rule still helped.
- A week near `freezerGrams` depends on real freezing; WP11's "Put away" shows what to freeze. The factors of `freezerSpace` are WP4's estimates. Next week's offers are unknown, hence the usual price for `later` food.
- Not modelled in the prototype: freezing food that was already at home, and frozen portions. Offers on stock-up items are ignored. Purchase limits per customer are unknown.

## 11. Contract change requests
**As built:** `atLeast` and `meatDinners` (below) are not in the code yet, as WP4 does not know them.

**Lactose-free versions:** dishes are priced after `deriveSwaps`: [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** `atLeast` and `meatDinners` as rules, step A4; without the first the search buries a meat offer. With `potStep` 2 the fast amounts use the calories of scale 2 divided by two, and buy for scale 2 or 4: [cook-around.md](cook-around.md).

1. **WP10:** fill `carried` with the `later` needs of the running plan that fall on this trip, so both the comparison and the list contain them. Show `later` food in the result as "buy on the next trip" or "buy on the day".
2. **WP4:** food for dinner on the next regular shopping day that would not keep goes into `later`, not into the freezer. The figures above assume this order.

## 12. Questions for the owner
Decided by the owner on 2026-12-30: all three as proposed.

1. **Second shop from €8.** In 160 invented weeks a pair appeared 19 times at €5, saving €6 on average, and never at €8. In practice €8 means one shop; adjustable in settings.
2. **Meaning of the threshold:** the *expected* saving reaches it, and the pair still saves something if estimates are wrong, as in PLAN.md section 4.
3. **Variety over price.** The repeat penalty of 200 costs about €3.40 a week more than 100, but the same breakfast on four days becomes rare. Default 200.
