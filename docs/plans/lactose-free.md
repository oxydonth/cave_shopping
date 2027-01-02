# Lactose-free versions

Goal: a person chooses for milk **Everything**, **Lactose-free is fine** or **No milk at all** (the label `lactose`, as today). The second keeps the dishes and buys lactose-free products. Contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

Of the 85 dishes on `wp3-recipes`, 34 fit "No milk at all", 84 "Lactose-free is fine" (35 need a swap).

## 1. The foods

**Assumed, not checked in shops.** The 40 foods with the label `lactose`:

| Group | Foods | Sure? |
|---|---|---|
| Has a version | `milk-1-5`, `milk-3-5`, `yoghurt-1-5`, `yoghurt-3-5`, `quark-low-fat`, `cream`, `sour-cream`, `cream-cheese`, `mozzarella`, `butter` | Very |
| Has a version | `greek-yoghurt`, `creme-fraiche` | Fairly |
| `butter` | `butter`, `ghee` (no version) | Little lactose: very |
| `ripened` | `parmesan`, `emmental`, `gouda`, `mountain-cheese` (no version) | Very; young gouda fairly |
| `hidden` | The other 19: bread, ham, sausage, broth powder, frozen vegetables and so on | Little; differs by brand |
| None | `kashk`, `feta`, `skyr`, `cottage-cheese` | Kashk very, feta little |

**A version is a product of its own:** 12 new ids, `<id>-lactose-free`, with `versionOf` and `lactose: 'free'`. Price, stock, offers and barcode are its own; all else is inherited unless known, also label and calories. WP2 looks for `greek-yoghurt`, `creme-fraiche` and `feta` in two chains.

## 2. Setting

Health-related, readable by both people ([PRIVACY.md](../PRIVACY.md)). The first-start screen asks everything at once: "Both people can see this. No medical advice; tolerance differs." Three ticks, **all off:** "Ordinary butter and ghee", "Ripened cheese such as parmesan", "Small amounts in bread, ham and the like are fine".

| Food | Ticked | Not ticked |
|---|---|---|
| Butter | Ordinary | Lactose-free butter |
| Ghee, ripened cheese, hidden | Used without a note | Planned with "Parmesan: check what the pack says about lactose" **on dish, cooking page and list** |

**The words ask, they do not answer.** "Check the pack: no lactose" was read as "checked, there is none". It is now one request for each food, the food first, on the list without it; German: "Auf der Packung nachsehen, was zur Laktose steht". It asks what the pack says and not for the word "laktosefrei", which many packs that hold hardly any lactose do not carry. The app names no amount as safe: how much somebody tolerates differs, and no limit here has a source.

| Kind of food | What to look for on the pack |
|---|---|
| Ripened and hard cheese (`ripened`) | The word "laktosefrei", or a note on how much lactose it holds, often as "less than … g". With neither, the pack does not say, and the person decides |
| Ghee, and butter | The same two, and for ghee the list of ingredients: anything besides the butterfat |
| Bread, ham, sausage, broth powder, frozen vegetables and other `hidden` foods | The list of ingredients: Milch, Laktose, Milchzucker, Molke, Sahne, Butter. Milk is printed there in a way that stands out |

Stored in `people` as **one** merge group: `milk` (`all`, `lactoseFree`, `none`) and `milk_fine`. "No milk at all" comes only from here: `map.ts` turns `none` into the excluded label, and `exclusions` refuses `lactose`.

**Empty** depends on one constant, `MILK_CHOICE` in `src/domain/milk.ts`, read by `map.ts` and the screens. `false` until step L4: the question is hidden, empty means "Everything", nothing is blocked. `true`: the question shows, empty means "Lactose-free", nothing ticked, Build is off until answered.

### What the database stores

Written first, for the WP5 part of L1; `batches.ordinary` came with L3, in a migration of its own. All are empty (`null`) by default; types in `src/domain/types.ts`, arrays of the allowed words in `src/domain/milk.ts`.

| Column | Type | Allowed | Merge group |
|---|---|---|---|
| `people.milk` | text | `null` = not answered, `all`, `lactoseFree`, `none` | `milk`, with `milk_fine` |
| `people.milk_fine` | text[] | `butter`, `ripened`, `hidden`, each at most once. A list, perhaps empty, exactly when `milk` is `lactoseFree`; else `null` | `milk` |
| `batches.swaps` | jsonb | Object, food id → food id, both not empty and never the same. `null` and `{}` both mean "as in the recipe"; `map.ts` leaves the field out then | that of `recipe_id`, `scale`, `cooked_on` |
| `batches.swaps_for` | text | What the swaps were worked out from, a version and hex digits (section 3); `null` = not said. No answer about milk is readable from it | that of `swaps` |
| `batches.ordinary` | text[] | Food ids, none empty: the foods of which a person took the ordinary product for this pot (section 4). `map.ts` leaves an empty list out | one of its own, `ordinary` |
| `household_items.made_of` | jsonb | `{ "recipeId": id, "swaps": object as above }`, `swaps` always there, perhaps `{}`. `null` = "contents unknown" | one of its own, `madeOf` |

