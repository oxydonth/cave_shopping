# WP3: Recipes

Goal: 85 recipes in our own words whose calories come only from their ingredients. Two people with clearly different calorie needs can eat from them for several weeks without boredom, also on busy evenings. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md). Scope: section 6 of [PLAN.md](../PLAN.md).

> **Persian is postponed** (owner, 2026-12-30). See the rule in [ARCHITECTURE.md](../ARCHITECTURE.md); it overrides what this plan says about Persian texts and readers.


## 1. Design decisions

| Decision | Reason |
|---|---|
| 40 German, 27 Persian, 10 breakfasts, 8 snacks. Every breakfast, lunch and dinner is a **whole meal**, with its rice, bread or salad | A person has one meal per slot, so a separate side dish could not be planned |
| One recipe serves both people; only the share differs | One pot, one shopping list. Breakfasts and snacks are made per person and close the remaining gap |
| 66 dinners of 550 to 850 kcal per standard serving | The range WP4 needs to portion for different targets |
| 16 dinners take 25 minutes or less in total, 26 take 30 or less, all usable as lunch and as dinner | Weekday time limits, and lunches on days without leftovers |
| 64 dinners also work as lunch the next day; 30 of them keep two days or more | A normal week: 7 dinners, about 4 of them cooked double for lunch, the other lunches quick |
| Few ingredients, used often: egg in 27 recipes, yoghurt, cucumber and tomato in 13 each, beef mince in 13, chicken or turkey in 11 | Whole packs get used up |
| 27 dinners without meat or fish; 5 of the Persian stews and rice dishes and the goulash use stewing beef; fish is frozen saithe or tinned tuna | Everyday cost. Beef replaces lamb; a step names lamb as the classic choice |
| Pork in 4 recipes, no alcohol in any. No recipe uses broth powder; roots, onion, tomato paste and herbs give the taste | One exclusion must not empty the pool (table below), and no label depends on a brand |
| 6 dinners of 25 to 30 minutes and 2 breakfasts contain neither dairy nor gluten and use only food that keeps 14 days or more without the freezer: `kichererbsen-ei-salat`, `bohneneintopf-weisse-bohnen`, `kartoffelgulasch-bohnen`, `weisskohl-moehren-reis`, `dal-adas`, `pamador`, `yeralma-yumurta`, `apfelreis-mandeln` | Late in the week, small freezer, common diets. How many weeks work is measured in [WP-4](WP-4.md), section 1 |
| Beans come from tins. Lentils and split peas are bought dry and need no soaking | Safe and quick on a weekday |

| Usable in that slot after excluding | pork | meat | fish | nuts | gluten | dairy | egg |
|---|---|---|---|---|---|---|---|
| Dinners | 62 | 32 | 61 | 64 | 30 | 25 | 36 |
| Lunches | 66 | 36 | 65 | 67 | 30 | 26 | 36 |
| Quick dinners, 25 min or less | 15 | 9 | 14 | 16 | 4 | 8 | 9 |
| Breakfasts | 12 | 12 | 12 | 8 | 4 | 4 | 6 |
| Snacks | 13 | 13 | 13 | 8 | 10 | 5 | 10 |

Counted from the labels in WP2's seeds. Frozen peas and frozen spinach count as dairy because no shelf check has confirmed them without it ([WP-2](WP-2.md), "Labels").

Minimums, checked by the tests (dinners / lunches / quick dinners / breakfasts / snacks): without pork 53/57/13/12/13, fish 52/56/12/12/13, nuts 55/58/15/8/8, gluten 26/26/4/4/10, dairy 18/19/2/4/5, egg 30/30/4/6/10. For dishes without meat no minimum is required.

**Marks for the food selector.** Each person can mark a food "never", "not raw" or "not cooked". That only works if every item says how it is eaten. 111 items are marked `raw` and 118 `plate`; 25 dishes have neither, because everything is cooked together. Side salads that the title does not name are served as small bowls of single foods, and each person mixes and dresses their own on the plate. A salad that is part of the dish, such as the slaw beside the schnitzel, is mixed and dressed as usual. The dish stays recognisable, and nobody has to pick anything out.

| One person's choice (invented examples) | Dinners that fit (of 66) | of these with something left off | Lunches (70) | Breakfasts (12) | Snacks (13) |
|---|---|---|---|---|---|
| Any one of the nine vegetables served raw: not raw | 64 to 66 | 0 to 8 | 68 to 70 | 12 | 12 or 13 |
| Any three of them: not raw | 63 to 66 | 0 to 15 | 67 to 70 | 12 | 11 to 13 |
| All nine: not raw | 63 | 18 | 67 | 12 | 11 |
| All nine, fresh herbs and lemon juice: not raw | 61 | 23 | 64 | 11 | 10 |
| Any three of the nine except onion: never | 41 to 65 | 0 to 14 | 45 to 69 | 11 or 12 | 11 to 13 |
| Celeriac: never | 63 | 0 | 67 | 12 | 13 |
| Yoghurt: not raw | 64 | 7 | 68 | 10 | 10 |
| Fresh herbs: never | 58 | 13 | 61 | 11 | 11 |
| Garlic: never | 34 | 0 | 38 | 12 | 13 |
| Onion: never | 14 | 3 | 17 | 11 | 13 |

The nine are the vegetables, herbs aside, that carry an **r** in section 3. A dish that goes without them loses at most 45 kcal per serving, and every dinner stays above 550.

**Persian dishes: what stays and what changes.** Kept: herbs fried slowly until dark, onion and turmeric as the base, tomato paste fried before liquid, soaked and steamed rice with a crust (tahdig), dried lime, barberry, saffron, kashk, long simmering. Changed: the amount of oil. Potato sticks, kuku and the aubergine for the stew go in the oven, brushed with weighed oil. The aubergine for mirza ghasemi is charred whole under the grill until the skin is black, then peeled, which gives the smoky taste without oil; everything else uses a wide non-stick pan and low heat. Less oil then rises to the top of a finished stew. The recipe says so and gives another sign, such as meat that falls apart.

**Oil is counted honestly:**
- All fat that touches the food is an item: pan, tray, tahdig, brushing and finishing.
- No deep frying, because absorbed oil cannot be known. Fat left in a pan or skimmed off still counts as eaten.
- The cook weighs the oil. Added oil and butter are at most 12 g per serving; up to 16 g needs a written reason in `expected.ts`. Walnuts, cheese and cream count as food.
- Tahdig holds much of the rice's oil, so it is divided in the same proportion as the rice.

## 2. Files and format

| Path in `src/data/recipes/` | Job |
|---|---|
| `german/<id>.ts`, `persian/<id>.ts`, `quick/<id>.ts` | One recipe per file: `export default { … } satisfies Recipe`. Authors never share a file. `quick` holds breakfasts and snacks; their `cuisine` is `german`, `persian` or `other` |
| `index.ts` | `export const recipes: ReadonlyMap<Id, Recipe>`, from `import.meta.glob([three literal patterns], { eager: true, import: 'default' })`, sorted by id. A duplicate id, or one that differs from its file name, throws |
| `check.ts` | The rules below, pure. Imports only types and WP4's `nutrition`, never `index.ts`, so the app can bundle it |
| `test/expected.ts` | The table in section 3 as data, plus `allowed: { [id]: { rule, reason }[] }`. Never bundled or shown |

Writing rules:
- `grams` are edible grams as bought, for two standard servings. Tins: drained weight. Frozen: frozen weight. Lemon: the whole edible part. Salt and spices are listed too, because they must be bought. Water is not an item.
- Foods with `pieceStep` come in whole steps at scale 1: one piece is WP2's `gramsPerPiece × edibleShare`. With WP2's values an egg is 55 g, a dried lime 5 g (15 g = 3 limes, 10 g = 2) and a roll 60 g.
- `group` names what is weighed on its own: `main`, `rice`, `side`. If a recipe has more than one, every item has one. Rice cooked with the rest stays in `main`.
- An ingredient appears once per recipe, in one state. If a dish needs it both fried and fresh, the fresh part is left out or replaced.
- Drafts keep bread marked `plate` at 36% of the kcal or less, so real values stay under the limit of 40%.
- 4 to 10 steps for lunch and dinner, 1 to 5 for breakfasts and snacks, each at most 300 characters. Steps give heat, time and the sign that it is done.
- Amounts of food appear only as `{ingredientId}` or `{ingredientId:0.5}`. They render as amount plus name, so sentences must read well that way, also after translation by WP14: "Fry {onion} until golden". Water is described ("two finger widths above the rice").
- `minutes.total` includes washing, chopping and simmering, but not marinating or soaking overnight; those go in `prepAhead`. Basmati for the layered rice dishes soaks for 30 minutes, and this **counts in `total`**, because it falls into the cooking evening; chopping can happen meanwhile. Estamboli polo and the plain rice beside stews are only rinsed or soak while the stew simmers. It must be honest, since the time limits rely on it.
- Own wording: the author writes from the table and general cooking knowledge, with no recipe page open. A fact may be looked up (oven heat, simmering time), then the page is closed and the step written from memory. No text, photo, story or unusual ingredient ratio is taken over. Each pull request states this.
- After release an id is never renamed or reused. A dish that proves bad gets `retired: true`; its file stays, so old plans still open.

