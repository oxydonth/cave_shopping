<!-- privacy: sample-data. All amounts here are invented or general limits. -->
# WP6: App screens
Goal: a full week can be planned, shopped and cooked on a small phone with one hand, with or without a connection, and an evening out takes at most two taps. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md), version 5. Stock belongs to [WP-11](WP-11.md), own recipes to WP12, ratings and progress to WP13, prices and offers to WP7 to WP10.

> **Persian is postponed** (owner, 2026-12-30). See the rule in [ARCHITECTURE.md](../ARCHITECTURE.md); it overrides what this plan says about Persian texts and readers.


## 1. Design decisions
| Decision | Reason |
|---|---|
| Screens see data only through one `AppPort` (section 5), with a fake version for tests | Screens can be built before WP4 and WP5; one place to connect them |
| Plan problems and shopping list are **derived again by the port** after every change of plan, stock, people or settings, own or remote | Otherwise two phones overwrite each other's list, or it goes stale |
| No component library. Native `<dialog>` for sheets, CSS Modules, `useSyncExternalStore` | Small download. Only new runtime packages: two self-hosted fonts |
| Bottom tabs from WP1's slots: **Week, List, Stock, More**; WP10 adds Offers. Settings, own recipes and progress are under More | Thumb reach; five tabs still give 64 px each at 320 px |
| One main button in a bar above the tabs; choices open as bottom sheets | Nothing essential at the top |
| No action exists only as a swipe, long press or drag | Fails one-handed, with wet hands and with screen readers |
| Undo instead of "Are you sure?". A question only before deleting all data or replacing a plan in use | Fewer taps, mistakes stay cheap |
| Eating out saves the best answer at once and offers "Change" | Asking first would cost a third tap |
| Planning runs in a Web Worker | The screen stays responsive, planning can be cancelled |

**Sizes.** Designed at 360 × 640, must work at 320 × 568 and at 200% text. Targets at least 48 × 48 px, 8 px apart; rows and main buttons 56 px. Safe area respected. The signed-in person comes first and larger.

## 2. Screens
### First start and settings
- **First start.** Sign in with name and password (accounts exist already; needs the home server, and the page says at once where it is not reached; small language switch; replies in section 4) → wait for the first full sync (after 10 seconds a sentence says that the server is slow and offers "Try again", which looks busy until that try has ended, at most 10 seconds; "No internet" only where the phone says so itself; it goes on by itself, at once when the connection returns) → people → "I am…" (`claimPerson`; a person already taken is refused) → **allergies and rules for both people** → foods → pots → shopping day and holiday region, on one page → freezer space → "What is at home?" → build the first week. Each step saves only the fields it changed.
- For each person either a rule or "None" must be tapped; until both are answered (`rulesAnswered`), Build is off and says why. Targets start empty and are required. Foods, pots and "What is at home?" can be skipped; the last opens WP11's first entry, which leads back here. The region is asked "so that shopping never falls on a holiday"; "none" is an answer. Freezer space is **None, Small, Normal** (`freezerGrams` 0, 1500, 3000), Small chosen beforehand.
- **Second phone.** Every step already answered is skipped, so usually only "I am…" is left. If nothing has arrived yet, the screen asks "Is another phone being set up? Wait until it says Synced."
- **Settings, per person:** name, target, protein minimum, meal shares, allergies and rules, foods, hidden dishes, usual breakfast, lunch and snack (dish and servings), language (`setLang` and profile), "Keep free for extras" (`bufferKcal`) with the amount planned meals will aim at. An unusually low target shows a calm notice.
- **Settings, household:** pots, shopping day, holiday region, freezer space, longest cooking time per weekday. Shops and cards: WP7's `SourceSettings`. Monthly budget: WP13.
- **Settings, data:** last sync, password, sign out, export of the household (no weight inside, cannot be loaded back in), "Delete all data", "About" with WP2's `attribution`; `SettingsSection` for other packages. The switch "Look up barcodes online" (`onlineLookup`, off by default) with its sentence is WP15's panel. A change that affects planning offers "Update this week?" and never changes dishes silently.
- **Deleting all data** asks for the own password. The dialog shows the text of WP-5, section 5, and last WP-16's "Deleted data in copies" (section 6).

### Week
- At the top of the page a switch **This week / Next week**; days run down the page, today opened first. A week starts on the day after the regular shopping weekday (`weekStartOf`). From two days before the next shopping day given by `shoppingDayFor`, a card offers "Plan next week" if there is no plan yet.
- **Rows.** One row per slot if both eat the same dish. If not, which is normal for breakfast, **one row per dish**, each with its person: "A Quark with berries 380", "B Bread and egg 310". A row shows dish, kcal per person from `mealNutrition`, and marks for leftovers, cooked, guests, "without …".
- Each day says "On target" or by how much it misses, per person, in words. The evening before, a line shows `prepAhead`.
- **Meal sheet** (tap a row): it is about that dish: Recipe, Swap, Guests, Eat out, Skip, Mark as cooked. In a slot with two dishes, Swap and Guests change only the one tapped.
- **Main button**, first match: no plan → "Build a week"; today is the shopping day and rows are open → "Go shopping"; today's uncooked dish with the longest `minutes.total` → "Cook …"; today has a portion of a cooked dish → "Show portions"; otherwise no button. Quick breakfasts are marked in their meal sheet.
- **Cooked dish:** its rows also show grams ("A 480 g"), today and on later days; tapping "Show portions" opens the saved plates.
- **"Yesterday as planned?"** A card at the top while past dishes are unmarked. **Yes** marks them all, breakfasts and snacks included, with their planned dates, and takes their food with one `cookUses(plan, batchIds, …)` (WP-11), in one undoable step; no rating is asked. After several days it says "Since Tuesday as planned?", still one tap. **Not quite** lists the dishes, all ticked; an unticked one turns its past meals into skipped ones, unless the other phone says it was cooked ("Pots marked as cooked"). Otherwise past days are locked. Dishes marked while cooking are not asked about again.
- **Starting in the middle of a week,** at first start or after a new shopping weekday: past days go into `keep` as skipped, without a question, and `shoppingDay` is the next open day, today included. If plans of two weeks overlap, the one with the higher `planInfo.chosenAt` wins from its first day, or from the day it was chosen if that is later: the snapshot leaves these days out of the older plan, so screens, list and stock never count them twice. Nothing is rewritten.

