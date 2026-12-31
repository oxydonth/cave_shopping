# Cook around the meat on offer

Goal: one tap builds a week around meat or fish, on offer or at home. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md). Swaps are the `Batch.swaps` of [lactose-free.md](lactose-free.md).

**Measured** in WP-9's prototype with invented prices, one cut at 40% off, 12 weeks each.

| Way | Result |
|---|---|
| Search as planned | **The offer is buried:** beef mince used in 10 of 12 weeks, 13 other cuts in 11 of 156 |
| **Fixed start (chosen)** | 17 cuts: all 204 weeks. Kassler needs 1,500 g of freezer |
| Its price, mean | **€5.60 above the cheapest week in any shop** (€7.50 in the review); salmon, trout, shank, roulades €10 to €14. Above the free week in the same shop: €3.00 |

## 1. Swaps

Only if **every time and step stays true**.

| Written for | Or cooked with | Dishes |
|---|---|---|
| `beef-mince` | `lamb-mince`, or `mixed-mince`: "contains pork" | all 13 |
| `beef-stewing` | `lamb-shoulder` | all 7 |
| `chicken-breast` ↔ `turkey-breast` | each other | all 8 |
| `pork-shoulder` | `pork-neck` | `schweinebraten-moehren` |

- **A person chooses, never the planner;** tapping a cut is a choice. Whole pork cuts never replace another meat.
- **Kind.** `Ingredient.meat`: beef, pork, lamb, poultry, fish; mixed mince has two. Not for a jar with some lard. "Contains" names a kind the swap adds.
- **Safety.** Both sides have equal `keepsDays` and the same sign. Mince, poultry: 70 °C in the centre for 2 minutes, no pink, clear juices. Stew falls apart, in the time of beef.
- **Text.** Steps say `{id}` or "the meat". 14 of the 27 dishes name an animal: new check rule `meatWord`. Six lose the sentence about a classic cut. `ghormeh-sabzi`, step 6: "It is done when the meat falls apart and the sauce is thick and dark."
- **Calories and labels** follow the food used (586 to 829 kcal). A swap must fit every eater.

## 2. New dishes

For lunch and dinner; seasoning and starch left out here.

| Id | English · German · Latin | Draft grams | Band | Min | Keeps |
|---|---|---|---|---|---|
| `rinderrouladen` | Beef roulades · Rinderrouladen | potato-waxy 420, beef-roulade 340, red-cabbage 300, onion 120, apple 80, gherkins 80, carrot 80, rapeseed-oil 24 | 600–690 | 40/130 | 3f |
| `tas-kabab` | Beef stew · Rindfleisch-Schmortopf · Tas Kabab | potato-waxy 350, beef-stewing 280, onion 250, chopped-tomatoes 200, carrot 150, flatbread 100 **p**, prunes 40, tomato-paste 30, rapeseed-oil 8 | 590–680 | 25/150 | 3f |
| `lammtopf-gruene-bohnen` | Lamb stew · Lammtopf | potato-waxy 450, lamb-shoulder 300, green-beans-frozen 300, onion 120, mixed-rye-bread 100 **p**, rapeseed-oil 10 | 650–740 | 25/110 | 3f |
| `khorak-mahicheh` | Lamb shank · Lammhaxe · Khorak-e Mahicheh | lamb-shank 280, onion 150, carrot 150, yoghurt-3-5 150 **rp**, basmati-rice 140, dill 40, tomato-paste 30, rapeseed-oil 18 | 650–760 | 30/160 | 1f |
| `brathaehnchen-ofengemuese` | Roast chicken · Brathähnchen | potato-waxy 500, chicken-whole 422, carrot 250, onion 150, rapeseed-oil 8 | 660–760 | 20/95 | 2f |
| `huehnersuppe-nudeln` | Chicken soup · Hühnersuppe | chicken-whole 422, carrot 200, short-pasta 150, leek 150, celeriac 150, onion 80, parsley 15 **rp** | 700–810 | 30/120 | 2f |
| `haehnchenkeulen-weisskohl` | Chicken legs · Hähnchenkeulen | potato-waxy 450, chicken-leg 420, white-cabbage 300, onion 100, rapeseed-oil 4 | 670–780 | 20/65 | 2f |
| `khorak-morgh` | Chicken stew · Hähnchen-Schmortopf · Khorak-e Morgh | chicken-leg 420, potato-waxy 350, carrot 200, chopped-tomatoes 200, onion 150, tomato-paste 20, rapeseed-oil 5 | 660–770 | 25/75 | 2f |
| `ofenlachs-dillkartoffeln` | Oven salmon · Ofenlachs | potato-waxy 650, cucumber 300 **rp**, salmon-fillet 225, yoghurt-3-5 100 **rp**, dill 15, rapeseed-oil 16 | 560–650 | 15/35 | 1 |
| `lachs-spinat-nudeln` | Salmon pasta · Lachsnudeln | spinach-frozen 300, salmon-fillet 225, short-pasta 170, milk-1-5 100, onion 80, sour-cream 60, rapeseed-oil 8 | 590–690 | 15/25 | 1 |
| `forelle-kartoffeln-salat` | Baked trout · Ofenforelle | potato-waxy 650, trout 330, lettuce 150 **rp**, butter 14, rapeseed-oil 8 | 560–650 | 20/45 | 0 |
| `bratwurst-sauerkraut` | Bratwurst, sauerkraut · Bratwurst, Sauerkraut | potato-floury 550, sauerkraut 350, bratwurst 200, milk-1-5 120, onion 80, butter 10, rapeseed-oil 8 | 650–750 | 20/35 | 1 |
| `linsen-spaetzle-wuerstchen` | Lentils, sausages · Linsen, Würstchen | spaetzle-fresh 250, wiener-sausage 150, brown-lentils-dry 110, carrot 100, onion 80, celeriac 80, rapeseed-oil 10 | 660–770 | 20/45 | 2 |
| `schweinebraten-moehren` | Pork roast · Schweinebraten | potato-waxy 600, pork-shoulder 330, carrot 300, onion 150, rapeseed-oil 12 | 590–670 | 20/130 | 3f |