### `raw` and `plate`

**`raw`: this food is not heated in this dish.** It is set for fruit, vegetables, fresh herbs, lemon juice, milk products, nuts, dried fruit and oats. It is never set for food that is already cooked, baked or preserved when bought (bread, tins, gherkins, jam, ham), nor for salt, spices, oil, vinegar, mustard and honey.

| Situation | Mark |
|---|---|
| Carrot sticks in their own bowl, radish beside a kebab, pepper on bread | `raw`, `plate` |
| Parsley or chives strewn on the finished plate; lemon wedges | `raw`, `plate` |
| Herbs or lemon juice that simmer in the sauce for a minute or more | none |
| Yoghurt beside rice; sour cream spooned onto soup | `raw`, `plate` |
| Yoghurt in a cold dressing; quark in a dip, and the chives that make it herb quark | `raw` only: cannot be taken out |
| Cabbage and carrot in a dressed slaw, cucumber in the potato salad; butter spread on bread | `raw` only |
| Frozen berries, boiled as in section 4 and spooned on top | `plate`, not `raw` |
| Lemon in a dressing that is already mixed | `raw` only |
| Marinade that is grilled with the meat; onion simmered in the potato-salad brine | none |
| Carrot or celeriac fried, roasted or stewed | no `raw`; `plate` only if it is cooked and served separately |
| Bread beside soup or stew; fried onions, fried barberries or oven chips put on top at the table; kashk simmered in its own small pan | `plate` |
| Bread under a topping and the ham on it, capers in caper sauce, bacon baked onto dough | no `plate`: the dish is built on it |

**`plate`: one portion can go without it and is still the same dish.** All of these must be true:
1. It never touches the shared pot, bowl or dressing. It is prepared apart, waits in its own bowl and goes on at the table.
2. A step says so and names it: "Put {cucumber} and {radish} in separate small bowls; everyone takes what they like."
3. The dish stays what its name says, for both people. A food named in the title is never `plate`, unless it follows "with". If the title uses a group word (herbs, vegetables, fruit), at least one of the group stays without `plate`.
4. It gives at most 40% of the serving's kcal.
5. The whole amount is `plate`. A part that is cooked in the dish rules it out. An ingredient has at most one `plate` row per dish; this also holds for own recipes (WP12), where a food may appear in two states.

`plate` items have no `group`, since they are not in a weighed pot: each portion's grams are shown directly. For leftovers they are packed apart, or cut fresh the next day. When in doubt the mark is left off: a dish that is not offered is a smaller mistake than a disliked food on the plate.

### Check rules

```ts
type RuleName = 'ids' | 'items' | 'title' | 'slots' | 'stepRefs' | 'typedAmount' | 'unusedItem' | 'stepShape' | 'groups' | 'pieces'
  | 'rawHeated' | 'rawMissing' | 'plateStep' | 'plateCore' | 'plateNamed' | 'plateTwice'
  | 'fatMissing' | 'fatHigh' | 'fatTooHigh' | 'dryBeans' | 'riceDays' | 'doneness' | 'eggSet' | 'proseFood' | 'cookEarly' | 'plateWeight' | 'extraField' | 'band' | 'table';
type Level = 'error' | 'warning';
interface Finding { recipeId: Id; rule: RuleName; level: Level; params: Record<string, string | number> }   // no sentences
interface Words { heat: string[]; mix: string[]; serve: string[]; fat: string[]; soak: string[]; boil: string[]; done: string[]; units: string[]; with: string[]; numbers: string[]; measures: string[]; sizes: string[]; negations: string[]; nots: string[]; runny: string[]; set: string[]; likeness: string[]; shapes: string[] }
interface Classes { canBeRaw: Set<Id>; seasoning: Set<Id>; fat: Set<Id>; rice: Set<Id>; dryBeans: Set<Id>; egg: Set<Id> }
interface RuleContext { ingredients: ReadonlyMap<Id, Ingredient>; words: Words; classes: Classes; expected?: Expected }
interface Rule { level: Level; run(recipe: Recipe, ctx: RuleContext): Omit<Finding, 'level'>[] }
export const RULES: Record<RuleName, Rule>;
export const WORDS_EN: Words;   export const CLASSES: Classes;
export function checkRecipe(recipe, ctx, opts?: { only?: RuleName[]; levels?: Partial<Record<RuleName, Level>> }): Finding[];
```

WP12 picks rules with `only`, changes levels with `levels`, passes its own word lists, and adds own ingredients to `classes`. `canBeRaw` starts with the foods named under "`raw`" below the aisles `produce`, `dairy` and `nuts`, plus oats. `seasoning` holds the aisle `spices` and saffron, dried lime, dried mint, dried fenugreek leaf. Raw meat, poultry, mince and fish need no class: WP2's `rawAnimal` marks them. Each rule has exactly one level. Without `expected`, `band` and `table` report nothing.

| Rule | Level | Reports |
|---|---|---|
| `ids`, `items`, `title`, `slots` | error | Unknown ingredient; no item, grams not above 0 or the same ingredient twice; no title in any language; no slot |
| `stepRefs` | error | `{…}` names a food that is not an item, or the parts of one food add up to more than 1 |
| `typedAmount` | error | A number followed by a word from `units`, or a number in digits or words followed by a measure or the name of a food. A cup of water in words is allowed. Minutes, °C, cm and "2 minutes" are fine |
| `unusedItem` | error | An item outside `seasoning` that no step names |
| `stepShape`, `groups` | error | Number or length of steps outside the rules above; only some of the items without `plate` have a `group`, or a `plate` item has one |
| `rawHeated` | error | A step that names a `raw` item contains a `heat` word (fry, boil, simmer, bake, grill …). Authors therefore give raw items their own step |
| `rawMissing` | error | An item from `canBeRaw` without `raw`, and no step that **names it** contains a `heat` word. A later step that heats something else does not count. If a sauce is stirred first and heated in the next step, the author names the item again there or lists the exception in `allowed` |
| `plateStep` | error | No step names a `plate` item together with a `serve` word (serve, bowl, plate, on top, at the table), or a step that names it has a `mix` word (stir in, fold in, toss, mix); or a sentence that names it, also in words, mixes it or spoons or stirs it into or over something else than a bowl |
| `plateCore` | error | A `plate` item gives more than 40% of the kcal, or every item is `plate` |
| `plateNamed` | error | A word of a `plate` item's English or German name stands in that title before "with" or "mit" (`words.with`). Group words are left to the reviewer |
| `plateTwice` | error | Two or more `plate` rows of the same ingredient in one dish. Built-in recipes already fail at `items`; the rule stands alone for WP12 |
| `pieces` | warning | Grams at scale 1 are not whole piece steps, 2% allowed |
| `fatMissing` | error | A `fat` word (oil, butter, fry, brush, grease …) in a step, but no fat item |
| `fatHigh` | warning | More than 12 g and at most 16 g of added fat per serving |
| `fatTooHigh` | error | More than 16 g |
| `dryBeans` | error | Dry beans without `soak` and `boil` words and `prepAhead` of at least 5 hours |
| `riceDays` | error | Cooked rice with `leftovers.days` over 1 |
| `doneness`, `cookEarly` | error | A `rawAnimal` item and no `done` word (no pink, juice runs clear, flakes, falls apart, as hot inside as outside), or a sign that is taken back ("no need to wait until …"); `cookEarly` false although a `rawAnimal` item outside the aisle `frozen` keeps 2 days or less |
| `eggSet` | warning | An egg is called runny, soft-boiled or still liquid, waiting until it is set is called needless, or a sentence boils it for under 8 minutes, in digits or words. A built-in recipe fails its test; an own recipe (WP12) only warns |
| `proseFood` | warning | A step speaks of a food of the list that is not among the items |
| `plateWeight` | warning | Cooked weight per serving above 760 g (lunch, dinner), 440 g (breakfast) or 320 g (snack), since WP4 caps plates at 850, 600 and 400 g |
| `extraField` | error | Any field that is not in `Recipe`, such as typed calories |
| `band`, `table` | error | Calculated kcal outside the band; titles, slots, minutes, leftovers, labels or marks differ from `expected` |