A food id is a slug or a UUID of the household's own food. It is not checked against the list: another phone may know more foods. `exclusions` refuses the label `lactose`.

`map.ts` calls `milkRules(row.milk, row.milkFine)`: `noMilk` adds the label `lactose` to `excludedLabels`, `lactoseFree` goes to `Person.lactoseFree`, and `answered: false` keeps Build off. The answer has to reach the screens as well; `PersonProfile` is the place.

## 3. Swaps

`Batch.swaps` says what the pot uses instead; for ratings and variety it stays the same dish. **One product per pot, for everyone.**

`swapsFor`, for each food of a pot:
1. Chosen food = the swap a person chose (another meat, see the cook-around plan), else the recipe's. A stored version counts as its ordinary food.
2. If an eater needs it and that food has a version, use the version; otherwise keep the choice.
3. A food of which the ordinary product was taken for this pot (`Batch.ordinary`) gets no version, whoever eats, also where the dish names the version.

### The rule: what is stored is what is in the pot

1. The stored swaps are the only truth for a stored pot: it is shown, listed, weighed, cooked, checked and warned about from them. Nothing works them out while reading.
2. Working them out is an edit. When a person changes what a pot's swaps follow from (its dish, who eats from it, their answer about milk, their avoided food, a chosen product), the same edit writes the new swaps, so that one Undo takes back both. A save that changes none of these leaves the pot's swaps as they are, whatever the food data of that phone says.
3. `swaps_for` says what the swaps were worked out from, so that any phone can tell without food data whether that still holds, as after a change that came together from two phones:

   | Stored | A phone that sees it |
   |---|---|
   | The fingerprint of what people entered now | Writes nothing, also if its food data would give other swaps |
   | Another one of its own or a lower version, or `null` (an older app cleared it, or an old row) | Works the swaps out and writes once |
   | A higher version | Never writes, only warns (6) |

   Two phones that write at the same time write the same from the same input and food data; with different food data the later stamp wins and both then rest. Such a write wins over nothing a person changed (`Tx.follow`). So food data alone never writes.

   **Two brakes** stop two phones that read the same rows differently. A pot is never worked out on a phone while the server refuses the person or the avoided food of somebody who eats from it: only that phone has them. And after a sync a phone writes the same fingerprint over the same other one only once until the app is opened again; a `null` is always written, as only a person's edit on an older app clears it.
4. Undo restores dish, swaps and fingerprint together with what was changed. If the fingerprint then fits, they stay; else the same edit works them out anew. What somebody has changed at the pot since, such as marking it cooked, stays.
5. A pot that is due (its day is today or past) and not marked as cooked may be cooked already: it keeps its swaps whatever is answered, and Undo only restores them. Only picking its dish anew works them out. A cooked pot is never touched. One thing goes before both: no pot, due or cooked, keeps a version of a food of which the ordinary product was taken for it (section 4); in the record of a cooking, which is never rewritten, the screens leave it out.
6. If by a phone's data a stored pot does not suit somebody who eats from it, holds a product that this phone does not know, or holds a product for a food that this phone's recipe does not have (it was planned with another version of the dish), it says so at that pot, on the week, on the list and when cooking. It never changes it silently and never stays silent.

**The fingerprint** is `1:` and 16 hex digits: FNV-1a, 64 bit, over the UTF-8 bytes of the JSON `[recipeId, eaters]`, and where the pot has `ordinary`, of `[recipeId, eaters, ordinary]` with the ids sorted. `eaters` holds one text for each of those eating from the pot who take lactose-free: the JSON `[fine, avoids]`, with `fine` sorted and `avoids` the sorted texts of the JSON `["family" or "ingredient", its id, when]`. These texts are sorted, each there once. Nothing else changes a swap: guests have no rules, so they are not part, and who takes everything asks for no product. The swaps themselves, a chosen product among them, are not part either: they travel with the fingerprint in one merge group, and an app without the column clears it. Another form needs another number in front, and so does **every new input and every new word** in `MILK_ANSWERS`, `LACTOSE_GROUPS` or `Avoid`: a phone that does not know it would work the pot out otherwise, for ever. A test holds the words to the number. An export leaves the fingerprint out, as answers can be guessed from it; without it a pot is only worked out anew, and a due one keeps its swaps.