**Whole chicken: four servings.** No field: if raw animal food with `pieceStep` is under one piece at scale 1 (half a bird), `potStep` is 2 and every batch has scale 2, 4 and so on, own recipes included.
- One serving is then a quarter of scale 2. WP-3, 4, 6, 9 and 12 name the places that read scale 1 and would count a whole bird.
- Planned only for a dinner whose eaters are all free for lunch next day: 536 of 538 weeks valid in WP-4's `solve`.
- Picked by hand for one dinner (428 of 429): "2 portions for the freezer", counted in `freezerGrams`, no `sharesWrong`. Meat off the bones, into the fridge within 2 hours.

**`chicken-leg`,** new in WP2: skin and bone, 300 g each, share 0.7, `pieceStep` 1, packs 600 and 1,200 g, keeps like `chicken-thigh`, whose alias "Hähnchenschenkel" moves here. 215 kcal is assumed until WP2 has BLS values.

**Done when:** chicken 70 °C for 2 minutes at the bone; sausages the same in the centre; fish flakes; stews and shank fall apart.

## 3. "Build around this"

A button on offers, food at home, and after **"I bought this"** (WP-11's Add).

1. `aroundDishes` lists the dishes with this food, swaps included, that fit everyone.
2. They go into `WeekInput.atLeast`, `count: 1`. A chip "Around: lamb shoulder · 1 · 2" changes or removes it.
3. **Offer:** `onlyChain` is its shop. The preview names **the cheapest week in any shop**: "€46 at Shop B. Cheapest week: €41 at Shop A".
4. **At home:** `until` is the use-by date.
5. Already shopped: it opens the swap sheet.

**Rules for `atLeast`:**
- Earliest day on which a dish passes step 1 of `buildWeek`, **time limit included** (17 of 60 stews had no place on day one). Each start may try another dish.
- A dish whose frozen-aisle packs exceed `freezerGrams` is skipped. Without a freezer: 0 to 2 of 60 stew weeks failed instead of 26.
- Kept dishes with this food count.
- No place by `until`: `atLeastMissed`, with "Cook it anyway, 130 minutes" (`keep`) or "Freeze it".
- `until` before the week starts: only "Cook with this" (WP-11) or "Freeze it".

**Large pack:** no new rule; a second dish came by itself in 44 of 48 weeks.

**"Less often"** beside "Never", for a food, family or kind: `weekInput.ts` lowers the dish's rating by 1, once, never below −1. Beef mince: 0.4 dishes a week instead of 1.2. Stored as `avoids.when = 'less'`: one mark per food and person.

## 4. Dinners with meat or fish

Household setting `meatDinners`, a range within 0 to 7 per week, **off by default.**

- **Counted:** dinners at home where someone eats food with `meat`; kept ones too.
- Each dinner out lowers the lower end by one, not below 0.
- **Order:** safety, calories, "build around", range, then "less often" and price.
- Missed: warning `meatDinnersMissed` on week page and preview.
- **`buildWeek`:** each start draws a number within the range. The repair of step 5 **checks the range too:** once no other problem is left it swaps a dinner for the other sort; no swap may add a problem or a miss. In range: 78 to 95% of weeks without that, 1,399 of 1,400 with it.
- **WP9:** same order; quick score 5,000 cents for a missed `atLeast`, 3,000 per dinner outside.

| Range (16 weeks) | Off | 0–2 | 2–4 | 3–5 | 5–7 |
|---|---|---|---|---|---|
| Such dinners | 1.2 | 1.3 | 2.1 | 3.1 | 5.0 |
| Dearer | – | €0.50 | €0.60 | €1.60 | €4.00 |

## 5. Steps

Optional fields; all after L1.

| Step | Owner | Work |
|---|---|---|
| A1 | WP2, 3, 4 | `chicken-leg`, `meat`, `potStep`; dishes, `swaps.ts`, `meatWord`, texts |
| A2 | WP4 | `aroundDishes`, `recipeMeat`, `atLeast`, range, kinds in `fitFor` |
| A3 | WP5, 6, 11 | `avoids` and `settings()` in `map.ts` ([WP-5](WP-5.md)); screens. Milestone 1 |
| A4 | WP8, 9, 10 | Foods reached by a swap count as used; raw sausages are `ask`; `atLeast`, `potStep`, range; preview |

## 6. Done when

| Point | Test that can fail |
|---|---|
| Swaps | Other keeping days, a missing sign, "chicken" in a step: reported; all within 550 to 850 kcal |
| Choice | 1,000 weeks without a tap hold no meat swap; who never eats pork is not offered mixed mince |
| Start | Every cut, freezer 0 and 1,500 g, time limits: dish by `until`, or `atLeastMissed` |
| Whole chicken | Never planned without the next lunch; always a whole bird; own recipes too |
| Range | 200 weeks each for four ranges: in range unless `atLeast` or `keep` prevents it; fails without the check in the repair |
| Marks | Two "less often" and rating −1 stay at −1; pork finds ham and mixed mince; the three `map.ts` tests of WP-5 |
| Price | Text and number come from the same two weeks |

**Limits.** No dish has been cooked. Prices count half chickens and no legs. If one person eats neither meat nor fish, most ranges are missed. Later: steaks, roasting beef.
