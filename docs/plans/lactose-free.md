# Lactose-free versions

Goal: a person chooses for milk **Everything**, **Lactose-free is fine** or **No milk at all** (the label `lactose`, as today). The second keeps the dishes and buys lactose-free products. Contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

Of the 85 dishes on `wp3-recipes`, 34 fit "No milk at all", 84 "Lactose-free is fine" (35 need a swap).

## 1. The foods

**Assumed, not checked in shops.** The 36 foods with the label `lactose`:

| Group | Foods | Sure? |
|---|---|---|
| Has a version | `milk-1-5`, `milk-3-5`, `yoghurt-1-5`, `yoghurt-3-5`, `quark-low-fat`, `cream`, `sour-cream`, `cream-cheese`, `mozzarella`, `butter` | Very |
| Has a version | `greek-yoghurt`, `creme-fraiche` | Fairly |
| `butter` | `butter`, `ghee` (no version) | Little lactose: very |
| `ripened` | `parmesan`, `emmental`, `gouda` (no version) | Very; young gouda fairly |
| `hidden` | The other 18: bread, ham, sausage, broth powder, frozen vegetables and so on | Little; differs by brand |
| None | `kashk`, `feta` | Kashk very, feta little |

**A version is a product of its own:** 12 new ids, `<id>-lactose-free`, with `versionOf` and `lactose: 'free'`. Price, stock, offers and barcode are its own; all else is inherited unless known, also label and calories. WP2 looks for `greek-yoghurt`, `creme-fraiche` and `feta` in two chains.

## 2. Setting

Health-related, readable by both people ([PRIVACY.md](../PRIVACY.md)). The first-start screen asks everything at once: "Both people can see this. No medical advice; tolerance differs." Three ticks, **all off:** "Ordinary butter and ghee", "Ripened cheese such as parmesan", "Small amounts in bread, ham and the like are fine".

| Food | Ticked | Not ticked |
|---|---|---|
| Butter | Ordinary | Lactose-free butter |
| Ghee, ripened cheese, hidden | Used without a note | Planned with "Check the pack: no lactose" **on dish, cooking page and list** |

Stored in `people` as **one** merge group: `milk` (`all`, `lactoseFree`, `none`) and `milk_fine`. "No milk at all" comes only from here: `map.ts` turns `none` into the excluded label, and `exclusions` refuses `lactose`.

**Empty** depends on one constant, `MILK_CHOICE` in `src/domain/milk.ts`, read by `map.ts` and the screens. `false` until step L4: the question is hidden, empty means "Everything", nothing is blocked. `true`: the question shows, empty means "Lactose-free", nothing ticked, Build is off until answered.

### What the database stores

Written first, for the WP5 part of L1. All four are empty (`null`) by default; types in `src/domain/types.ts`, arrays of the allowed words in `src/domain/milk.ts`.

| Column | Type | Allowed | Merge group |
|---|---|---|---|
| `people.milk` | text | `null` = not answered, `all`, `lactoseFree`, `none` | `milk`, with `milk_fine` |
| `people.milk_fine` | text[] | `butter`, `ripened`, `hidden`, each at most once. A list, perhaps empty, exactly when `milk` is `lactoseFree`; else `null` | `milk` |
| `batches.swaps` | jsonb | Object, food id → food id, both not empty and never the same. `null` and `{}` both mean "as in the recipe"; `map.ts` leaves the field out then | that of `recipe_id`, `scale`, `cooked_on` |
| `household_items.made_of` | jsonb | `{ "recipeId": id, "swaps": object as above }`, `swaps` always there, perhaps `{}`. `null` = "contents unknown" | one of its own, `madeOf` |

A food id is a slug or a UUID of the household's own food. It is not checked against the list: another phone may know more foods. `exclusions` refuses the label `lactose`.

`map.ts` calls `milkRules(row.milk, row.milkFine)`: `noMilk` adds the label `lactose` to `excludedLabels`, `lactoseFree` goes to `Person.lactoseFree`, and `answered: false` keeps Build off. The answer has to reach the screens as well; `PersonProfile` is the place.

## 3. Swaps

`Batch.swaps` says what the pot uses instead; for ratings and variety it stays the same dish. **One product per pot, for everyone.**