**Due pots.** If a version would be new in a pot due today or earlier, the app asks "Which yoghurt did you use?": Ordinary / Lactose-free. Marking any pot as cooked asks too if the version is missing from its stored swaps or from the stock. **No answer is stored as ordinary.** A dish or meat picked today brings its version with the pick.

*Traced:* dinner cooked with ordinary yoghurt → setting on → "Yesterday as planned?" → no answer → stored ordinary → leftovers give `lactose`, the kept portion says "Not for A".

**As built** (`pot.ts`, `swaps.ts`, `fit.ts`), where the plan left it open, the safer way:
- `buildWeek` and `eatOut` read every dish as its eaters need it, so stock, freshness and closed days count the version, not the ordinary food. Kept pots that are due keep what they hold; new ones get their products, also today's.
- A kept meal from such a pot with ordinary food is no longer kept: that person gets another dish, as with an excluded label. If the same dish is made anew, it is a new pot with its own id. Spare portions are never offered to them.
- A pot with a swap that this phone does not know counts as an unknown dish.
- Food that the person leaves off the plate anyway asks for no version.
- Full lactose without a version (feta, kashk) counts as avoided; on the plate it is left off.
- The rule is `potWrites` (`src/ui/model/potSwaps.ts`): `applyChange` runs it inside every edit and Undo, the port for what a sync brought (`workOutPots`). `buildWeek`, `eatOut` and the swap and repair screens work out the products of their proposals, which a save then stores.
- "Cooked" keeps the stored swaps; `swaps` in the change says otherwise, `{}` meaning the ordinary food.
- `ask.foods` and `Meal.without` hold the recipe's ids; `notFor`, `because` and `checkPack` what is in the pot.

Without a batch, the recipe page calls `swapsFor` for everyone; WP11's trial plan ("Cook with this") for its eaters.

**Inherited.** Avoiding yoghurt covers its version, by id and family; the selector shows one entry. Aliases: "laktosefreie Milch"; a word for two fat contents asks. Own recipes may name a version.

**Both versions in one week** are two foods in `allocate`: two rows, no exchange.

## 4. When it goes differently

- **Sold out.** Where a row of the list asks for a version that a pot still to cook holds, today's included, "⋯" offers "Only the ordinary one there?". It first says what that would mean, pot by pot: the dish, its days, who should then not eat it or leave it off the plate, and under each the ways around it as plain links: another dish on that day, somebody eats something else on that day. The swap page then offers no dish whose pot would need the product that is not to be had. At the end, none chosen beforehand: leave it open and look elsewhere; take the ordinary one anyway; close. Only taking it changes anything.
- **Taken anyway** is one edit with one Undo. Every pot with the version holds the ordinary food, also if one pack of two was lactose-free; the list has it as taken; the week, the list, the recipe and the cooking page warn at once; cooking records it. A ticked row of the version is taken to have been the ordinary one.
- **It lasts.** `Batch.ordinary` names the foods. `swapsFor` gives them no version, the fingerprint counts them, and `potWrites` takes a version of one out of every pot, also after a sync; that write is never held back as one done before, and either tap allows one more round of the writes that are. The screens read pots without such a version (`asBought`), so that no order of writes shows one. It merges apart from `swaps`: in one group with them, another phone's newer write of the dish or the amount would take it away, and the pot would say lactose-free again. It ends when the dish is picked anew, or with "Got the lactose-free one after all" (on the row of the ordinary food, and on the recipe and cooking pages of such a pot). One pack from the shop is for several dishes, so the tap is for all pots of that food, and they are named before it. A saved week that does not mention `ordinary` leaves it; one that does, as the week from before a meal out, brings it back. The planner seats nobody at such a pot who must not eat the ordinary product, and the question about yesterday says who that is.
- **Two phones.** Whichever was later, no pot that it was taken for says lactose-free afterwards (tested both ways round, offline).
- **Cooked pots** (WP-6.md, "Pots marked as cooked"). The record of a cooking says what its phone saw in the pot, and the food it used is what left the stock. **A cooked pot is shown as lactose-free only if every standing record of its cooking says so; what is missing in a record counts as ordinary**: no swaps, no version for the food, or a dish or product that this phone does not know. A phone that had not heard of an answer about milk says no version, and so its record counts. The pot also shows the ordinary one as taken if its own row does: a phone that cooked may not have heard of the tap, and a tap "after all" on a phone that had not heard of the cooking does not take the warning away. "Got the lactose-free one after all" takes back what somebody tapped, and only that: it is offered while the pot warns because of the tap, also after its day, and never where a record says that it was cooked with the ordinary one. Taking the cooking back gives the pot its rows again, worked out from what they hold as after a sync: what the record showed was never theirs. Where the other phone picked another dish meanwhile without knowing, the new dish holds the ordinary product too, until somebody taps "after all": it errs on the safe side.
- **Cooking.** "Use the ordinary one" names the meals affected, then stores `swaps` together with "cooked". `validateWeek` reports `lactose` for each: swap that meal, or leave the food out if it is `plate`.
- **Cooked pots and kept portions.** `notFor` decides who may eat. Portions keep recipe and swaps (`HouseholdItem.madeOf`): "Not for A: ordinary yoghurt", never offered to that person, whenever the setting came. Typed notes say "contents unknown". `madeOf.swaps` is a copy of the pot's swaps as stored, never worked out anew. Where the pot of a portion has `ordinary` (the other phone may have taken it after this one cooked), the portion is judged by `asOrdinary(recipe, madeOf.swaps, pot.ordinary)`.
- **Own and scanned products.** Milk contained, in traces or unconfirmed: does not fit, until a tap "The pack says lactose-free".
- **Old app.** It keeps the columns it does not know and sends them back. So **a pot that it cooks with ordinary food stays stored as lactose-free, and nothing warns**; so does one cooked there before it was updated. A pot whose dish it changes has another fingerprint and is worked out anew, unless it is due. Only `private.meta.min_client` protects: older apps get `upgrade` and keep their entries.