For built-in recipes every warning, and every exception to `rawMissing`, must be listed in `allowed` with a reason, otherwise the test fails. No other error can be allowed.

## 3. The recipes

Slots: B breakfast, L lunch, D dinner, S snack. Draft grams: for two servings, the starting point for the authors. Band: calculated kcal per standard serving. Min: active/total. Keeps: days, `f` = can be frozen. Marks: **r** = `raw`, **p** = `plate`, **rp** = both. Labels: P pork (always with M), M meat, F fish, N nuts, G gluten, L any dairy, E egg.

The bands come from the draft grams and rounded food values, ±8%, dinners held within 550 to 850. If BLS values move a recipe out of its band, the author changes the grams of starch, protein or fat; changing the band needs the reviewer's agreement. Order: 31 German, 27 Persian (from `ghormeh-sabzi`), 10 breakfasts (from `overnight-oats-beeren`), 8 snacks (from `mast-o-khiar`).

| Id | English · German · Persian · Latin | Slots | Draft grams | Band | Min | Keeps | Labels |
|---|---|---|---|---|---|---|---|
| `linseneintopf` | Lentil stew with root vegetables · Linseneintopf | DL | potato-waxy 250, carrot 150, brown-lentils-dry 140, leek 100, mixed-rye-bread 100 **p**, celeriac 80, onion 80, rapeseed-oil 20, tomato-paste 20, wine-vinegar 20, mustard 10, salt 6, marjoram 1, black-pepper 0.5, bay-leaf 0.5 | 560–660 | 20/50 | 3f | GL |
| `kartoffelsuppe` | Potato soup with egg · Kartoffelsuppe mit Ei | DL | potato-floury 500, carrot 150, celeriac 120, leek 120, mixed-rye-bread 120 **p**, egg 110 **p**, onion 80, sour-cream 60 **rp**, butter 18, chives 10 **rp**, salt 6, marjoram 1, black-pepper 0.5, nutmeg 0.3 | 550–640 | 20/45 | 3 | EGL |
| `kuerbissuppe` | Pumpkin soup with seeds · Kürbissuppe | DL | hokkaido-squash 600, potato-floury 200, white-beans-can 150, mixed-rye-bread 120 **p**, onion 80, sour-cream 60 **rp**, pumpkin-seeds 30 **p**, rapeseed-oil 20, salt 3, black-pepper 0.5 | 620–730 | 15/40 | 3f | GL |
| `wirsingpfanne-hack` | Savoy cabbage and mince pan · Wirsingpfanne mit Hackfleisch | DL | savoy-cabbage 450, potato-waxy 420, beef-mince 250, onion 100, sour-cream 80, rapeseed-oil 12, mustard 10, salt 3, caraway 1, black-pepper 0.5 | 570–670 | 25/45 | 2f | LM |
| `frikadellen-kohlrabi` | Meat patties, creamed kohlrabi, potatoes · Frikadellen mit Rahmkohlrabi | DL | potato-waxy 420, kohlrabi 350, beef-mince 260, milk-1-5 120, onion 70, egg 55, breadcrumbs 25, rapeseed-oil 15, mustard 10, wheat-flour 10, butter 10, parsley 10 **rp**, salt 4, black-pepper 0.5, nutmeg 0.3 | 670–790 | 35/50 | 2f | EGLM |
| `koenigsberger-klopse` | Meatballs in caper sauce, potatoes · Königsberger Klopse | DL | potato-waxy 500, beef-mince 260, milk-1-5 200, carrot 200, onion 80, egg 55, capers 30, breadcrumbs 25, butter 20, wheat-flour 20, lemon 15, salt 3, black-pepper 0.5, bay-leaf 0.5 | 700–820 | 35/55 | 2f | EGLM |
| `gefuellte-paprika` | Stuffed peppers with rice · Gefüllte Paprika | DL | bell-pepper 400, chopped-tomatoes 300, beef-mince 220, parboiled-rice 120, onion 100, yoghurt-3-5 100 **rp**, tomato-paste 20, rapeseed-oil 12, garlic 5, salt 4, sweet-paprika 3, black-pepper 0.5 | 600–710 | 25/70 | 1f | LM |
| `rindergulasch` | Beef goulash with noodles · Rindergulasch mit Nudeln | DL | beef-stewing 300, onion 300, bell-pepper 200, short-pasta 150, tomato-paste 30, rapeseed-oil 18, sweet-paprika 8, salt 3, caraway 1, black-pepper 0.5 | 610–710 | 30/160 | 3f | GM |
| `senfeier` | Eggs in mustard sauce, potatoes · Senfeier | DL | potato-waxy 550, milk-1-5 300, egg 220, lettuce 120 **rp**, mustard 35, butter 20, cornstarch 15, lemon 10 **r**, rapeseed-oil 8, wine-vinegar 10, salt 4, black-pepper 0.5 | 550–630 | 25/30 | 1 | EL |
| `spinat-ei-kartoffeln` | Creamed spinach, eggs, potatoes · Rahmspinat mit Ei und Kartoffeln | DL | potato-waxy 580, spinach-frozen 400, egg 220, milk-1-5 100, onion 60, rapeseed-oil 14, butter 12, cornstarch 8, salt 4, black-pepper 0.5, nutmeg 0.3 | 550–610 | 25/30 | 1 | EL |
| `pellkartoffeln-quark` | Potatoes with herb quark · Pellkartoffeln mit Kräuterquark | DL | potato-waxy 720, quark-low-fat 500 **r**, cucumber 100 **rp**, yoghurt-3-5 50 **r**, radish 50 **rp**, onion 40 **rp**, rapeseed-oil 24, chives 20 **r**, salt 4, black-pepper 0.5 | 550–620 | 15/40 | 1 | L |
| `kaesespaetzle` | Cheese spaetzle with onions and salad · Käsespätzle mit Salat | DL | spaetzle-fresh 350, onion 250 **p**, lettuce 150 **rp**, cucumber 150 **rp**, emmental 100, butter 15, wine-vinegar 15, rapeseed-oil 10, chives 10 **rp**, salt 3, black-pepper 0.5 | 660–780 | 25/25 | 2 | EGL |
| `nudelauflauf-gemuese` | Vegetable pasta bake · Nudelauflauf mit Gemüse | DL | chopped-tomatoes 300, courgette 250, bell-pepper 200, short-pasta 160, milk-1-5 100, onion 80, emmental 70, egg 55, rapeseed-oil 10, garlic 5, salt 4, black-pepper 0.5 | 580–680 | 20/55 | 3f | EGL |
| `seelachs-dillsosse` | Saithe in dill sauce, potatoes · Seelachs in Dillsoße | DL | potato-waxy 620, saithe-frozen 390, milk-1-5 200, carrot 150, butter 22, dill 20, cornstarch 10, lemon 15, mustard 10, salt 4, black-pepper 0.5 | 550–610 | 20/35 | 1 | FL |
| `ofenfisch-kartoffelsalat` | Crumbed oven fish, potato-cucumber salad · Ofenfisch mit Kartoffel-Gurken-Salat | DL | potato-waxy 560, saithe-frozen 350, cucumber 250 **r**, egg 55, breadcrumbs 50, onion 50, rapeseed-oil 28, wine-vinegar 25, mustard 10, dill 10 **rp**, salt 3, black-pepper 0.5 | 580–680 | 25/45 | 1 | EFGL |
| `huehnerfrikassee` | Chicken fricassee with rice · Hühnerfrikassee mit Reis | DL | chicken-breast 300, mushrooms 200, peas-frozen 150, carrot 150, milk-1-5 150, parboiled-rice 140, butter 22, wheat-flour 22, lemon 15, salt 3, black-pepper 0.5 | 620–730 | 25/45 | 1f | GLM |
| `ofenhaehnchen-wurzelgemuese` | Tray chicken with root vegetables · Hähnchen vom Blech mit Wurzelgemüse | DL | potato-waxy 520, chicken-thigh 350, carrot 200, celeriac 150, onion 150, rapeseed-oil 22, sweet-paprika 4, salt 4, marjoram 1, black-pepper 0.5 | 580–680 | 15/60 | 2 | M |
| `putengeschnetzeltes` | Turkey strips in mushroom sauce, noodles · Putengeschnetzeltes mit Nudeln | DL | turkey-breast 300, mushrooms 300, short-pasta 160, onion 100, sour-cream 100, rapeseed-oil 15, mustard 10, parsley 10 **rp**, cornstarch 8, salt 4, black-pepper 0.5 | 590–690 | 25/25 | 2f | GLM |
| `haehnchenschnitzel-krautsalat` | Oven chicken schnitzel, slaw, potatoes · Hähnchenschnitzel mit Krautsalat | DL | potato-waxy 400, white-cabbage 350 **r**, chicken-breast 300, carrot 100 **r**, egg 55, breadcrumbs 50, rapeseed-oil 30, wine-vinegar 25, wheat-flour 20, sugar 6, salt 4, caraway 1, black-pepper 0.5 | 630–740 | 30/45 | 2f | EGLM |
| `gruenkohl-kassler` | Kale with smoked pork · Grünkohl mit Kassler | DL | potato-waxy 450, kale-frozen 450, kassler 280, onion 120, mustard 20 **p**, rapeseed-oil 18, rolled-oats 15, salt 1, black-pepper 0.5 | 550–650 | 15/60 | 3f | GLMP |
| `flammkuchen` | Tarte flambée with bacon and salad · Flammkuchen mit Salat | DL | wheat-flour 200, onion 150, lettuce 150 **rp**, sour-cream 120, quark-low-fat 100, bacon 60, rapeseed-oil 24, wine-vinegar 15, chives 10 **rp**, salt 4, black-pepper 0.5 | 620–730 | 25/40 | 1 | GLMP |
| `bauernfruehstueck` | Farmhouse potato omelette with ham · Bauernfrühstück | DL | potato-waxy 600, egg 220, tomato 200 **rp**, gherkins 120 **p**, onion 100, ham-cooked 80, milk-1-5 40, rapeseed-oil 24, chives 10 **rp**, salt 3, black-pepper 0.5 | 550–630 | 25/30 | 1 | EGLMP |
| `strammer-max` | Rye bread with ham and fried egg · Strammer Max | DL | mixed-rye-bread 240, egg 220, tomato 200 **rp**, ham-cooked 120, gherkins 120 **p**, butter 15 **r**, rapeseed-oil 8, chives 5 **rp**, salt 1, black-pepper 0.5 | 580–680 | 15/15 | 0 | EGLMP |
| `thunfisch-bohnen-salat` | Tuna and white bean salad with bread · Thunfisch-Bohnen-Salat mit Brot | DL | white-beans-can 240, tuna-can 220, bell-pepper 200 **rp**, mixed-rye-bread 160 **p**, onion 60 **rp**, gherkins 60 **p**, rapeseed-oil 25, wine-vinegar 20, parsley 15 **rp**, mustard 8, salt 2, black-pepper 0.5 | 550–640 | 15/15 | 1 | FGL |
| `nudelsalat-erbsen-ei` | Pasta salad with peas and egg · Nudelsalat mit Erbsen und Ei | DL | peas-frozen 200, short-pasta 170, egg 165 **p**, yoghurt-3-5 150 **r**, carrot 100, gherkins 100 **p**, mustard 15, rapeseed-oil 15, wine-vinegar 10, chives 10 **rp**, salt 4, black-pepper 0.5 | 600–700 | 20/25 | 2 | EGL |
| `bratkartoffeln-spiegelei` | Fried potatoes with fried egg and gherkins · Bratkartoffeln mit Spiegelei und Gewürzgurken | DL | potato-waxy 750, egg 220 **p**, gherkins 150 **p**, onion 120, rapeseed-oil 28, salt 4, marjoram 1, caraway 1, black-pepper 0.5 | 560–650 | 35/45 | 1 | E |
| `bohneneintopf-weisse-bohnen` | White bean and potato stew · Weiße-Bohnen-Eintopf mit Kartoffeln | DL | potato-waxy 400, white-beans-can 480, carrot 200, onion 120, rapeseed-oil 16, tomato-paste 20, wine-vinegar 15, garlic 5, salt 5, marjoram 1, black-pepper 0.5, bay-leaf 0.5 | 550–640 | 15/30 | 3f |  |
| `kartoffelgulasch-bohnen` | Potato goulash with kidney beans · Kartoffelgulasch mit Kidneybohnen | DL | potato-waxy 500, kidney-beans-can 510, onion 250, tomato-paste 40, rapeseed-oil 16, wine-vinegar 10, garlic 8, sweet-paprika 8, salt 5, caraway 1, marjoram 1, black-pepper 0.5 | 600–700 | 15/30 | 3f |  |
| `weisskohl-moehren-reis` | Cabbage and carrot rice with fried egg · Weißkohl-Möhren-Reis mit Spiegelei | DL | white-cabbage 350, egg 220 **p**, carrot 150, parboiled-rice 140, onion 100, rapeseed-oil 24, salt 5, sweet-paprika 2, caraway 1, black-pepper 0.5 | 550–650 | 20/30 | 1 | E |
| `thunfisch-tomaten-nudeln` | Pasta with tuna and tomato sauce · Nudeln mit Thunfisch-Tomatensoße | DL | chopped-tomatoes 400, tuna-can 200, short-pasta 180, carrot 100, onion 80, tomato-paste 20, rapeseed-oil 20, garlic 8, salt 4, oregano 1, black-pepper 0.5 | 560–660 | 15/25 | 2f | FG |
| `haehnchen-paprika-reis` | Chicken and pepper rice pan · Reispfanne mit Hähnchen und Paprika | DL | chicken-breast 300, bell-pepper 300, chopped-tomatoes 200, parboiled-rice 140, onion 100, rapeseed-oil 20, garlic 8, salt 4, sweet-paprika 4, black-pepper 0.5 | 540–640 | 20/35 | 1f | M |
| `nudeln-bohnen-tomatensosse` | Pasta with white beans in tomato sauce · Nudeln mit weißen Bohnen in Tomatensoße | DL | chopped-tomatoes 400, white-beans-can 240, short-pasta 160, onion 80, tomato-paste 20, rapeseed-oil 20, garlic 8, salt 4, oregano 1, black-pepper 0.5 | 510–600 | 15/25 | 2f | G |
| `kichererbsen-paprika-pfanne` | Chickpea and pepper pan with bread · Kichererbsen-Paprika-Pfanne mit Brot | DL | chickpeas-can 400, bell-pepper 300, chopped-tomatoes 200, wholemeal-bread 160 **p**, onion 100, rapeseed-oil 20, garlic 8, salt 4, sweet-paprika 4, cumin 2, black-pepper 0.5 | 560–650 | 20/25 | 2f | G |
| `nudeln-hacksosse` | Pasta with mince and tomato sauce · Nudeln mit Hackfleisch-Tomatensoße | DL | chopped-tomatoes 400, beef-mince 220, short-pasta 160, carrot 100, onion 80, tomato-paste 20, rapeseed-oil 12, garlic 8, salt 4, oregano 1, black-pepper 0.5 | 610–710 | 20/25 | 2f | GM |
| `nudeln-haehnchen-paprika-rahm` | Pasta with chicken and peppers in cream sauce · Nudeln mit Hähnchen und Paprika in Rahmsoße | DL | chicken-breast 250, bell-pepper 250, short-pasta 160, sour-cream 100, onion 80, tomato-paste 15, rapeseed-oil 14, salt 4, sweet-paprika 4, black-pepper 0.5 | 560–650 | 20/25 | 2f | GLM |
| `kichererbsen-ei-salat` | Chickpea salad with egg and gherkins · Kichererbsensalat mit Ei und Gewürzgurken | DL | chickpeas-can 400, egg 220 **p**, carrot 150 **r**, gherkins 100 **p**, onion 60, rapeseed-oil 24, wine-vinegar 20, mustard 10, salt 3, black-pepper 0.5 | 510–610 | 15/25 | 2 | E |
| `spaghetti-hackbaellchen` | Spaghetti with meatballs in tomato sauce · Spaghetti mit Hackbällchen in Tomatensoße | DL | chopped-tomatoes 400, beef-mince 200, spaghetti 160, onion 80, milk-1-5 40, breadcrumbs 20, tomato-paste 20, parmesan 16 **rp**, rapeseed-oil 12, garlic 8, salt 4, oregano 1, black-pepper 0.5 | 650–760 | 25/40 | 2f | EGLM |
| `haehnchen-brokkoli-reis` | Rice with chicken, broccoli and carrots · Reis mit Hähnchen, Brokkoli und Möhren | DL | chicken-breast 280, broccoli 300, parboiled-rice 150, carrot 150, onion 80, rapeseed-oil 20, salt 4, turmeric 2, black-pepper 0.5 | 560–670 | 20/25 | 1f | M |
| `hack-paprika-reis` | Mince and pepper rice pan · Reispfanne mit Hackfleisch und Paprika | DL | bell-pepper 300, beef-mince 220, chopped-tomatoes 200, parboiled-rice 140, onion 80, tomato-paste 15, rapeseed-oil 10, garlic 6, salt 4, sweet-paprika 4, black-pepper 0.5 | 580–690 | 20/25 | 1f | M |
| `kichererbsen-spinat-eier` | Chickpea and spinach pan with eggs · Kichererbsen-Spinat-Pfanne mit Ei | DL | chickpeas-can 400, spinach 300, egg 220, chopped-tomatoes 200, onion 80, rapeseed-oil 24, garlic 8, salt 4, cumin 2, black-pepper 0.5 | 550–660 | 20/25 | 1 | E |
| `ghormeh-sabzi` | Herb stew with beef and beans, rice · Kräuter-Rindfleisch-Schmortopf mit Reis · قورمه‌سبزی · Ghormeh Sabzi | DL | beef-stewing 220, onion 150, basmati-rice 130, kidney-beans-can 120, parsley 120, leek 120, spinach-frozen 100, coriander-leaf 60, rapeseed-oil 28, dried-lime 15, garlic 8, dried-fenugreek-leaf 4, salt 4, turmeric 1.5, black-pepper 0.5 | 630–740 | 40/180 | 1f | LM |
| `khoresh-gheymeh` | Split pea and beef stew with oven chips and rice · Rindfleisch-Schälerbsen-Schmortopf mit Reis · خورش قیمه · Khoresh-e Gheymeh | DL | potato-waxy 250 **p**, beef-stewing 200, onion 150, basmati-rice 130, yellow-split-peas-dry 60, tomato-paste 40, rapeseed-oil 26, dried-lime 10, garlic 8, salt 4, turmeric 1.5, cinnamon 1, black-pepper 0.5, saffron 0.1 | 670–790 | 30/150 | 1f | M |
| `fesenjan` | Chicken in walnut and pomegranate sauce, rice · Hähnchen in Walnuss-Granatapfel-Soße · فسنجان · Fesenjan | DL | chicken-thigh 250, onion 150, basmati-rice 120, walnuts 80, pomegranate-molasses 50, rapeseed-oil 10, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5, saffron 0.1 | 750–850 | 25/120 | 1f | MN |
| `zereshk-polo-ba-morgh` | Barberry rice with chicken · Berberitzenreis mit Hähnchen · زرشک‌پلو با مرغ · Zereshk Polo ba Morgh | DL | chicken-thigh 300, basmati-rice 150, cucumber 150 **rp**, onion 150, rapeseed-oil 26, tomato-paste 25, barberries 20, garlic 8, sugar 6, salt 4, turmeric 1.5, black-pepper 0.5, saffron 0.2 | 630–740 | 35/90 | 1f | M |
| `adas-polo` | Lentil rice with raisins and mince · Linsenreis mit Rosinen und Hackfleisch · عدس‌پلو · Adas Polo | DL | yoghurt-3-5 200 **rp**, onion 150, basmati-rice 130, beef-mince 120, brown-lentils-dry 70, raisins 30 **p**, rapeseed-oil 18, garlic 8, salt 4, turmeric 1.5, cinnamon 1, black-pepper 0.5, saffron 0.1 | 640–750 | 25/90 | 1f | LM |
| `loobia-polo` | Green bean rice with mince · Grüne-Bohnen-Reis mit Hackfleisch · لوبیاپلو · Loobia Polo | DL | green-beans-frozen 300, beef-mince 180, onion 150, basmati-rice 140, tomato 100 **rp**, cucumber 100 **rp**, tomato-paste 40, rapeseed-oil 24, lemon 10 **rp**, garlic 8, salt 4, turmeric 1.5, cinnamon 1, black-pepper 0.5 | 610–710 | 30/90 | 1f |LM |
| `baghali-polo-ba-gusht` | Dill and broad bean rice with beef · Dill-Bohnen-Reis mit Rindfleisch · باقالی‌پلو با گوشت · Baghali Polo ba Gusht | DL | beef-stewing 240, broad-beans-frozen 200, basmati-rice 150, yoghurt-3-5 150 **rp**, onion 150, dill 50, rapeseed-oil 22, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5, saffron 0.1 | 640–750 | 30/150 | 1f | LM |
| `sabzi-polo-ba-mahi` | Herb rice with fish · Kräuterreis mit Fisch · سبزی‌پلو با ماهی · Sabzi Polo ba Mahi | DL | saithe-frozen 350, basmati-rice 150, parsley 50, coriander-leaf 40, dill 30, chives 30, rapeseed-oil 28, lemon 20 **rp**, wheat-flour 12, garlic 8, salt 4, turmeric 1.5, saffron 0.1 | 550–620 | 35/85 | 1 | FG |
| `kalam-polo` | Cabbage rice with small meatballs · Weißkohlreis mit Hackbällchen · کلم‌پلو · Kalam Polo | DL | white-cabbage 300, beef-mince 200, cucumber 150 **rp**, onion 150, basmati-rice 140, tomato 100 **rp**, dill 20, parsley 20, rapeseed-oil 20, lemon 15 **rp**, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5 | 600–700 | 35/90 | 1f | M |
| `estamboli-polo` | Tomato rice with potato and mince · Tomatenreis mit Kartoffeln und Hack · استانبولی پلو · Estamboli Polo | DL | chopped-tomatoes 300, potato-waxy 250, onion 150, basmati-rice 140, beef-mince 140, cucumber 100 **rp**, tomato-paste 20, rapeseed-oil 20, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5 | 600–710 | 25/60 | 1f | M |
| `tahchin-morgh` | Baked saffron rice cake with chicken · Safranreiskuchen mit Hähnchen · ته‌چین مرغ · Tahchin-e Morgh | DL | chicken-breast 250, yoghurt-3-5 180, basmati-rice 150, cucumber 150 **rp**, onion 150, egg 110, tomato 100 **rp**, rapeseed-oil 22, barberries 12 **p**, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5, saffron 0.3 | 640–750 | 35/120 | 1f | ELM |
| `khoresh-bademjan` | Aubergine and beef stew, rice · Auberginen-Rindfleisch-Schmortopf · خورش بادمجان · Khoresh-e Bademjan | DL | aubergine 400, beef-stewing 220, chopped-tomatoes 200, onion 150, basmati-rice 130, rapeseed-oil 32, tomato-paste 30, lemon 20, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5 | 590–690 | 30/150 | 1f | M |
| `ash-reshteh` | Noodle, bean and herb soup · Nudelsuppe mit Bohnen und Kräutern · آش رشته · Ash-e Reshteh | DL | spinach-frozen 250, chickpeas-can 150, onion 150, kidney-beans-can 120, leek 100, reshteh 90, kashk 80 **p**, parsley 60, brown-lentils-dry 50, coriander-leaf 40, rapeseed-oil 24, garlic 8, salt 4, dried-mint 3, turmeric 1.5, black-pepper 0.5 | 590–690 | 35/90 | 2 | EGL |
| `adasi` | Lentil pot with cumin, flatbread · Persischer Linsentopf · عدسی · Adasi | BL | brown-lentils-dry 130, potato-floury 120, onion 120, flatbread 120 **p**, tomato-paste 15, lemon 15 **rp**, rapeseed-oil 14, salt 4, cumin 2, turmeric 1.5 | 470–550 | 10/45 | 3f | EGL |
| `khorak-e-loobia` | Bean stew with mushrooms, flatbread · Bohnentopf mit Champignons und Fladenbrot · خوراک لوبیا · Khorak-e Loobia | DL | kidney-beans-can 500, mushrooms 200, flatbread 150 **p**, onion 150, tomato-paste 40, rapeseed-oil 20, lemon 20 **rp**, garlic 8, salt 4, turmeric 1.5, cinnamon 0.5, black-pepper 0.5 | 580–680 | 20/30 | 3f | EGL |
| `abgoosht` | Beef, chickpea and potato broth with bread · Rindfleisch-Kichererbsen-Topf mit Fladenbrot · آبگوشت · Abgoosht | DL | potato-floury 250, beef-stewing 240, chickpeas-can 150, tomato 150, onion 150, white-beans-can 120, flatbread 120 **p**, radish 80 **rp**, tomato-paste 20, mint 10 **rp**, dried-lime 10, garlic 8, rapeseed-oil 5, salt 4, turmeric 1.5, black-pepper 0.5 | 620–730 | 20/160 | 2f | EGLM |
| `joojeh-kabab` | Saffron chicken skewers with rice and grilled tomato · Safran-Hähnchenspieße mit Reis · جوجه‌کباب · Joojeh Kabab | DL | chicken-breast 350, tomato 250 **p**, basmati-rice 150, onion 150, rapeseed-oil 26, lemon 25, garlic 8, salt 4, saffron 0.2 | 570–670 | 25/75 | 1f | M |
| `kotlet` | Potato and beef patties with bread and salad · Kartoffel-Hackfleisch-Frikadellen · کتلت · Kotlet | DL | potato-floury 280, beef-mince 220, tomato 200 **rp**, flatbread 120 **p**, gherkins 100 **p**, onion 80, egg 55, rapeseed-oil 24, parsley 15 **rp**, salt 4, turmeric 1.5, black-pepper 0.5 | 640–750 | 35/50 | 2f | EGLM |
| `kabab-tabei` | Pan kebab with tomatoes, flatbread · Pfannenkebab mit Tomaten und Fladenbrot · کباب تابه‌ای · Kabab Tabei | DL | tomato 350, beef-mince 280, flatbread 160 **p**, onion 100, radish 80 **rp**, parsley 15 **rp**, rapeseed-oil 10, salt 4, turmeric 1.5, black-pepper 0.5 | 580–680 | 20/25 | 1 | EGLM |
| `kuku-sabzi` | Baked herb omelette with walnuts and flatbread · Kräuter-Omelett aus dem Ofen · کوکو سبزی · Kuku Sabzi | DL | egg 275, yoghurt-3-5 150 **rp**, flatbread 120 **p**, parsley 80, radish 80 **rp**, coriander-leaf 50, dill 40, chives 40, rapeseed-oil 22, walnuts 20, barberries 12, wheat-flour 10, salt 4, baking-powder 3, turmeric 1.5 | 600–710 | 25/50 | 2f | EGLN |
| `kuku-sibzamini` | Potato and egg cakes with salad · Kartoffel-Ei-Küchlein mit Salat · کوکو سیب‌زمینی · Kuku Sibzamini | DL | potato-floury 450, tomato 200 **rp**, egg 165, cucumber 150 **rp**, yoghurt-3-5 150 **rp**, flatbread 100 **p**, onion 80, rapeseed-oil 26, salt 4, turmeric 1.5, saffron 0.1 | 580–680 | 25/50 | 2f | EGL |
| `mirza-ghasemi` | Smoky aubergine with garlic, egg and flatbread · Auberginen mit Knoblauch und Ei · میرزاقاسمی · Mirza Ghasemi | DL | aubergine 600, tomato 250, egg 165, flatbread 150 **p**, yoghurt-3-5 100 **rp**, rapeseed-oil 26, garlic 25, tomato-paste 15, salt 4, turmeric 1.5, black-pepper 0.5 | 550–620 | 20/60 | 2 | EGL |
| `nargesi-esfenaj` | Spinach with fried onion, eggs and flatbread · Spinat mit Zwiebeln und Eiern · نرگسی اسفناج · Nargesi Esfenaj | DL | spinach-frozen 450, egg 220, onion 200, yoghurt-3-5 150 **rp**, flatbread 150 **p**, rapeseed-oil 20, garlic 8, salt 4, turmeric 1.5, black-pepper 0.5 | 550–620 | 20/30 | 1 | EGL |
| `omlet-gojeh-farangi` | Tomato omelette, flatbread · Tomatenomelett mit Fladenbrot · املت گوجه‌فرنگی · Omlet-e Gojeh Farangi | BLD | tomato 400, egg 220, flatbread 220, radish 60 **rp**, tomato-paste 20, rapeseed-oil 20, salt 3, turmeric 0.5 | 550–640 | 20/20 | 0 | EGL |
| `eshkeneh` | Onion, fenugreek and egg soup with bread · Zwiebel-Eier-Suppe mit Brot · اشکنه · Eshkeneh | DL | onion 300, potato-waxy 300, egg 220, flatbread 160 **p**, rapeseed-oil 24, wheat-flour 15, lemon 15 **rp**, salt 4, dried-fenugreek-leaf 3, turmeric 1.5, black-pepper 0.5 | 610–720 | 20/35 | 1 | EGL |
| `dal-adas` | Red lentil and potato stew with rice · Rote-Linsen-Kartoffel-Topf mit Reis · دال عدس · Dal Adas | DL | potato-waxy 200, onion 150, red-lentils-dry 130, basmati-rice 110, tomato-paste 30, rapeseed-oil 22, lemon 20, garlic 8, salt 4, turmeric 1.5, cumin 1, black-pepper 0.5 | 580–680 | 15/30 | 1f |  |
| `pamador` | Tomato and garlic stew with eggs, rice · Tomaten-Knoblauch-Topf mit Eiern und Reis · پامادور · Pamador | DL | chopped-tomatoes 500, egg 220, basmati-rice 140, rapeseed-oil 22, garlic 20, tomato-paste 20, salt 4, turmeric 1.5, black-pepper 0.5 | 550–620 | 15/30 | 1 | E |
| `overnight-oats-beeren` | Overnight oats with berries · Overnight Oats mit Beeren | BS | yoghurt-3-5 250 **r**, berries-frozen 200 **p**, milk-1-5 150 **r**, rolled-oats 110 **r**, pumpkin-seeds 20 **rp**, honey 15 | 410–480 | 10/10 | 2 | GL |
| `quark-obst-kerne` | Quark with fruit and seeds · Quark mit Obst und Kernen | BS | quark-low-fat 400 **r**, berries-frozen 200 **p**, banana 160 **rp**, milk-1-5 60 **r**, pumpkin-seeds 40 **rp**, honey 10 | 370–430 | 15/15 | 1 | L |
| `brot-kaese-paprika` | Wholegrain bread with cheese · Vollkornbrot mit Käse und Paprika | BLS | bell-pepper 300 **rp**, wholemeal-bread 220, gouda 80 **r**, quark-low-fat 80 **r** | 410–480 | 5/5 | 0 | EGL |
| `nan-panir-sabzi` | Flatbread with white cheese and herbs · Fladenbrot mit Salzlakenkäse und Kräutern · نان و پنیر و سبزی · Nan-o Panir-o Sabzi | BLS | cucumber 200 **rp**, flatbread 160, tomato 150 **rp**, feta 100 **r**, radish 60 **rp**, walnuts 20 **rp**, mint 10 **rp**, parsley 10 **r** | 420–490 | 5/5 | 0 | EGLN |
| `haferbrei-apfel-walnuss` | Porridge with apple and walnuts · Haferbrei mit Apfel und Walnüssen | B | oat-drink 400, apple 250 **rp**, rolled-oats 115, walnuts 25 **rp**, honey 10, cinnamon 1 | 430–500 | 10/10 | 0 | GN |
| `brot-ei-gurke` | Wholegrain bread with egg · Vollkornbrot mit Ei und Gurke | BL | wholemeal-bread 240, egg 220, cucumber 200 **rp**, mustard 10 **p**, chives 5 **rp**, salt 1, black-pepper 0.3 | 390–460 | 10/20 | 0 | EG |
| `broetchen-quark-marmelade` | Rolls with quark and jam · Brötchen mit Quark und Marmelade | B | quark-low-fat 300 **r**, apple 200 **rp**, wheat-roll 180, jam 50 **p** | 420–500 | 5/5 | 0 | GL |
| `joghurt-banane-mandeln` | Yoghurt with banana and almonds · Joghurt mit Banane und Mandeln | BS | yoghurt-3-5 500 **r**, banana 240 **rp**, almonds 40 **rp**, honey 10 | 380–440 | 5/5 | 0 | LN |
| `yeralma-yumurta` | Boiled potatoes and eggs with dried mint · Gekochte Kartoffeln und Eier mit getrockneter Minze · یرآلما یومورتا · Yeralma Yumurta | B | potato-waxy 450, egg 220, rapeseed-oil 14, salt 3, dried-mint 1, black-pepper 0.3 | 350–410 | 10/30 | 1 | E |
| `apfelreis-mandeln` | Apple rice with almonds · Apfelreis mit Mandeln | B | apple 300, round-rice 110, almonds 40 **rp**, raisins 20, honey 10, lemon 10, cinnamon 1, salt 0.5 | 410–480 | 10/30 | 1 | N |
| `mast-o-khiar` | Yoghurt with cucumber and mint · Joghurt mit Gurke und Minze · ماست و خیار · Mast-o Khiar | S | yoghurt-3-5 360 **r**, cucumber 140 **r**, raisins 30 **rp**, dried-mint 1, salt 1 | 160–190 | 5/5 | 1 | L |
| `khorma-gerdu` | Dates with walnuts · Datteln mit Walnüssen · خرما و گردو · Khorma-o Gerdu | S | dates 95 **r**, walnuts 30 **r** | 220–260 | 3/3 | 0 | N |
| `gemuesesticks-kraeuterquark` | Vegetable sticks with herb quark · Gemüsesticks mit Kräuterquark | S | quark-low-fat 250 **r**, carrot 150 **r**, kohlrabi 100 **rp**, bell-pepper 80 **rp**, chives 10 **r**, rapeseed-oil 10, salt 1 | 170–200 | 10/10 | 1 | L |
| `obst-nuesse` | Fruit with almonds · Obst mit Mandeln | S | apple 250 **r**, orange 200 **rp**, almonds 30 **r** | 190–220 | 3/3 | 0 | N |
| `apfel-erdnussmus` | Apple with peanut butter · Apfel mit Erdnussmus | S | apple 360 **r**, peanut-butter 40 | 200–240 | 3/3 | 0 | N |
| `kakao-banane` | Banana cocoa milk · Bananen-Kakao | S | milk-1-5 400 **r**, banana 200 **r**, cocoa 15 | 190–230 | 5/5 | 0 | L |
| `ei-rohkost` | Boiled eggs with raw vegetables · Gekochte Eier mit Rohkost | S | egg 220, cucumber 200 **rp**, radish 100 **rp**, mustard 10 **p**, salt 1, black-pepper 0.3 | 160–190 | 10/20 | 1 | E |
| `kichererbsen-paprika` | Oven chickpeas with paprika · Geröstete Kichererbsen | S | chickpeas-can 265, rapeseed-oil 8, sweet-paprika 3, salt 2, cumin 1 | 200–230 | 5/35 | 1 |  |