### Build, swap, guests
- **Build a week** is the one sheet for a new week: cooking days (3 to 7, default 5), who eats out when (**filled in from last week's meals out**), guests, dishes to keep, "Freezer is full" (stores `freezerWeek` with 0 g). Everything has a default, so one tap on Build is usually enough → preview → "Use this week". If `shoppingDayFor` moves the day it says why. "Another suggestion" uses the next seed. The old plan stays until "Use this week".
- **With prices.** Once WP10 has registered `setBuilder(fn)`, the same button hands the same `WeekInput` to WP10's comparison instead of `buildWeek`.
- **`weekInput.ts`** gathers everything for both ways: `keep` (past days, cooked batches, eaten-out and skipped meals, chosen dishes, and each person's `usual` dish on every day that is open: one batch a day, shared if both have the same, with fixed amount; a chosen dish, a meal out or guests on that day win), the whole `stock` with `open` and `today` (not `planningStock(…)`; WP4 subtracts the other weeks itself), `recentRecipes`, the week's freezer limit (`freezerWeek` if its `weekStart` is this plan's, else `freezerGrams`), and `ratings` from WP13's `planningScores`, `{}` until that exists.
- **No perfect week.** `buildWeek` always gives a usable closest week. The preview shows it with one sentence and a next step per `Problem` (section 4); "Use this week" stays possible.
- **Swap.** Up to eight dishes that `fitFor` accepts for everyone eating, with time, change to the day, "without …", and "all at home" or "2 missing" from `rankByStock`. For each candidate replace the recipe and call `solve` with `keep`; leave out new problems, retired dishes and those over the weekday's time limit; sort by missing ingredients (0, 1–2, more), then smallest change in portions, then id. Only one version of a dish is offered. All meals of the batch are named before the tap. "Show the other dishes" gives the reasons. Opened with a dish already chosen, it asks which meal to replace. Opened by WP11 for one person ("Only for me"), only that person's meal moves to a batch of its own; the other keeps their dish, recalculated. WP11's "Use it sooner" passes `until`: only meals up to that day are offered.
- **"Every day"** in the sheet of a breakfast, lunch or snack makes that dish the person's `usual`, with the portion shown, and warns if less than about 700 or more than about 2,400 kcal a day would remain for the other meals (WP-4); the week offers "Update this week?". Swap changes one day only, "Stop" ends it. If the dish no longer fits their food choices, settings and week say so, and it is planned no longer. Such rows are quiet: no rating, no "new dish" mark.
- **Guests.** Stepper with whole servings, stored with the tapped dish's `batchId`. If nobody of the household eats that dish any more, its guests are removed and the bar names them.

**Same dish** means the same `rootId ?? id`, in `swapCandidates`, `recentRecipes`, ratings, `prefer`, exclusions and the counts of the food selector.

### Recipe and cooking
- **One source for amounts: `itemsForBatch`**, for the recipe opened from a plan (`recipe/:id?batch=`), cooking steps, weighing, list and stock. Without a batch the recipe shows `batchItems` for 2 servings. Who goes without an item is said in its row ("not for A").
- **Cooking.** All steps on one page in large type, each with its amounts; scrolling is enough. Tapping a step marks it as done, kept on this phone per batch, also after a reload. The button at the bottom is "Weigh". If portions change while cooking: "Amounts changed", never a silent swap.
- **Screen stays on.** `useWakeLock` requests the lock on Start and again when the page becomes visible, and releases it on leaving. If refused: "Your phone may turn the screen off".
- **Weigh the pots.** One card per `group` (`main`, `rice`, `side`). The pot last used for this group is already chosen; another, or a new one with its weight, can be picked → type the reading → `plateGrams(reading − pot, shares)` once per group. Plates show sum and parts; guests, later days and the rest are listed. Display rounds to 5 g, stored values do not. A reading at or below the pot's weight blocks; a net weight under 30% or over 300% of the group's ingredients asks "Right pot?". One `CookLog` per group. A skipped group shows percentages.
- **On the plate.** `plate` items are never in a pot; `itemsForBatch` gives their grams per meal, "–, without" for whoever avoids them. The last cooking step repeats it.
- **Mark as cooked** closes the batch once, even from two phones, and takes the food from the lots `allocate` reserved (`cookUses`). A portion kept for later is stored with `portionNote` and its weight (WP-11).
- **Right after "Mark as cooked"**, from the meal sheet and from the cooking pages alike, the sheet or page stays open with `MealExtras`, where WP13 asks "How was it?": one tap, or none. For 3 days it also stands in the meal sheet, the only place after "Yesterday as planned?".

### List
Grouped by aisle in walking order. It holds the open rows of every plan that still has uncooked dishes: "Still missing this week" first, then "For the week from 3 January". A row shows the German name, packs and the need. The whole row ticks it, except a 48 px "⋯" button at its end and anything in `ListItemExtras`.
- **Two shops:** if the open rows hold two different `chain` values, each shop has its own headed section, aisles inside. Rows without a shop stand in the first.
- Checked rows stay in place, struck through. Remote ticks appear at once; other remote changes wait behind "2 changes · Show", so rows never move under the thumb.
- **"⋯" menu:** filled only by `ListItemMenu` entries: WP8's "Wrong product", WP10's "Sold out today" and "Never sold here". Without entries there is no "⋯". For an offer with unknown fat content the row carries WP-8's text "Offer does not state the fat. Take 3.5%".
- "+ Add" for free text; the row belongs to the first open plan, so it is part of that trip. Second segment "Stock-up" with "Add to this trip".
- **"Done shopping"** turns ticked rows into lots once (`boughtActions`), sets `finished: { trip, on }` and the shop, which removes them from the list, and opens `stock/put-away`. Unticked rows stay and are still needed.
  - A row without a shop gets the plan's first one, without that `usualChain`; if there is none either, one question: "Which shop?" among the `shops` that are on. While none is on, nothing is asked and `chain` stays `null`, counted as a shop of its own (request 2).
  - `trip` = 1 + the highest finished trip of this plan and chain. Ticked rows of two shops become one trip each, in one undoable step.

**`deriveList`**, a pure function, per plan, list and ingredient:
1. `need` = `allocate(plan, stock, …, { open })`.needs, so lots from finished trips are already subtracted. **Dinner on the next shopping day:** entries of `later` used on or after the next plan's `shoppingDay` count for the next plan instead; from that day on the older plan's remaining `needs` do too, so the need never moves back after a tick. Until there is a next plan, that dinner says "Buy the mince on Saturday's trip" and the list holds nothing. Where both plans still need food, both are calculated in **one** joint `allocate`, not added up: added up, 16 of 300 second weeks lacked something without a freezer, jointly none (WP-4). Tested with two overlapping plans.
2. `cart` = grams of ticked rows that are **not finished**, by `checkedPacks`, the packs shown when the row was ticked.
3. If `need − cart` is above 0, `toPacks` gives one unticked row; otherwise none. Shop and packs come from WP10's `setShopChoice` function; if it is missing or returns `null`, the usual packs and the shop of the earlier row. Manual rows are never touched.
4. The row's `part` is 1, or the first of 11, 21, 31 … whose row is neither ticked nor finished. For an item split between two shops the same holds for 2, 12, 22 …; the extra goes to the first shop.
5. Only rows that differ are written, through `tx.auto`, so they never beat a person's change; `remove` there means "dropped" and can be taken back (WP-5, section 4). It runs after every tick and untick too. Two phones with the same data write nothing.

Checked in scratch: in 5,000 random histories on two phones this rule never bought too little. Counting finished rows as cart failed in 2,274, using the current packs instead of `checkedPacks` in 710. Trip numbers, shops and `later` were not simulated.

### Eating out and skipping
| From | Tap 1 | Tap 2 |
|---|---|---|
| Any day | "Eat out" in the day header opens a grid: rows Evening (dinner), Whole day, Lunch, Breakfast, Snack; columns first person, second person, Both | One cell. Done |
| One dish | Its row opens the meal sheet | "Eat out" or "Skip" with the same three choices. Done |

A switch "Eat out / Skip" in the grid starts on Eat out. A cell that is already set opens that meal's sheet.

1. The second tap calls `eatOut(…)` and saves `options[0]` with the new list. Ticked rows count as bought: they are added to `ctx.stock` with `stockAfterShopping`, and `ctx.bought` is true as soon as one row is ticked or a trip is finished. Cooked batches are in `keep`; `ctx` also gets the whole stock, `open`, and what is left of the freezer limit (limit − WP11's `frozenThisWeek`), so `freeze` is offered only if it fits. Its `freeze` entries appear as "Freeze today" in the bar's sheet and in Stock.
2. The bar says what happened, one sentence per `move`: "Ghormeh Sabzi moves to Friday", "is frozen", "is dropped", "is cooked smaller"; for a cooked dish, "one portion is left over". It offers **Change** and **Undo**.
3. **Change** lists all options in the given order with their effect on list, leftovers and days that miss the target, and the estimate: Light, Normal, Large (75%, 100%, 140%) or a number. Normal is that person's usual amount for this meal: `(dailyKcal − bufferKcal) × slot share`. The new choice replaces the first in the same undo step.
4. Once the plan has changed in another way, the meal sheet offers only a new estimate and "Eat at home after all", which opens the swap sheet.
5. If no dish is left for a meal, it stays open (`missingMeal`): "Choose a dish or eat out". An option with problems is saved all the same, because the meal out is a fact; the day says by how much it misses.

### Undo
After each change a bar offers Undo for 8 seconds, longer while focused; ticking and unticking on the list show none, as a second tap takes it back. Undo goes through WP5's `undo`, stock steps through WP11's `undoWrites`; then the list is derived again and ticks made since then stay. If something was changed since, it says so and does nothing. `silent` writes have no bar and no undo.

## 3. Food selector
| | Allergies and rules | Foods |
|---|---|---|
| Data | `excludedLabels`, eight switches | `avoids`, per food or family |
| Effect | The whole dish is excluded, even if the item is only added on the plate | The dish stays if the food is only added on the plate; otherwise it is excluded |
| Text | "Removes whole dishes. This is no allergy guarantee: always check the pack." | "What you don't like." |

- **Alcohol.** Switching it on, at first start or later, shows: "Vinegar does not count as alcohol. Avoid it too?" with tick boxes, none ticked: vinegar itself, and "These contain vinegar": mustard, mayonnaise, gherkins, capers, red cabbage from a jar. "Avoid the ticked ones" stores them as normal food choices (`always`) for that person in the same undoable step; "No, keep them" is just as large. Ids and names come from WP2's `VINEGAR`.
- **Screen.** Search field and a switch between the two people at the bottom, starting with the signed-in person. Above, foods by aisle, closed at first, with "Chosen (5)" on top. Rows show both people's choices ("A not raw · B everything"); only the chosen person's can be changed.
- **Choosing.** A row opens a sheet: **Eat everything, Not raw, Not cooked, Never**. A tap saves and updates the live note. "Not raw" appears only if an active recipe, own ones included, uses the food `raw`; "Not cooked" only if one uses it otherwise. Items from WP12's `unconfirmed()` count as both. An existing choice always stays visible.
- **Families** come from WP2's `FAMILIES`, Persian labels from WP14. One entry that opens to its varieties; stored as `{ family }`, so later varieties are covered. Another choice for one variety replaces the family entry by single entries for the others, and says so. Entries add up: "not raw" for the family and "not cooked" for a variety mean never for that variety.
- **Search** uses `searchItems` with WP2's `aliases`, in every language. If all hits share one family, it comes first. Label words ("pork") also lead to "Allergies and rules".
- **Live note:** `fitFor` over all active recipes before and after the change: "7 dishes no longer fit, 4 are served without it for you." It warns, but never blocks, below WP3's pool limits: 18 dinners or 12 lunches that suit both, 4 breakfasts or 3 snacks for one person.
- **"Don't want this"** on an ingredient in a recipe opens the same sheet for the signed-in person, the matching choice on top, plus "Never plan this dish".
- **This week.** Afterwards one sheet lists the affected uncooked meals from today on:
  - served without it: "Update" lets `solve` fill `without`, everything else in `keep`;
  - no longer fits: "Friday dinner: Kotlet → Adas Polo", best swap worked out; **Swap** is one tap, for everyone eating that dish.
  - Cooked batches stay. If the sheet is closed, the meals keep a mark "does not fit A".

**People for planning.** The snapshot holds `people` as stored, and `planningPeople`, calculated each time: the same with `excludedRecipes` joined with the catalogue's `exclusionsFor(person)`. WP4, WP9, WP11 and `foodFit.ts` get only `planningPeople`, so an own dish with unconfirmed raw or cooked marks is never served to someone it matters to. These exclusions are never stored; a separate type prevents saving them.

## 4. States, look, language
| State | What the user sees |
|---|---|
| Loading, empty | Local copy at once; grey placeholders only on the first load. One sentence and the next action |
| Offline | Quiet label: "No internet · 3 changes waiting". Only sign-in, "I am…", password, sharing weight, deleting and barcode lookup need the server |
| Home server not reachable | Quiet label: "Home server not reachable · 3 changes waiting". Tapping explains: "Your changes are safe on this phone and will be sent later. Last contact: today, 14:10. Away from home, check that the private network app is on. At home, the server may be switched off." Never a warning colour or a blocking screen |
| `restored` | Nothing to decide: the phone keeps its rows and sends everything again. Label "Syncing after a restored backup" |
| `reset` (all data was deleted) | "All data of the household was deleted." Buttons: save a copy (`exportAll`, `exportOwn`), then "Erase this phone". It cannot be brought back |
| `wipeUnknown` | "The server was set up from a copy made before you deleted all data. Keep it deleted, or bring the old data back?" Two equal buttons, both with the password (`settleWipe`). Until then nothing is sent, the app stays usable |
| `full` | "The server is full. Your changes stay on this phone", and who can help: whoever runs the server |
| `noHousehold` | "Please sign in again. If this stays, whoever runs the server must check your account." Nothing on the phone is discarded |
| `upgrade` | "Update the app to go on syncing", button "Update now" reloads it. Unsent changes stay |
| Sign-in replies | `confirmPhone`: "Is this your phone? It will be linked to your account", then `signIn(…, true)`. `otherPhone`: "This account belongs to the other phone." `waitSeconds`: a countdown. `signInAgain`: "Please sign in again", nothing is lost |
| Not saved, overruled | "1 change was not saved. It is tried again after an edit or an update." `overruled`: "The other phone already marked this as cooked. Your change was not used" |
| Wrong "I am…" (`wrongPerson`) | "Whoever runs the server must correct who you are", with `exportOwn` |
| Server notices | One quiet card per code of WP-16, section 7, with its sentence and `since`, on **both** phones below the week's days and under More, until the code is gone. What to do: `backupStickOld` "plug the stick in", `dataShrunk` "Did you delete something on purpose?", all others "Tell whoever runs the server". No stick set up: no card |
| Two plans for one week | Two summaries (dinners, shopping day), "Use this one", then `choosePlan` |
| Plan broken by a sync | See below |
| No perfect week | "This is the closest week", never "there is none" unless `proven`. One sentence and next step per `Problem`, table below. The old plan stays until "Use this week" |
| Crash | Error boundary per screen, tabs still usable, no personal data in message or console |

| Problem (final codes: WP-4) | Sentence | Next step |
|---|---|---|
| `missingMeal` | "Thursday lunch is open. Choose a dish or eat out." | Choose a dish · Eat out |
| `buyOnDay` for food that neither keeps nor fits the freezer, such as bread for a daily breakfast, shown once per food | "The bread won't last the week. Buy a second one on Thursday, or make room in the freezer." | None needed |
| `buyOnDay`, warning for a raw garnish (from `allocate`'s `later`, shown under the day's dish and never on the week's list) | "The chives won't keep until Thursday. Buy them on Wednesday or leave them out." The day named is the last one up to the use for which `shopOpen` is true | None needed; Swap |
| `overTime` (time limit relaxed) | "Friday's dish takes 50 minutes, your limit is 30." | Swap · Change the limit |
| Targets, rules, too few dishes | What is missed, for whom and by how much | The setting or the swap sheet that changes it |

**After a sync that merged two edits** (`onSynced`), the port runs `validateWeek`, then:
1. Only portions are wrong, for example both phones added guests: it runs `solve` with `keep` at once and says "Portions adjusted". Same data gives the same result, so both phones agree.
2. A meal points to a batch that no longer exists, or a dish no longer fits: a card "2 meals need a new dish" with **Fix**. This calls `buildWeek` with every valid meal in `keep`, so only the gaps are filled.
3. In both cases the list is derived afterwards; until Fix is tapped it carries the same card.

### Pots marked as cooked

**Must hold,** on two phones in any order of offline days: a pot never hands out more than it holds; what was shown when it was cooked never changes by itself; both phones say the same after a sync; shown amounts, kcal, stock and weights follow from one record; whoever sees a pot cooked can take that back; reading writes nothing.

**One mechanism: records of cooking.** Each cooking writes its own rows in `cook_logs` (`group` = `by|op|group`), one record per `op`, complete: weights, and in `cooking` (same merge group as `cooked_on`) the dish, day, scale, swaps and their fingerprint, the ordinary products taken for it (`batches.ordinary`), the share and left-off food of each meal, and guests. Nobody else writes these rows.
- **Standing record:** a weighed one before an unweighed one, then the one written last. The pot is shown from it, and of the stock uses of all cookings only its `op`'s count.
- The meal row says who eats, the record how much: a meal that left the pot takes nothing. A meal or guest the record does not know gets what is left, at most what its row asks; with nothing, `sharesWrong`. Guests who are fewer than at the cooking take only what is still theirs. Shares are compared with one tolerance, `SHARE_TOLERANCE`.
- **Too little is said at the meal.** Who gets less than `CLEARLY_LESS` (our estimate, 0.8) of what their row asks, also with what nobody takes of the pot, is named in the view (`short`). Meal rows of another dish than the cooked one, written without knowing of the cooking, are not held against it. The week and the meal sheet show one sentence at that meal, until its day is over: cook something in addition, or, with guests, have fewer. The guests can be lowered in the sheet, and the row then shows as many as were entered. It compares with the meal rows, not with the goal: saving a higher goal changes no row of a saved week, so around a cooking somebody can get clearly less than their goal asks without the sentence. Only the day's check (`dayUnder`) shows that; known and left so.
- Marking caps at the pot: guests first, the household what is left.
- The planner takes recorded meals as given, also on the marking day.
- **Shown is not entered.** Saving a week writes only what differs from what the week shows, so the capped amounts of a cooked pot never take the place of what was entered.
- **Weighed later** (WeighScreen): the pot's shared rows. They count before the record's weight while a record older than them stands.
- **Undo** takes the step's own record, uses and changes back and is never refused: what somebody changed since stays. **"Not cooked after all"** on the recipe page takes back every cooking this phone sees, whoever made it. A cooking it has not seen still stands.

**"Yes" and "Not quite".** Eaten is what a person said last about their own meal, and an answer about a pot says nothing about it.
- "Not quite" leaves the meal rows as they are and writes, for each past meal of the pot, a row of its own (`group` = `no|op|meal`). Such a meal counts as skipped only while the pot is not cooked.
- So **"cooked" wins in either order**, offline or not: "Yes" before or after the other phone's "Not quite", the meals are eaten. What a person said about their own meal (eaten out, skipped) stays, whatever is said about the pot.
- Marking the pot later, having seen "Not quite", takes those rows away. "Not cooked after all" removes every cooking and every such row that phone sees. Undo of a "Yes" gives back exactly what was there: the "Not quite" it took away is back, and can still be taken back by who said it. Undo never gives back an answer that its own author has taken back, nor one that a "Yes" took away whose cooking "Not cooked after all" has taken back since.

**An app from before** stores no record. Where it used food for a pot, the pot stays cooked although every record is taken back. What it cooked without food from stock is then open again; no such app is in use when real data comes.

**`batches.cooked_on`** is not the same thing and stays: it guards the dish against a swap by a phone that did not know (the phone says so) and tells older apps. It means "cooked" only for a pot without any record, which an older app cooked; such a pot is shown from its rows, as before.

**Not covered:** kept and frozen portions of a cooked dish are stored nowhere yet. Whoever stores them must take their share from what is left.

```
WEEK                          EATING OUT (sheet, tap 1)     AFTER TAP 2
┌──────────────────────────┐  ┌──────────────────────────┐  ┌──────────────────────────┐
│ [This week]  [Next week] │  │ Thursday                 │  │ [This week]  [Next week] │
│ Today, Thursday [Eat out]│  │              A   B  Both │  │ Today, Thursday [Eat out]│
│ Breakfast                │  │ Evening     [ ] [ ] [ ]  │  │ Lunch      Lentil soup   │
│  A Quark, berries    380 │  │ Whole day   [ ] [ ] [ ]  │  │            A 560  B 450  │
│  B Bread and egg     310 │  │ Lunch       [ ] [ ] [ ]  │  │ Dinner     Eating out    │
│ Lunch      Lentil soup   │  │ Breakfast   [ ] [ ] [ ]  │  │            A 720  B 590  │
│            A 560  B 450  │  │ Snack       [ ] [ ] [ ]  │  │ A on target · B on target│
│ Dinner     Ghormeh Sabzi │  │                          │  │ ┌──────────────────────┐ │
│ قورمه‌سبزی  A 720  B 590  │  │ [ Eat out ]   [ Skip ]   │  │ │Ghormeh Sabzi moves to│ │
│ [ Cook Ghormeh Sabzi   ] │  │ [        Close         ] │  │ │Friday. [Change][Undo]│ │
│ Week  List  Stock  More  │  │                          │  │ └──────────────────────┘ │
└──────────────────────────┘  └──────────────────────────┘  └──────────────────────────┘
LIST                          FOOD (sheet)                  WEIGH
┌──────────────────────────┐  ┌──────────────────────────┐  ┌──────────────────────────┐
│ For the week from 3 Jan  │  │ Radish, 2 kinds          │  │   ╭───────╮  ╭───────╮   │
│ Obst & Gemüse            │  │ For A         B eats all │  │   │ You A │  │   B   │   │
│ ☐ Möhren                 │  │ [ Eat everything       ] │  │   │ 485 g │  │ 395 g │   │
│   2 × 500 g · needs 830 g│  │ [ Not raw            ✓ ] │  │   ╰───────╯  ╰───────╯   │
│ ☑ Petersilie (struck)    │  │ [ Not cooked           ] │  │ Rice  A 210  B 170       │
│ Kühlregal                │  │ [ Never                ] │  │  Pot ▾  reads [ 1 290 ] g│
│ ☐ Magerquark   1 × 500 g │  │ 7 dishes no longer fit,  │  │ Stew  A 275  B 225       │
│ 2 changes · Show         │  │ 4 are served without it  │  │  Pot ▾  reads [ 2 870 ] g│
│ [ Week ]    [Stock-up 3] │  │ for you.                 │  │ Plate: carrot A – B 40 g │
│ [ + Add ] [Done shopping]│  │ [        Close         ] │  │ [    Mark as cooked    ] │
└──────────────────────────┘  └──────────────────────────┘  └──────────────────────────┘
```

**Look: enamel kitchenware.** White enamel with a dark blue rim is at home in both kitchens, so no flags, folk patterns or gold. The one signature is a 2 px blue rim around plates and sheets. No food photos. Light or dark follows the phone.

| Token | Light | Dark | Use |
|---|---|---|---|
| ground / surface / sunken | `#F1F4F3` / `#FFFFFF` / `#E3E9E8` | `#10182A` / `#1A2438` / `#0B1120` | Page, rows and sheets, wells |
| ink / muted / line | `#17233A` / `#4F5B6B` / `#76828F` | `#E9EEF2` / `#A9B5C3` / `#738196` | Text, second line, control edges |
| action / text on it | `#1F4E8C` / `#FFFFFF` | `#8FB8F0` / `#10182A` | Rim, main button, links |
| good / warn / bad | `#2F6B3A` / `#8A5200` / `#A3233A` | `#8CCB93` / `#EDB45C` / `#F39AA6` | Herb, saffron and barberry tones; always with a word or icon |
| person A / B | `#1F6F78` / `#7A3E78` | `#7CCAD1` / `#D9A3D6` | Always with the person's name or initial |

Calculated against all three backgrounds: text at least 4.7:1, control edges at least 3.1:1. **Type:** Atkinson Hyperlegible Next for Latin, Vazirmatn for Persian, both OFL 1.1 from `@fontsource-variable`, about 96 kB for the three subsets. Sizes in rem: 0.875, 1, 1.125 row title, 1.375 heading, 1.5 cooking step, 2.5 plate grams. Persian at 1.1 times the size, line height 1.7. Motion 150 ms, off under `prefers-reduced-motion`.

**Language and access.** Names only through `DishName` and `ProductName` (`<bdi lang dir>`; own recipes `dir="auto"`); German names wrap, never cut. Only logical CSS properties, checked by lint. Formatting from `src/i18n/format.ts`, number input from `digits.ts`. Real buttons, checkboxes and headings; the eating-out grid is a table with full labels ("Dinner, both, eat out"); focus moves into a sheet and back; remote changes are announced at most every 5 seconds.

## 5. Interfaces
```
src/ui/slot.tsx, messages.ts    routes week, week/swap, recipe/:id, cook/:batchId, weigh/:batchId, list, settings, settings/foods, start
src/ui/port.ts     AppPort, Snapshot, Change; PortProvider, usePort, useSnapshot(selector)
src/ui/fake/       createFakePort(scenario): invented people, 8 recipes, 25 ingredients, lots, one scenario per state; also used by WP7, WP8 and WP10 to WP13
src/ui/real/       createRealPort(), afterChange.ts (solve, validate, deriveList)
src/ui/planner/    worker.ts, client.ts
src/ui/model/      weekInput, eatingOut, swapCandidates, deriveList, mainAction, foodFit, foodChoice, undo, problemText   (pure)
src/ui/base/       tokens.css, Button, Sheet, Row, Field, Stepper, Segments, UndoBar, SyncLabel, StateView, DishName, ProductName
src/ui/{start,settings,foods,week,recipe,weigh,list}/
```
The real port calls `withPersianNames`, then `createCatalogue`, then hands the joined maps to everything else.
```ts
interface AppPort {                                                   // built on WP5's Sync
  getSnapshot(): Snapshot; subscribe(cb: () => void): () => void;     // always the local copy
  dispatch(change: Change): Promise<void>;                            // stored on this phone; one undoable step, list included
  build(input: WeekInput, signal: AbortSignal): Promise<ReturnType<typeof buildWeek>>;
  signIn; claimPerson; changePassword; signOut; setShare; keepWeightHere; onSynced;               // as in WP5; setShare and
  exportAll; exportOwn; deleteAll; settleWipe; lookupBarcode;                                     // keepWeightHere for WP13's panel
  retry;                                                                                          // first start, no answer
}
interface Snapshot extends SyncData {                                 // every stored table: WP-5, section 4. Calculated here:
  planningPeople: PlanningPerson[]; recipes: ReadonlyMap<Id, Recipe>; ingredients: ReadonlyMap<Id, Ingredient>;   // joined catalogue
  problems: Record<Id, Problem[]>; stock: StockItem[]; allocation: ReturnType<typeof allocate>; sync: SyncState }
type PlanningPerson = Person & { readonly planningOnly: true };       // savePerson takes Person with planningOnly?: never
type Change = { opId: Id } & (
  | { kind: 'savePerson' | 'saveProfile' | 'savePot' | 'saveSettings'; id?: Id; patch } | { kind: 'deletePot'; id }
  | { kind: 'savePlan'; plan: WeekPlan; chains: string[]; puts?: { table; id; patch }[] }       // plan and chosen shops in one step
  | { kind: 'choosePlan'; planId }
  | { kind: 'setAvoid'; personId; set: Avoid[]; clear: Avoid['what'][]; label?: Label }         // `label` also switches it on; one row per entry, so two phones add up
  | { kind: 'setLabel'; personId; label: Label; on: boolean }
  | { kind: 'checkItem'; itemId; packs: ListItem['packs'] | null }                              // null = untick
  | { kind: 'saveItems'; add: ListItem[]; remove: Id[] }                                        // manual rows only
  | { kind: 'finishShopping'; items: { id: Id; chain: string | null }[]; on: DateStr; actions: StockAction[] }   // the port adds `trip` and calls Tx.finishShopping
  | { kind: 'cookBatch'; batches: ReturnType<typeof cookUses>; logs: CookLog[]; skip?: { planId: Id; meal: string }[] }   // one Tx.cookBatch each, once per batch; skip = meals by plan and meal key
  | { kind: 'rows'; puts: { table; id; patch }[]; plan?: WeekPlan; silent?: true }              // WP7, WP8, WP10 to WP13, WP15
  | { kind: 'undo'; of: Id } );
deriveList(plan, open: WeekPlan[], rows: ListItem[], stock, recipes, ingredients, today, choice: ShopChoice | null): { put: ListItem[]; remove: Id[] };
type ShopChoice = (planId: Id, ingredientId: Id, grams: number) => { chain: string; packs: ListItem['packs'] } | null;
setShopChoice(fn: ShopChoice | null): void;                                                      // both exported by port.ts, set by WP10
setBuilder(fn: ((input: WeekInput) => void) | null): void;                                       // Build then opens WP10's comparison for this input
choiceOf(avoids, ingredient): Choice;   offered(what, recipes, ingredients): Choice[];          // 'all' | 'notRaw' | 'notCooked' | 'never'
choose(avoids, what, choice, ingredients): { set: Avoid[]; clear: Avoid['what'][] };
fitChange(before, after, others: PlanningPerson[], recipes, ingredients): { lost: Id[]; without: Id[]; left: Record<Slot, number>; low: Slot[] };
affectedMeals(plan, person: PlanningPerson, recipes, ingredients, today): { without: Meal[]; noFit: Meal[] };
openSwap(o: { mealKey?: string; recipeId?: Id; eaters?: Id[]; until?: DateStr }): void;         // for WP10, WP11 and WP12
```
Panels shown by WP6: `WeekCard` (top of the week page, at most two, the rest behind "More"), `MealExtras`, `ListHeader`, `ListItemExtras`, `ListItemMenu`, `SettingsSection`, `RecipeActions`. An empty one takes no room (`useHasContent`). `ListHeader` stays mounted while the list is open. `allocation` in the snapshot passes all other `open` plans. WP5's provider is outermost, then this one; `FakeProvider` in `src/ui/fake/index.tsx` replaces WP1's.

**Plan and shops.** `savePlan` always carries `chains`, so WP10's "Use this plan" stores plan, shops and accepted prices as one undoable step. WP6's own changes to a plan pass its `planInfo` `chains` on unchanged; a new plan without a chosen shop has `[]`.

## 6. Build steps
| Step | Work | Needs | Stand-in until then |
|---|---|---|---|
| 1 | `port.ts`, fake port, tokens, base components | WP1, early part of WP14 | Types from the contract |
| 2a | First start and settings | 1 | Fake port |
| 2b | Week, build, swap, guests, closest week | 1 | Fixed plans and problems |
| 2c | Recipe, cooking, weighing, wake lock | 1 | 8 invented recipes, two with groups, one with plate items |
| 2d | List, `deriveList` | 1 | Invented needs; the fake port plays the second phone |
| 2e | Undo, two plans, broken plan, connection states | 1 | Fake port's scenarios |
| 2f | Eating out | 1 | Fixed answers of `eatOut`, one per `move`, one with problems |
| 2g | Food selector, "Don't want this", "This week" | 1 | Plain text search and own small `fitFor` until WP11 and WP4 |
| 3 | Real port: planning, portions, list, `afterChange` | WP3, WP4 | – |
| 4 | Real port: sync, sign-in, export, delete, notices | WP5 | `openMemorySync` |
| 5 | Real port: stock, `prefer`, own recipes, `exclusionsFor` | WP11, WP12 | Empty stock, built-in recipes, `planningPeople` equal to `people` |
| 5b | `planningScores` in `weekInput.ts`, added by WP13 | WP13 | `ratings: {}` |
| 6 | Full run, then the household's trial on both phones | 3, 4, WP16 | – |

**Parallel:** 2a to 2g touch separate folders and run at the same time after step 1; so do 3 and 4. A build check fails if the fake port reaches the released package.

## 7. Tests
Development packages: Testing Library, Playwright, axe-core. All data is invented. Unit tests carry the logic; Playwright runs only the flows below, in one browser, so the online run stays short.

| "Done when" part | Test |
|---|---|
| Plan a full week | First start → build with guests and time limits → swap → use; a closest week with an open slot, a garnish warning and a relaxed time limit shows each with its next step and can be used; "Freezer is full" changes one week only; a holiday moves the shopping day and the "Plan next week" card. **First start on a Wednesday:** no question about earlier days, food bought on Thursday is fresh from Thursday; a changed weekday leaves no day with two dinners, also if both phones changed it offline. Build stays off until both people's rules are answered; a second phone, also one opened early, changes no answer already given |
| Shop it | `deriveList`: need 400 g, 500 g bought and finished, need rises to 800 g → one more pack. The two-phone simulation, which must fail with finished rows in the cart and without `checkedPacks`. Two browsers: ticks arrive, offline ticks survive, rows do not move, "Done shopping" on both creates lots once. **Both phones finish offline:** same trip number, one trip after syncing. **A second trip to the same shop** gets number 2, also after the first one synced late; rows without a shop get one; two shops give two trips and two sections. Untick, swap and need again: the row comes back. Mince for the next shopping day's dinner is bought once, on that trip, also if ticked on the day itself; the "⋯" button never ticks a row. A plan saved with two shops keeps them after a swap, guests and an evening out, and Undo takes back plan and shops together |
| Edits on both phones | Guests added offline on two days, on the same and on different dishes: after syncing both phones hold the same plan, portions and list, and the list covers `itemsForBatch`. A meal whose batch is gone is named and fixed without touching the others. A stock count and a changed target update the list |
| Cook it | Recipe, steps, weighing and list equal `itemsForBatch`, with whole pieces and with one person going without; two pots, one skipped, wrong pot, Persian digits; ticks survive a reload; lock requested again after hiding, refusal shown; "Mark as cooked" on both phones counts once; a past dinner marked late takes its own food; "Yesterday as planned?" marks everything with one tap and asks no rating, counts once from two phones, and one Undo takes it back; `MealExtras` shows after "Mark as cooked" from both places |
| Evening out in two taps | A click counter from the open week screen: dish, evening, whole day × first person, second, both, before and after shopping: at most 2 until plan, list and bar are saved. A version that asks first must fail |
| Eating out is right | One sentence per `move`; Change replaces, Undo restores the plan and a matching list; with a ticked but unfinished cart no dish is dropped whose food is in it, if another option exists; an option with problems is saved and shown; with 0 g freezer space `freeze` is never offered |
| Not raw for one person | (a) 200 weeks built for A with "cucumber, not raw": never raw on A's plate, still cooked in dishes. (b) An existing week, real `solve`, A then avoids raw carrot: B's dishes stay; B's grams stay within 1 g, or within B's day tolerance where whole pieces force a new scale. (c) A label removes a dish even if the item is only on the plate |
| Food choices | Every order of family and variety choices equals a simple per-variety table; both phones add foods offline and keep both; live counts equal a plain count; family first only when all hits share it. An unconfirmed own dish is absent from A's weeks, swaps and optimiser input and **the test fails without the `exclusionsFor` step**; stored exclusions stay unchanged. Excluding alcohol shows every entry of `VINEGAR`, an added test entry included; only ticked ones are stored, for that person only |
| Few taps | A click counter runs the ordinary week of section 8 on the fake port and fails above 125 |
| Small phone, one hand | Every screen and scenario at 320 × 568, 360 × 640 and 200% text: no sideways scrolling, nothing covered; targets at least 48 × 48 px; main button, grid cells and tabs in the lower 60%. Exempt: what scrolls with the page |

Also: the lookup switch is off in a new household; `mainAction` for every row of its rule; no "⋯" without entries; no "Which shop?" while no shop is on; `buyOnDay` never names a closed day; every state including `restored`, which never asks, and `wipeUnknown`, which always does; every sign-in reply; every notice code, none without a stick; "Only for me" leaves the other person's dish; two versions of one dish count once; `silent` rows show no bar; `Problem` codes and `t` keys complete; axe and contrast in both themes; screens mirrored with a stretched test language. **By hand:** one week planned, shopped and cooked on both phones, one hand each, with one evening out and one trip without the private network.

## 8. Risks and known limits
- **Taps in an ordinary week, both phones together: about 110** (estimated, not measured; typed digits not counted). Five dinners 30 (open, weigh, two readings, mark, sometimes another pot), "Yesterday as planned?" 7, list 28, ratings 10, receipt 10, stock check 6, planning, offers and putting away 19.
- Automated reach checks are a proxy; only the trial proves one-handed use.
- A food choice is only as good as the marks `raw` and `plate` in the recipes. "Don't want this" is the quick repair.
- **Not verified:** wake lock, keyboard over the bottom bar and font appearance on real phones. The list simulation covers one ingredient, one pack size and no cooking in between.

## 9. Contract change requests
**Lactose-free versions:** the choice for milk, notes on dish, cooking page and list, "took the ordinary one": [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** "Build around this", "Other meat", "Less often" and the setting "Dinners with meat or fish" in step A3. With `potStep` 2 the recipe page without a batch shows 4 servings instead of 2, calories per serving come from scale 2, and trial batches and "Only for me" start at scale 2: [cook-around.md](cook-around.md).

1. **WP1, `PanelPlaces`:** `ListItemMenu: { item: ListItem }`, menu entries of a list row, filled by WP8 and WP10.
2. **WP5, `finishShopping`:** `chain: string | null`, as in `ListItem`. Before WP7 there is no shop to name.

## 10. Questions for the owner
None block building. Defaults to confirm in the trial: "Evening" means dinner, a snack stays planned; a meal out counts as that person's usual amount for this meal until changed; a swap after a food choice changes a shared dish for both.

## 11. Later
List of recent changes; choice of theme and of the dish name shown first; own aisle order; "Only for me" inside the ordinary swap sheet and "swap all"; giving a freed cooked portion to another meal; comparing two plans meal by meal; "scale was zeroed" when weighing; half guest servings; a strip to jump between days.