## 5. Steps

| Step | Owner | Work |
|---|---|---|
| **L1,** one pull request after WP2, WP4 and WP5 merged unchanged, before the first real database | **WP4** | Below |
| L2 | WP7, WP8 | Hint `lactoseFree` (`fits` in `hints.ts` refuses words ending in "frei"). A version's entry needs it, the ordinary one refuses it. First estimate: ordinary non-offer price × 1.5 (assumed) |
| L3 | WP6, 11, 12, 15 | Notes, menu, kept portions, form and scan question |
| L4 | WP6 | After L1 and L3, in one release: `MILK_CHOICE` on, minimum raised |

**Before L4 switches the question on,** apps from before must not be able to write: the same release raises `CLIENT` (`src/sync/engine.ts`) to 2, and a new migration sets `private.meta.min_client` to 2. A test fails if `MILK_CHOICE` is true without that.

**L1 is large.**
- WP1: types, `milk.ts`.
- WP2: 12 seeds with ranges and aliases, groups, shape rule, fixed counts (199 ids, label tables) in plan and tests.
- WP5: `people.milk, milk_fine`; `batches.swaps` in the group of `recipe_id`; `household_items.made_of`; first migration, `tables.ts`, `map.ts`, access tests.
- WP4: `swapsFor`, `deriveSwaps`, `notFor`; `fitFor`, `recipeLabels`, `batchItems`, `itemsForBatch`, `mealNutrition`, `cookedGrams`, `validateWeek`. The caches in `portions.ts`, keyed by recipe id, need the swaps in the key.

WP9 uses `swapsFor` before pricing, also in its cache keys.

## 6. Done when

| Step | Test that can fail |
|---|---|
| L1 | The 36 groups and 12 ids; the counts above; a version of a version fails |
| L1 | 200 random weeks with random meat swaps: a second checker finds no ordinary dairy on that person's plate; `deriveSwaps` twice equals once |
| L1 | Setting on in midweek: later pots and needs change, a cooked one gives `lactose` |
| L1 | The traced case; with each answer; for a pot due today, one marked before its day, and a version not in stock |
| L1 | Two phones offline, one changes the setting, one cooks: the pot keeps what was used. Two dishes with one recipe and different swaps get different foods |
| L1 | Empty `milk` with `MILK_CHOICE` off: everything fits, Build works; on: careful, Build off. `none` against `lactoseFree` from two phones: one wins whole |
| L1 | Avoided yoghurt never returns as its version |
| L2 | An offer for one never prices the other; "auch laktosefrei", "laktosearm" are no hint |
| L3 | Sold out: consequence first, error afterwards; an ordinary frozen portion is never offered; "check the pack" in all three places; recipe page and "Cook with this" show the version |
| L4 | An older app gets `upgrade` and loses nothing |