`prepAhead`: `overnight-oats-beeren` 8 h (berries boiled and cooled the evening before), `joojeh-kabab` 4 h in the fridge. `cookEarly`: the 10 dishes with mince and the 9 with raw poultry; the fish is frozen or tinned. If WP2 gives stewing beef 2 days or less, its 6 dishes join.
`chicken-thigh` is fillet without skin and bone, so the grams are all meat and nobody has to pick out bones. It cooks faster than whole legs: on the tray (`ofenhaehnchen-wurzelgemuese`) the roots start alone and the fillets join for about the last 30 minutes; in `fesenjan` they join the walnut sauce for about the last 40; in `zereshk-polo-ba-morgh` they braise for about 35. The 70 °C rule of section 4 decides, not the clock.
Plain rice for `dal-adas` and `pamador` is cooked as kateh: rinsed, not soaked, 20 to 25 minutes in the covered pot beside the stew. `weisskohl-moehren-reis` uses parboiled rice in the same pan. Fried eggs marked **p** are fried in their own pan and put on at the table. Potatoes for the 30-minute dishes are cut into small cubes. `dal-adas` is sour from lemon; a step names tamarind as the classic choice. `yeralma-yumurta` is an everyday dish; a step names butter as the classic choice.
Reserves if marks thin out the pool: `kashk-e-bademjan` (کشک بادمجان), `salad-olivieh` (سالاد الویه), `khoresh-karafs` (خورش کرفس), `erbsensuppe`, `reibekuchen-apfelmus`, `milchreis-apfel`.