`swapsFor`, for each food of a pot:
1. Chosen food = the swap a person chose (another meat, see the cook-around plan), else the recipe's. A stored version counts as its ordinary food.
2. If an eater needs it and that food has a version, use the version; otherwise keep the choice.

`deriveSwaps` applies it to all pots **after today** whenever the port calculates its snapshot, before `solve`, `validateWeek` and `deriveList`; no tap needed. Saving the plan stores the result.

**Pots due today or earlier keep their stored swaps,** because they may be cooked already. If a version would be new, the app asks "Which yoghurt did you use?": Ordinary / Lactose-free. Marking any pot as cooked asks too if the version is missing from its stored swaps or from the stock. **No answer is stored as ordinary.** A dish or meat picked today brings its version with the pick.

*Traced:* dinner cooked with ordinary yoghurt → setting on → "Yesterday as planned?" → no answer → stored ordinary → leftovers give `lactose`, the kept portion says "Not for A".

**As built** (`pot.ts`, `swaps.ts`, `fit.ts`), where the plan left it open, the safer way:
- `buildWeek` and `eatOut` read every dish as its eaters need it, so stock, freshness and closed days count the version, not the ordinary food. Kept pots that are due keep what they hold; new ones get their products, also today's.
- A kept meal from such a pot with ordinary food is no longer kept: that person gets another dish, as with an excluded label. If the same dish is made anew, it is a new pot with its own id. Spare portions are never offered to them.
- A pot with a swap that this phone does not know counts as an unknown dish.
- Food that the person leaves off the plate anyway asks for no version.
- Full lactose without a version (feta, kashk) counts as avoided; on the plate it is left off.
- The port stores the swaps of later pots with a week that is saved, and again when an answer, an avoided food, a dish or who eats it has changed, here or by a sync (`storeSwaps`, `potInputs`). Such a write wins over nothing a person changed (`Tx.follow`). It is not repeated only because the other phone stored other products: two versions of the app would never stop.
- "Cooked" stores what the pot was shown with; `swaps` says otherwise, `{}` meaning the ordinary food.
- `ask.foods` and `Meal.without` hold the recipe's ids; `notFor`, `because` and `checkPack` what is in the pot.

Without a batch, the recipe page calls `swapsFor` for everyone; WP11's trial plan ("Cook with this") for its eaters.

**Inherited.** Avoiding yoghurt covers its version, by id and family; the selector shows one entry. Aliases: "laktosefreie Milch"; a word for two fat contents asks. Own recipes may name a version.

**Both versions in one week** are two foods in `allocate`: two rows, no exchange.

## 4. When it goes differently

- **Sold out.** Row menu: "Took the ordinary one". It says "Friday dinner is then not for A", adds the ordinary food and leaves the need open.
- **Cooking.** "Use the ordinary one" names the meals affected, then stores `swaps` together with "cooked". `validateWeek` reports `lactose` for each: swap that meal, or leave the food out if it is `plate`.
- **Cooked pots and kept portions.** `notFor` decides who may eat. Portions keep recipe and swaps (`HouseholdItem.madeOf`): "Not for A: ordinary yoghurt", never offered to that person, whenever the setting came. Typed notes say "contents unknown".
- **Own and scanned products.** Milk contained, in traces or unconfirmed: does not fit, until a tap "The pack says lactose-free".
- **Old app.** Step L4 raises `private.meta.min_client`; older apps get `upgrade` and keep their entries. A pot cooked there has no swaps and counts as ordinary.

## 5. Steps

| Step | Owner | Work |
|---|---|---|
| **L1,** one pull request after WP2, WP4 and WP5 merged unchanged, before the first real database | **WP4** | Below |
| L2 | WP7, WP8 | Hint `lactoseFree` (`fits` in `hints.ts` refuses words ending in "frei"). A version's entry needs it, the ordinary one refuses it. First estimate: ordinary non-offer price × 1.5 (assumed) |
| L3 | WP6, 11, 12, 15 | Notes, menu, kept portions, form and scan question |
| L4 | WP6 | After L1 and L3, in one release: `MILK_CHOICE` on, minimum raised |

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