**Persian spelling.** The scripts above are the authority; copy them, do not retype. Persian ک and ی only, never Arabic ك or ي. The half-space (U+200C) is required where shown, as in قورمه‌سبزی and زرشک‌پلو. Most base names were compared with Persian Wikipedia; accepted variants there are قرمه‌سبزی and باقلاپلو. Compound names such as باقالی‌پلو با گوشت follow normal usage but have no entry of their own. WP14's review by a fluent reader covers all titles.

### If an "ohne …" version is not sold

WP2 has reported: the labels it could not confirm are in its seeds, and the table above and the counts of section 1 use them. A shelf check ([WP-2](WP-2.md), "To settle from the shelf") can only drop labels, so no count falls.

With the labels as they are, 4 breakfasts are left without dairy, which is exactly the minimum of section 5. The next reserve should add to these.

## 4. Food safety rules

| Topic | Rule in the recipe | Basis |
|---|---|---|
| Rice | Spread leftovers flat, into the fridge within 1 hour, eat within 24 hours, reheat once until steaming. Never leave it in the pot. To freeze: within the same hour | UK Food Standards Agency |
| Other leftovers | Shallow boxes, in the fridge within 2 hours, at 7 °C or colder; keep hot food at 60 °C or more | BfR for 60 °C; the rest is general German consumer advice |
| Poultry and mince | 70 °C in the centre for 2 minutes, no pink, clear juice. Do not wash poultry. Own board and knife; used marinade is thrown away or boiled | BfR for the temperature, applied to mince as well; consumer advice for not washing |
| Dry kidney, pinto and white beans (no built-in recipe uses them; the rule serves WP12 and later recipes) | Soak 12 hours, pour the water away, boil hard in fresh water for at least 10 minutes, then simmer until soft, 30 minutes or more in total. No slow cooker or steaming from raw. Never taste half-cooked beans | BfR: soak at least 5 hours, fresh water, no gentle cooking. The 10-minute boil is common advice, not from that page |
| Green and broad beans | Cook green beans until soft, never raw. Broad beans carry a note: not for people with G6PD deficiency (favism) | BfR for beans; general medical knowledge |
| Frozen berries | Boil them in a small pan, stirring, until the whole amount bubbles, then 3 more minutes; not in the microwave. Cool quickly, then spoon on top. Never raw, also not in the yoghurt overnight | BfR: heat evenly and right through, above 90 °C inside; a short boil or the microwave may not be enough (norovirus, hepatitis A). The 3 minutes are our margin; BfR names no time |
| Eggs | Set all the way through | Caution |
| Kashk | Simmer it in its own small pan for 5 minutes with a little water, then serve it in a bowl. The step says both. It never goes on the table straight from the jar | Caution |

Sources: [BfR on plant lectins](https://www.bfr.bund.de/presseinformation/krank-durch-lektine-in-pflanzenkost/), [BfR on Campylobacter](https://www.bfr.bund.de/fragen-und-antworten/thema/campylobacter-der-durchfall-erreger-findet-sich-oft-auf-gefluegelfleisch/), [BfR on keeping food hot](https://www.bfr.bund.de/cm/343/schutz-vor-lebensmittelbedingten-erkrankungen-beim-heisshalten-von-speisen.pdf), [BfR on frozen berries](https://www.bfr.bund.de/presseinformation/tiefkuehlbeeren-vor-dem-verzehr-besser-gut-durchkochen/), [BfR on noroviruses](https://www.bfr.bund.de/fragen-und-antworten/thema/noroviren-infektionsquellen-erkennen-und-vermeiden/), [Food Standards Agency on leftovers](https://www.gov.uk/government/publications/home-food-fact-checker/home-food-fact-checker).

## 5. Private marks

Dislikes never enter the repository, a commit message, a pull request or a review comment. Each person enters them once, in the app's food selector (WP6); they are stored as `excludedRecipes`, `excludedLabels` and `avoids` in the private database. This package needs no file or tool for them.

The pool is too small for a household below 18 shared dinners, 12 shared dishes that keep for lunch, or, for either person, 4 breakfasts or 3 snacks. Then reserves are added under a neutral title such as "Add recipes". No recipe is removed because of a mark, and nobody writes why one was added. Ratings (WP13) are private in the same way.

## 6. Build steps

1. `check.ts`, `index.ts`, `expected.ts` and `new-recipe.ts` with tests on invented ingredients. Needs WP1's types and WP2's step 1 (id list). Until WP4's `nutrition` exists, a ten-line sum stands in. WP12 can start from this step.
2. **Pilot:** `ghormeh-sabzi`, `frikadellen-kohlrabi`, `quark-obst-kerne`. Reviewed first, so style errors are not repeated 71 times. WP14 uses them for its own pilot.
3. **Seven batches in parallel**, each its own author, touching only its own files:

| Batch | Recipes (without the pilots) |
|---|---|
| A, rice (9) | zereshk, adas, loobia, baghali, sabzi, kalam and estamboli polo, tahchin, joojeh |
| B, stews and meat (6) | gheymeh, fesenjan, bademjan, abgoosht, kotlet, kabab tabei |
| C, soups, beans, eggs (11) | ash, adasi, dal-adas, khorak, both kuku, mirza ghasemi, nargesi, omlet, pamador, eshkeneh |
| D, German without meat or fish (13) | linseneintopf, kartoffelsuppe, kuerbissuppe, senfeier, spinat, pellkartoffeln, kaesespaetzle, nudelauflauf, nudelsalat, bratkartoffeln, bohneneintopf, kartoffelgulasch, weisskohl-moehren-reis |
| E, German fish and pork (7) | seelachs, ofenfisch, thunfisch, gruenkohl, flammkuchen, bauernfruehstueck, strammer-max |
| F, German meat (8) | wirsing, klopse, paprika, gulasch, frikassee, ofenhaehnchen, putengeschnetzeltes, schnitzel |
| G, breakfasts and snacks (17) | the rest |

4. Review of each batch as soon as it is ready: safety, authenticity, marks, wording and privacy (section 7).
5. With WP2's real values and its report on the "ohne …" versions: run all rules, correct grams, delete `new-recipe.ts`. Until then `band`, `pieces` and `plateWeight` are reported as skipped, never as passed.
6. Nutrition review with the real values (section 7). WP4 repeats its 1,000 weeks with these recipes; if a slot or a time limit fails too often, add reserves here.

Faults found in WP10's trial come back as invented examples: correct the recipe, add a test for the rule that should have caught it.

## 7. Tests and review

| Done when | Test |
|---|---|
| Calories are calculated, never typed in | `extraField` and `band` pass for all; doubling the oil in a sample breaks `band` |
| Every rule can fail | For each of the 29 rules, one broken invented recipe is reported and one good one is not; `only` and `levels` work; without `expected` nothing crashes |
| Data is complete | 40, 27, 10 and 8; every row of the table has a file and the other way round; `fa` and `faLatin` for all Persian dishes, `yeralma-yumurta` included, no Arabic ك or ي; every id exists in WP2's list |
| Labels work | WP4's `recipeLabels` equals the table; an added pork item in a sample is noticed |
| Marks for the food selector are right | The marks equal the table. Broken samples: cucumber marked `plate` but stirred into the yoghurt; carrot marked `raw` in a step that fries it; radish without a mark that is only sliced, while a later step boils eggs; butter spread on bread without `raw`; bread at half the kcal marked `plate`; "Carrot salad with egg" with the carrot marked `plate`. The table of invented choices in section 1 is recalculated with `fitFor`: no number may fall, and for each fitting dish no avoided food in the avoided state remains |
| Enough variety | The table "usable in that slot after excluding" is recalculated; no number may fall below it. All dinners calculate to 550 to 850 kcal. At least 13 dishes take 25 minutes or less, at least 8 of them with the lunch slot. The eight dishes named in section 1 have no item that WP2 lets keep less than 14 days closed, no label L or G, and take 30 minutes or less |
| Usable in the app | A production build that imports `check.ts` contains no `expected.ts` |

**Reviewer's checklist, per recipe.** Nutrition: raw or drained weight meant and used; fat plausible for the method; about 20 g protein or more per main meal; portion looks like a normal plate; seasoning is complete, pepper included. Safety: section 4, line by line. Authenticity: would a home cook from that country recognise it; are the key ingredients and the order of frying right; is any change named openly. Marks: read each step as a person who avoids that food; would it reach their plate, or only touch the same spoon or dressing? Is any bowl named that nobody would really set out? Practice: are the minutes true for one person, chopping and heating the oven included; does scale 3 (guests) fit common pots, or does a step say "use two". Wording: search the web for two distinctive sentences; a near match is rewritten. Privacy: no remark about who cooks or likes it.

## 8. Risks and known limits

- Values that only a pack can settle (list in [WP-2.md](WP-2.md)) can move these dishes by more than 5 %: `haferbrei-apfel-walnuss` (oat drink), `gruenkohl-kassler` (kassler), `khorma-gerdu` (dates), `apfelreis-mandeln`, `joghurt-banane-mandeln` and `obst-nuesse` (almonds), `ash-reshteh` (kashk).
- Without gluten only 4 breakfasts and 4 dinners of 25 minutes or less are left, because oats count as gluten; gluten-free oats would be a separate ingredient. Combined exclusions shrink the pool fast: meat and dairy leave 12 dinners, meat and gluten 12. The planner says so plainly.
- Berries need 10 minutes and a pan at breakfast. They can be boiled for two or three days ahead.
- Fresh spaetzle vary widely in energy between brands; `kaesespaetzle` is the likeliest to need new grams.
- "Never onion" leaves only 14 dinners, "never garlic" 34: both are the base of most dishes here. The food selector should show the number of remaining dishes before saving.
- `rawHeated`, `rawMissing` and `plateStep` compare words. They catch slips, not a cleverly worded mistake; the reviewer reads every marked item.
- The food selector is about taste. Bowls share a table and spoons, so allergies belong in the labels, which exclude the whole dish.
- The eight labels are not a full allergen list: celery, mustard and sesame have none. "Never" covers them for taste only, since a `plate` item still stands on the same table; such an allergy needs those dishes excluded by hand.
- No recipe has been cooked. Each gets a "cooked once" check during the WP10 trial; times and seasoning are the likeliest errors.
- The tightest quick dishes (`senfeier`, `spinat-ei-kartoffeln`, `seelachs-dillsosse`) need potatoes in small cubes to be done in 25 minutes.
- `weisskohl-moehren-reis` is an everyday pan dish without a fixed traditional recipe. The other seven late-week dishes have an established name.
- The 14 days rest on estimates until WP2 has its keeping times; a cut cabbage or an opened tin keeps for less.
- Khorak-e loobia is usually made with pinto beans; it uses tinned kidney beans because they are easier to find.
- Fresh herbs cost more than dried mixes. A dried version of the herb stews can follow later.

## 9. Contract change requests

**Lactose-free versions:** built-in recipes name only ordinary foods; one more row in the pool test: [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** fourteen dishes, `MEAT_SWAPS` and the check rule `meatWord` in step A1. With `potStep` 2 the rules `band`, `plateWeight` and `pieces` calculate at scale 2 and divide by four, because scale 1 rounds half a chicken up to a whole one: [cook-around.md](cook-around.md).

None open.

## 10. Questions for the owner

None block building.

## Appendix: ingredient ids used

114 ids, all present in [WP-2.md](WP-2.md): `almonds`, `apple`, `aubergine`, `bacon`, `baking-powder`, `banana`, `barberries`, `basmati-rice`, `bay-leaf`, `beef-mince`, `beef-stewing`, `bell-pepper`, `berries-frozen`, `black-pepper`, `breadcrumbs`, `broad-beans-frozen`, `broccoli`, `brown-lentils-dry`, `butter`, `capers`, `caraway`, `carrot`, `celeriac`, `chicken-breast`, `chicken-thigh`, `chickpeas-can`, `chives`, `chopped-tomatoes`, `cinnamon`, `cocoa`, `coriander-leaf`, `cornstarch`, `courgette`, `cucumber`, `cumin`, `dates`, `dill`, `dried-fenugreek-leaf`, `dried-lime`, `dried-mint`, `egg`, `emmental`, `feta`, `flatbread`, `garlic`, `gherkins`, `gouda`, `green-beans-frozen`, `ham-cooked`, `hokkaido-squash`, `honey`, `jam`, `kale-frozen`, `kashk`, `kassler`, `kidney-beans-can`, `kohlrabi`, `leek`, `lemon`, `lettuce`, `marjoram`, `milk-1-5`, `mint`, `mixed-rye-bread`, `mushrooms`, `mustard`, `nutmeg`, `oat-drink`, `onion`, `orange`, `oregano`, `parboiled-rice`, `parmesan`, `parsley`, `peanut-butter`, `peas-frozen`, `pomegranate-molasses`, `potato-floury`, `potato-waxy`, `pumpkin-seeds`, `quark-low-fat`, `radish`, `raisins`, `rapeseed-oil`, `red-lentils-dry`, `reshteh`, `rolled-oats`, `round-rice`, `saffron`, `saithe-frozen`, `salt`, `savoy-cabbage`, `short-pasta`, `sour-cream`, `spaghetti`, `spaetzle-fresh`, `spinach`, `spinach-frozen`, `sugar`, `sweet-paprika`, `tomato`, `tomato-paste`, `tuna-can`, `turkey-breast`, `turmeric`, `walnuts`, `wheat-flour`, `wheat-roll`, `white-beans-can`, `white-cabbage`, `wholemeal-bread`, `wine-vinegar`, `yellow-split-peas-dry`, `yoghurt-3-5`.
