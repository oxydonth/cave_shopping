# WP8: Price book and offer matching
Goal: every offer is linked to the right ingredient, or a person is asked, and every ingredient, own ones included, has a price per shop with its source, date and honesty label. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md), version 5. Builds on WP2 (ids, aliases, families), WP5 (tables), WP7 (offers), WP11 (stock) and WP12 (own ingredients). Used by WP9, WP10, WP13 and WP15.
## 1. Findings (30 December 2026)
**Matcher prototype** on one real week, 632 Kaufland and 261 Aldi Nord entries. "Certain" means matched without asking. Precision = right ÷ certain; coverage = right ÷ offers for known ingredients.

| Run | Known | Certain | Right | Precision | Coverage | Asked |
|---|---|---|---|---|---|---|
| A. First run, about 110 rough ingredients | 141 | 120 | 114 | 95.0% | 80.9% | 27 |
| B. After fixing its mistakes, WP2's ids, only the fields `Offer` has | 90 | 79 | 78 | 98.7% | 86.7% | 28 |
| E. As B, plus "text after the cut word is checked" and "assorted asks" (rules 5 and 7) | 90 | 77 | 76 | 98.7% | 84.4% | 31 |
| C. Rules frozen, 63 meat and fish offers of five chains, titles only | 19 | 8 | 7 | 88% | 37% | – |
| D. As C, known brand names removed first | 19 | 13 | 12 | 92% | 63% | – |

**How right was judged:** the planning agent labelled every offer itself, from title and description: before run A, and again for B's finer ids, after seeing A's output. No second person checked. It had read the titles before writing the rules, so A is flattering and B, tuned on the same data, more so. In C and D the titles were unseen, but some products overlap with A, labels were set after seeing the output, and 13 matches prove little (95% range 67 to 99%). **The goal is plausible, not proven.** Section 4 decides.

**What run E cost:** 2 of B's 79 certain matches became questions, both right ones and both because of "versch. Sorten" (feta, jam). The check of the text after the cut word cost none, but only 6 of the 79 had such text, and the list of harmless phrases was written after seeing them. Without any list, 8 of 79 would be asked and coverage would drop to 77.8%. The one wrong match (sliced turkey breast) stays. One more question comes from a cut word that now needs a word border. The 80% limit now has little reserve.

What the mistakes taught us:
- A flavour or a second product looked like the ingredient: a yoghurt drink "Erdbeere", a baguette "Champignon", a cola "Zero Zucker". Hence rule 5.
- An exclusion for "eis" also hit "Basmatireis". Exclusion and cut words need word borders.
- One shared list of allowed first parts let "Fruchtjoghurt" pass as plain yoghurt. The list must be per ingredient.
- A brand inside the title roughly halved coverage. Brand must be a separate field or be removed.
- Fat content is rarely usable. WP7 found "% Fett" in 40 offers of the saved pages: 27 only as fat in dry matter, 9 a range, limit or several varieties, 4 a single value, none of those yoghurt or quark.
- **Dairy questions on the saved pages:** 9 offers ask, 5 of them because of the fat (yoghurt, quark). With the rules under "Fat content" that is 8 questions in the first week, 4 of them about fat. In a repeated week it is 0; with answers valid for one offer only it would be 5. Only one week was saved, so the repeat is the same page again; changed titles or packs ask anew. None of the 5 was a plain product our recipes use, and there was no plain milk, so the case that matters most is untested.

**Starting prices**

| Source | Checked | Verdict |
|---|---|---|
| Crossed-out price in the shops' own offers | Of 85 certain Kaufland matches in the tuned rough list, 76 had one (64 ingredients in one week). Aldi has them too, but half of those are only "UVP" (maker's list price) | **Main source.** Free, right shop, renewed weekly. By § 11 PAngV an announced reduction refers to the lowest price of the last 30 days, so it may sit slightly below the usual price |
| Open Prices (Open Food Facts), ODbL | 18,653 prices for Germany, 11,810 in the last 18 months, 27% of them discounted. Kaufland: 882. Good for packaged staples (milk 127, rice 101, butter 89, oats 48). Almost nothing for loose produce (tomatoes 10, onions 3, potatoes 2) and none tagged as beef mince | **Estimate only,** national, packaged goods. Test: 40 usable oat prices gave a median of €1.70/kg, middle half €1.38 to €1.85 |
| Official price statistics (Destatis) | Its consumer price page says absolute or average prices are not published, only indices | Not usable |
| One round through the main shop | – | **Fallback for the gaps,** mainly produce and meat |
## 2. Design
### Files
| Path | Content |
|---|---|
| `src/prices/lexicon/<aisle>.ts` | One entry per ingredient (below). Public, no brand names |
| `src/prices/words.ts` | Neutral words, cut words, exclusion words, meat cuts and species |
| `src/prices/own.ts` | `ownEntries(ingredients): LexiconEntry[]`: entries for own ingredients, built on the phone |
| `src/prices/match.ts` | `matchOffer(o: ProductText, ctx: MatchContext): MatchResult`, `titleKey(o): string` |
| `src/prices/book.ts` | `createPriceBook(input: PriceBookInput): PriceBook` |
| `src/prices/observe.ts` | `pointsFromOffers(offers, matches)`, `pointsFromReceipt(receipt)`: new price points |
| `src/prices/receipt.ts` | `draftReceipt(…)`, `checkReceipt(r)`, `receiptSummary(r)`, `stockFromReceipt(…)`, `countedReceipts(all)` |
| `src/prices/starter/open-prices.json`, `assumed.json`, `README.md` | Starting estimates, two files because of the licence |
| `tools/prices/starter.mjs`, `evaluate.mjs` | Build the estimates; run the private evaluation |
| `server/migrations/<time>_wp8_not_sold.sql` | Table `not_sold`, through WP5's `register_table`; plus its entry in `src/sync/tables.ts` and the snapshot |
| `src/ui/receipts/` | Receipt, shelf round, questions, "Wrong product", price history; the slot from WP1 |
```ts
type ProductText = { title: string } & Partial<Pick<Offer, 'chain'|'brand'|'packText'|'pack'|'packCount'|'hints'|'fatPercent'|'priceCents'|'source'>>;
interface MatchContext { decisions: ReadonlyMap<string, Decision>; brands: ReadonlySet<string>;
  typicalCentsPerKg(id: Id): number | null; ingredients: ReadonlyMap<Id, Ingredient>;   // WP12's joined map
  shared: ReadonlyMap<string, Id[]> }           // from WP2's sharedAliases; typicalCentsPerKg = starter value, null for own ingredients
interface MatchResult { status: 'certain' | 'ask' | 'none'; ingredientIds: Id[]; organic: boolean; fatUnknown?: true;
  suggested: Id[];             // up to 3, best first, whatever the status; for questions and for WP15
  reason: 'decision' | 'rule' | 'neighbour' | 'complement' | 'assorted' | 'prefix' | 'state' | 'mixed' | 'species' | 'shared' | 'price' | 'own' | 'manual' | 'unknown' }
interface Decision { verdict: 'is' | 'never'; ingredientIds: Id[]; centsPerKg: number | null }   // price level when a person last confirmed it
interface LexiconEntry { id: Id; heads: string[]; prefixes: string[]; phrases?: string[]; refuse?: string[];
  needs?: string[]; complements?: string[]; loose?: true; alsoWith?: { hint: string; ids: Id[] }[];
  state: 'fresh' | 'chilled' | 'frozen' | 'preserved' | 'dry'; sold: ('g' | 'ml' | 'piece')[]; pieceGrams?: Record<string, number> }
```
### What a reader delivers

`brand` apart from `title`: a brand left in the title is a neighbour of the food, so the offer is only asked about. A reader whose shop writes the brand in capitals in one line with the product uses `splitBrand` (`src/prices/brand.ts`). `pack` is `null` where the shop states no size; such an offer can price nothing.

### Matching rules
German compounds carry their meaning at the end: "Rispentomaten" are tomatoes, "Tomatenketchup" is ketchup. So only the **end** of a word can name the ingredient, which settles most exclusions without a list. First rule that decides wins.

**The rule over all steps: certain only if every word is known.** Each word of the brand, the title, the pack text and the hints must be one that named the food, a number with its unit, or a word that is known to change nothing for this food: packaging, origin, quality class, praise, the food's own state. A brand passes only beside the foods it is listed with in `brands.ts` (`MatchContext.brands` only helps to cut a name off a title). A food's name that also names another thing ("Hörnchen", "Nussbraten", "Gurken") needs what settles it. Words and signs that join or offer a choice ("oder", "und", "mit", "ohne", "halb", "versch.", "Sorten", "je nach", "/", "&", "+", "50/50", on meat a share that is not called fat) mean `ask`, except inside a phrase that is listed for the food as a whole ("vom Rind und Schwein", "Suppen- und Speisezwiebeln"). There is no list of forbidden words that could be incomplete: a missing word costs one question, a wrong certain may hide what somebody must not eat. `generated.test.ts` puts every name beside every kind of neighbour and invented words into all four inputs and allows no certain; after a change to these rules, run it once with `SIM_EVERY=1`.

0. **Remembered answer** for `chain` + `titleKey`: use it, then go to rule 8.
1. **Clean:** `normalizeDigits` from `src/i18n/digits.ts`, NFKC, lower case, entities decoded, dashes unified. Remove a leading known brand (all `brand` values in stored offers), sizes (`XXL`), fat content, origin (`Span./ital.`), quality class. `bio`, `demeter`, `naturland` set `organic` and are removed.
2. **Cut** at the first whole word `mit, aus, in, im, vom, von, nach, für, zum, zur, auf, ohne` or bracket. The part before it names the product; the part after it is kept for rule 5. Whole `phrases` such as "Körniger Frischkäse" are tested before the cut.
3. **Split** at `oder`, `od.`, `und`, `/`, `,`. Take the last word of each part. All parts must lead to the same ingredient set, otherwise `ask` (`mixed`). Exception: if every part leads to ids that one entry lists together in `alsoWith`, the result is all of them ("Spaghetti, Penne, Fusilli").
4. **Look up** that word. It equals a head: go on. It ends with a head and the rest is in this entry's `prefixes`: go on. The rest is unknown: `ask` (`prefix`). No head: `none`, except meat, rule 6. The longest head wins, so "Wassermelone" beats "Melone".
5. **Everything else in the title must be harmless.**
   - Other words in the part must be neutral ("lose", "rot", "jung", "gerieben"). Otherwise `ask` (`neighbour`).
   - The text after the cut must consist completely of this entry's `complements` or the short common list ("im Netz", "g. g. A."). Meat allows "vom Jungbullen", "ohne Knochen", "mit Haut"; `greek-yoghurt` allows "nach griechischer Art". Anything left over is `ask` (`complement`), so "Joghurt mit Erdbeeren" is never plain yoghurt.
6. **Meat** is found by cut plus species, from title and hints: Gulasch + Rind = `beef-stewing`; Minutensteaks + Schweinelachs = `pork-loin`; Geschnetzeltes + Hähnchen = `chicken-breast`. Species missing or several: `ask` (`species`). "Gemischtes Hackfleisch" is `mixed-mince`.
7. **State and processing,** from title, pack text and hints. Breaded, fried, flavoured drink, crisps, pet food: `none`. Marinated, seasoned, smoked, cooked, filled, vegan, unless the entry expects it: `ask`. Hint `assorted`: always `ask` (`assorted`). Can, jar, drained or frozen against a `fresh` entry: use the entry with that state and the same head (`tuna-can`, `spinach-frozen`), otherwise `none`. A litre price for something sold by weight: `none`.
8. **Price check:** cents per kg outside 0.25 to 4 times the reference gives `ask` (`price`). The reference is the level in the remembered answer, else `typicalCentsPerKg`. Every answer stores the offer's current level, so the same question returns only if the price later leaves the range around it. Skipped for "never", without a price or without a reference.

**Typed offers** (`source: 'manual'`) come in any of our languages. If the whole cleaned title equals an ingredient's name or one of WP2's aliases, that is `certain`, unless the word is in `shared`: "Reis" or "Dill" fits several ids and is `ask` (`shared`) with those ids as `suggested`. Otherwise the rules apply, but `none` becomes `ask` (`manual`): somebody typed it for a reason. A word in WP2's `ASK_FIRST` is never `certain` either: it is `ask` with its ids as `suggested`, even if there is only one.

**Own ingredients** (UUID ids) have no hand-made entry. `ownEntries` uses the German name's last word as head and the whole name as phrase; a name in Persian script only gives no entry.
- They never match by rule alone: the first fitting offer is `ask` (`own`), one tap, remembered from then on. One generic name such as "Käse" would otherwise catch half a leaflet.
- If a built-in id fits with certainty, it is used at once and the own one is only added to `suggested`. The answer may name both, for example built-in yoghurt and an own brand.
- `retired` ingredients keep their answers and prices, because old plans may hold them, but are never suggested. An answer whose ids are all gone counts as no answer.

**`suggested`** holds the matched ids, then members of the same `family`, then ids whose head appears anywhere in the title, also after "mit" or in front of a compound, then ingredients whose name shares a word. WP15 passes only title, brand and pack text of a scanned product, ignores the status and preselects nothing.

**One offer, several ids.** WP2's ids are finer than leaflets. "Nudeln: Spaghetti, Penne, Fusilli" serves `spaghetti` and `short-pasta`; "vorwiegend festkochend" serves both potato ids. If the deciding detail is missing (cooking type, fat), it asks. Small tomatoes are `cherry-tomato`, never `tomato`; no silent substitutes.

**Fat content** matters for `milk-*`, `yoghurt-*` and `quark-low-fat` only; cream, cheese and butter are told apart by name. First line that applies:

| The offer says | Result |
|---|---|
| One value (`fatPercent`) | The id whose band holds it: 1.5 to 1.8 for `-1-5`, 3.5 to 3.8 for `-3-5`, 9 to 11 for `greek-yoghurt`, up to 0.5 for `quark-low-fat`. No band: `none` |
| A name that fixes it | "Vollmilch" is `milk-3-5`, "fettarme Milch" `milk-1-5`, "Magerquark" or "Magerstufe" `quark-low-fat`, "Joghurt nach griechischer Art" `greek-yoghurt` |
| Nothing usable, or only a range, limit or list ("1,5 oder 3,5 %") | `ask` with the varieties we have (for quark only the low-fat one), "fat content not stated"; several can be ticked. The answer is remembered and sets `fatUnknown` |

**No wrong calories:** calories come from the ingredient in the plan, never from the offer. The danger is buying another variety, so a list row priced by a `fatUnknown` match says "Offer does not state the fat. Take 3.5%". If the shop has only another one, "Wrong product" corrects it for good. Fat in dry matter is never used as fat content, and the app never guesses a variety.

**Quality.** Organic and premium lines are the same ingredient, since only price differs; `organic` is kept so the screen can show it. **Drinks** (`beer`, wines, tea) match only through a remembered answer: their titles are brand names and recipes need little.

Results are not stored. The phone recalculates them when offers, answers or the lexicon change (893 entries: 0.13 s in Python).
### Questions
- There is no numeric confidence, only `certain`, `ask`, `none` and a reason. A percentage would suggest an accuracy nobody measured.
- An `ask` offer is **never used** until answered. The screen shows "Gulasch XXL, 800 g, €10.99. Use it as: Beef, stewing / Something else / Not for our recipes / Later".
- Only questions about ingredients in recipes at least one person may eat (`fitFor(...).fits`) appear, own recipes included, those with the largest possible saving first, at most five at a time. Run E asked 31 times in two leaflets before this filter; only 12 of those were foods we know. "Something else" uses WP11's `searchItems` in any language and allows several.
- **`titleKey`** = exactly what was judged: brand, title and pack text, normalised, then the organic mark, fat content, whether it is a small pack (up to 200 g) and **all** hints sorted, joined by `|`. Only the numbers of size and price and "XXL" are left out. Same key, same answer, next week too; anything different is a new question. Nothing is released yet, so no stored answer has to be moved to the new key.
- A fat content stated in the text is part of that text, so an offer that states a value later has another key and is decided by that value.
- **"Wrong product"** is in the menu of every used offer, list line and receipt line, also for certain matches. It asks "What is it?" (another ingredient, or "Not for our recipes") and stores the answer. Quotes and history follow at once: stored points keep their `titleKey` and are left out when the current answer names other ingredients or says "never". If the item is already at home, it offers WP11's `relabel`. Route: `receipts/wrong-product` with `?item=<id>` (list row), `?offer=<id>` or `?line=<id>` (receipt line); back leads to the same row.
- Answers can be changed or removed in a list. They stay private; turning one into a public lexicon rule is manual and brand-free.
### Units
- `ml` × `gramsPerMl`; pieces × `pieceGrams` for the word found ("mini"), else `gramsPerPiece`. A missing factor means no quote, listed in `gaps()`.
- Drained weight is already the pack weight (WP2, WP7). Weights stay "as bought"; `edibleShare` is not applied here.
- Comparison uses `priceCents / (packGrams * packCount)`, never rounded. Display: per kg, per litre for drinks and oils, per piece for eggs and pieces.
### Price book
```ts
interface PricePoint { ingredientId: Id; chain: string; packGrams: number; packCount: number; loose: boolean; organic: boolean;   // loose: packGrams 1000
  priceCents: number;         // for all packs
  seenOn: DateStr; source: 'receipt' | 'shelf' | 'leafletUsual' | 'leafletOffer'; promo: boolean;
  titleKey: string | null; ref: Id }                  // ref: offer id, receipt line id, or a new id for a shelf entry; never a product identity
interface PriceBookInput { offers: Offer[]; points: PricePoint[]; decisions: [string, Decision][];
  ingredients: Ingredient[]; starter: StarterPrice[]; brands: string[]; shared: [string, Id[]][];
  notSold: { chain: string; ingredientId: Id; setOn: DateStr }[]; today: DateStr }   // plain data, so WP9's worker can build it; own ingredients included
interface StarterPrice { ingredientId: Id; centsPerKg: number; quality: 'median' | 'assumed'; count: number; asOf: DateStr }
interface PriceBook { quotes(ingredientId, chain, on, cards): PriceQuote[]; matches: ReadonlyMap<Id, MatchResult>;
  questions(ids: ReadonlySet<Id>): Question[]; history(ingredientId): PricePoint[];
  estimatedShare(lines: { quote: PriceQuote; count: number }[]): number; gaps(ids, chain): Id[];
  notSold: { chain: string; ingredientId: Id }[] }
interface Question { offerId: Id; titleKey: string; suggested: Id[]; reason: MatchResult['reason']; savingCents: number | null }
```
`quotes` returns, cheapest per kg first, ties by pack size then id:
1. **`offer`:** certain matches with `validFrom <= on <= validTo` and a known pack. Condition `card` or `app` needs `"<chain>:card"` or `"<chain>:app"` in `cards`. Multi-buy is one quote with `packCount`, priced for all packs.
2. **`known`:** points of this chain without `promo`, within the age limit. For each combination of pack size, `loose` and `organic`, **the newest** counts, not the cheapest, so price rises show at once. `receipt` and `shelf` points beat `leafletUsual`, because they are what this household really buys; on the same day the cheaper one wins. One pack = `priceCents / packCount`, rounded up. Offers do not remove them, because WP9 may need only one pack.
3. **`estimate`,** only if there is no `known` one, first hit wins: (a) this chain's own newest outdated point, with its `asOf`, so its age can be shown; (b) everything ordinary that the middle one of the other chains is `known` to sell (of those that publish their range, where one does), by its cheapest price per gram (offers and `promo` left out), of two middle ones the dearer, and what is organic there and cheaper still; (c) the middle price of Open Prices where it rests on three reports or more, else the starter value, for own ingredients the median starter value of their aisle, with the ingredient's `packs`, or 1 kg with `loose: true` if its entry is marked `loose`. Rounded up to whole cents.

**Beside what is known.** In a chain that publishes nothing, a `known` price stands beside the estimates of all other sizes, exactly those the chain would have without it: one of practically the same size (5 % apart at most) gives way only where the known one is at least as good for a buyer, or dearer per gram and so corrects it. So a receipt never makes a shop dearer than it was without it. What a receipt says per gram is not carried over to other sizes: one pack tells nothing about the others. A chain that publishes its range gets no size of another.

**A report** of Open Prices for this chain, not older than 90 days, is a `known` quote with source `reported` and the number of `reports`. It is laid over the estimates like our own price, and our own price of that size, as new or fresh, takes its place ([WP-7.md](WP-7.md)).

**A receipt line without a pack size** makes no point today, so its price is lost to the book (the line itself stays). Not built: store such a point with `packGrams` null (the `price_points` table, sync and types change), and let `quotes` take the size from the middle shop where it has exactly one ordinary product of the food, or exactly one at the very same price, marked `sizeAssumed`; with several, leave it out without a question. The matcher does not change: it names foods, not sizes.

**A guess must not win** (WP9 relies on this). An estimate is not a price. The comparison adds a margin for the estimated share of a trip.

**Loose goods.** In all three tiers `loose: true` means price per kg (`packGrams` 1000) and any amount. A receipt line of 734 g is stored with its weight and becomes a point per kg, never a "734 g pack". Loose and packed prices are only compared per kg.

**Not sold.** `not_sold` (`chain, ingredient_id, set_on`, derived id) is set by WP10's "never sold here", with undo, and handed to WP9 as `notSold`. A later receipt line for that ingredient in that shop lifts it.

`quotes` is never empty for an ingredient with a pack, because a missing price would look free to the optimiser. An aisle median is very rough, so own ingredients without a real price come first in `gaps()` and the shelf round.

**Dates and sharing.** A receipt or shelf point dated after today is ignored. What `quotes` returns is frozen.

**Ageing.** `known` lasts 42 days for `produce`, 90 for meat, fish and dairy, 180 for the rest. Then the same value counts as `estimate`; after 365 days it is ignored. No inflation factor: it would pretend to know more than we do. The limits are first guesses, checked in WP10's trial.

**Estimated share** = cents of lines with basis `estimate` ÷ cents of all lines. Rounded only for display, and never shown as 0% unless it is exactly 0.

**History.** After each sync, `pointsFromOffers` writes, for each certain match, the offer price (`leafletOffer`, `promo: true`) and the crossed-out price (`leafletUsual`), but not UVP. `Offer.usualCents` is for all `packCount` packs, like `priceCents`: in the sample, a four-pack deal for €3.00 had €3.96 crossed out. A usual price is written again only if it changed or is over 30 days old. Ids are derived from offer id, ingredient and source, so two phones write the same row. Each point keeps the `titleKey`. The screen lists the last ten prices per shop and the lowest of twelve months.
### Starting prices
1. **From day one:** crossed-out prices, collected automatically.
2. **`starter.mjs`** asks the Open Prices API by category, one request a second, with a generic user agent. It keeps non-discounted euro prices from Germany, last 18 months, with a product quantity, and writes only id, median cents per kg, count and month. Needed: at least 8 prices from 3 shops. Users, shops and receipts are never stored. Categories are listed by hand per ingredient.
3. **Licence:** the medians are an adapted database, so `open-prices.json` is under ODbL with credit in `README.md` and in the app. Everything else goes in `assumed.json`, so share-alike does not reach it. WP2 avoids Open Food Facts for the same reason; here the file is separate.
4. **`assumed.json`:** round, hand-set values for the remaining ids, marked `assumed`. Never copied from a shop, a receipt or our notes.
5. **Shelf round,** once, in the main shop: the app lists up to 60 recipe ingredients without a `known` price, by aisle, those with the highest weekly cost first. Enter price and pack while walking. A second shop only if it is a serious candidate. These values stay private.
### Receipts
```ts
interface Receipt { id: Id; chain: string; date: DateStr; totalCents: number; planId: Id | null; trip: number | null; state: 'draft' | 'done';
  slipKey: string | null;      // chain, date, total; frozen at the first "Done"
  distinct: boolean;           // a person said: really a second slip with the same total
  lines: ReceiptLine[] }                                                     // no lines = only the total was entered
interface ReceiptLine { id: Id; kind: 'item' | 'nonFood' | 'deposit' | 'discount'; text: string; ingredientId: Id | null;
  listItemId: Id | null; forLineId: Id | null; packs: number; packGrams: number | null; loose: boolean;   // loose: packs 1, packGrams = weight
  cents: number; priceFrom: 'predicted' | 'typed' | 'confirmed'; titleKey: string | null;                  // returns, discounts: negative
  promo: boolean; usualCents: number | null; toStock: boolean }                // usualCents: for all packs, or the whole weight, of the line
receiptSummary(r): { foodCents: number; nonFoodCents: number; depositCents: number; itemised: boolean };     // adds up to totalCents
countedReceipts(all: Receipt[]): { counted: Receipt[]; asked: [Id, Id][] };
```
- **Typing, prepared by the app.** The receipt opens with the finished list rows of one trip in that shop (`finished.trip`, amounts from `checkedPacks`) and their predicted prices, shown grey as "expected". Correct one, or tap ✓ if it is right; "All other prices are right" confirms the rest after a look at the slip. Then unplanned lines, deposit, discounts and the total. The difference between lines and total is always visible; "Done" with a difference needs a confirmation.
- **Trip.** `planId` and `trip` are taken from those rows and can be changed. Without such rows, for example for a purchase outside the plan, both are `null`. A trip may have several receipts: a second one opens only with rows no other receipt of the trip has.
- **`Settings.receiptPrices`:** `predicted` works as above. With `empty` (WP10's trial) every price field starts blank, "Show expected price" reveals it for one line, which ✓ then confirms, and "All other prices are right" is hidden. A line left blank is saved with its expected price as `predicted`.
- **An untouched price stays `predicted`.** It counts in the sum, but makes no price point and no saving, even if the total fits. Otherwise our own estimates would come back as "known" prices.
- **"Only the total"** takes shop, date and sum. Enough for the budget, but it gives no prices, and WP10 treats the trip as not measurable.
- Numbers go through `parseNumber` in `src/i18n/digits.ts`, so ۱٫۲۹, 1,29 and 1.29 are the same and "1.500" is asked. Printed product names stay in `<bdi>` with Latin digits.
- Works offline and saves a draft after each field. Aim: 25 lines in 3 minutes, to be measured.
- **Prices.** A done `item` line with ingredient, weight and a typed or confirmed price becomes a `receipt` point: its cents plus discounts linked by `forLineId`. Zero or less makes no point.
- **`promo`** is set if a discount is linked or the price equals a valid offer. Compared is the price **per pack**: `cents * offer.packCount = offer.priceCents * packs`, so two packs for €2.58 match an offer of €1.29. Loose goods are compared per kg, within one cent on the line. A multi-buy needs whole sets; a line mixing sets and single packs is `promo` and makes no point.
- Unknown text gets `suggested` and a question; the answer is remembered for this shop's receipts too.
- **For WP13's budget.** `sum(lines.cents) = totalCents` when itemised. Things like detergent are `nonFood`. Linked discounts follow their line; a basket discount is split between food and `nonFood` in proportion, the last cent going to food. Without lines, everything is `foodCents` and `itemised` is false. A confirmed difference between lines and total counts as food.
- **For WP13's savings.** When the receipt is done, each `promo` line with a typed or confirmed price stores `usualCents` and never changes it: price per pack × packs of the line, or per kg × weight, rounded down. The price is the lower of the offer's crossed-out price (÷ its `packCount`) and the newest non-offer `receipt` or `shelf` price of this shop for the same pack, at most 90 days old. With neither it is `null`; an estimate is never used. WP13 calculates the saving. Example: two packs for €2.58, usually €1.79 each, gives `usualCents` 358.
- **For WP11's stock.** `stockFromReceipt(receipt, lots, moves, ingredients): StockAction[]`:
  - Lines without `listItemId`, with ingredient and pack weight, show the switch "Add to stock", on by default. Each gives one `enter` per pack (loose: one for the weight): origin `bought`, received on the receipt date, place from `defaultPlace`. All share the receipt's operation id, so one undo takes them back, but **each line has its own `ref`**, derived from `slipKey`, ingredient and pack size; WP11 numbers the packs under it. A line id would not do, because the other phone has other line ids. Saving twice, or typing the slip on both phones, adds once.
  - If WP11's `alreadyBought` finds food of that ingredient added within a day, by hand or by "Done shopping" (list items included), the switch is off and says "Already added?". Each found lot answers for one line only (`claimed`).
  - A ticked item bought in another size, or not at all, asks "Stock says 500 g, receipt 400 g. Correct it?" and writes `count` or `dropLot`, only for lots nobody has used yet.
- "Done" writes receipt, price points and stock as one change with one operation id. Undo takes back all of it. Editing later replaces the points of this receipt; stock is then changed only by hand.
- **Same slip on both phones.** Another receipt with the same shop, date and total gives a warning before typing goes on: "Already entered. Open it / This is another one". If both were typed offline, the question comes after the sync. Until it is answered, `countedReceipts` counts only the one with more lines (then the lower id), so the budget is never doubled. Doubled price points do no harm: they have the same day and price, and the history shows them once. "This is another one" sets `distinct`, and its stock is then written with its receipt id in place of `slipKey`.
- **No photo reading** (PLAN, section 1). The realistic tool without AI services, `tesseract.js`, would run in the browser, but till paper is faint, names are abbreviated and one misread digit silently spoils a price, so checking costs as much as confirming prepared lines. Accuracy on German receipts was not tested.
## 3. Build steps
1. `words.ts`, `match.ts` with invented titles. Needs only WP2's id list, so it can start early.
2. In parallel: (a) lexicon by aisle, all of WP2's ids; (b) `book.ts`, `observe.ts` and `receipt.ts` with invented offers; (c) `starter.mjs` and both files; (d) receipt, shelf and question screens on WP6's fake port. `own.ts` and `suggested` follow step 1, with invented own ingredients until WP12 is merged.
3. Connect the real port, WP7's offers and WP11's stock actions. Give WP13 `receiptSummary` and WP15 `matchOffer`. Migration for `not_sold`, "Wrong product" in WP6's and WP10's menus. Collect the first evaluation week.
4. Evaluation (section 4) while collecting. Rules may be tuned on development weeks only.
5. Compare 20 crossed-out prices with the shelf. If over 5 differ by more than 10%, `leafletUsual` counts as `estimate`.
## 4. Evaluation with real offers
- **Place:** `CAVE_OFFER_EVAL_DIR`, by default `cave_shopping/offer-eval` in the user's data folder. A path inside the repository is refused. `evaluate.mjs` prints counts and reasons; titles only with `--show`, never in CI. Pull requests quote counts only.
- **Source:** real household data never leaves server and phones. `evaluate.mjs collect` therefore uses WP7's readers on the development computer, on the public pages and with a branch that is not the household's, at most once a week per page. Raw pages are discarded after reading. Own ingredients take no part.
- **Pool:** one week gives only about 90 offers for known ingredients. Take food offers of both shops, one row per `titleKey`: the first week for tuning, then test weeks. **Every `titleKey` seen while tuning is removed from the test weeks**, the prototype's pages included if still saved, because leaflets repeat. Collect until the pool holds 150 different certain matches, probably three to five weeks. Only acceptance waits for this; WP9 can start before.
- **Labels first:** Haiku labels the whole test pool from title, brand, pack and hints with the id list: ids, `none` or `unsure`. It never sees the matcher's result. Then the rules are frozen by commit.
- **A person checks 270 in full:** 150 drawn at random from the certain matches; 120 from the rest where Haiku named an ingredient, was unsure, or the matcher asks. Fixed seed. The person sees the offer and picks the ids before seeing either answer.
- **And skims all titles where both say `none`,** probably 500 to 1,500, in lists of 25: "Is one of our foods in here?" A yes is then checked in full. A sample of 30 would not do: with 1,000 such titles and 3% hidden foods, it would find nothing in 4 of 10 tries, and one hit would swing coverage by more than ten points.
- **Precision** = right ÷ 150. An offer is right only if **every** id is right. Pass: at least 143.
- **Coverage** = R ÷ (R + M). R = certain matches × precision. M = known offers not matched: the 120 scaled up to their group, plus every one found while skimming, not scaled. Pass: at least 80%.
- Also reported: 95% range (143 of 150 means 90.7 to 97.7%), results per shop and aisle, questions per week.
- Remembered answers are switched off. After a failure: fix, then test on **new** weeks. The old ones become tuning data, and their keys are removed too.
## 5. Tests
All titles, brands and prices are invented.

| Done when | Test that can fail |
|---|---|
| 95% right, 80% matched | `evaluate.mjs` ends with an error below either limit. An invented mini set with known errors proves its arithmetic |
| Unclear ones are asked | One title per `ask` reason; an `ask` offer never appears in `quotes`; after an answer it does; the same product next week is not asked again; "never" stays never; "Joghurt mit Erdbeeren", "Quark in Schokolade" and any `assorted` title ask; "Rindergulasch vom Jungbullen" does not |
| Answers stay with their product | Two yoghurts that differ only in fat, one hint, organic or the text after "mit" have different keys; unknown fat: asked once, not again next week, asked again for another pack size, and an answer never applies to an offer that states a value; an offer at 5 times the typical price is asked once, then never again at that price, and again at 5 times the confirmed one |
| Fat content | Each table row above, with both ends of every band and one step outside; "Milch, 1,5 oder 3,5 % Fett" and "Joghurt, 0,1 - 3,8 % Fett" ask once, and an answer with both varieties ticked prices both; "Vollmilch" beside a range is `milk-3-5`; 30% in dry matter decides nothing; a `fatUnknown` list row shows the fat to take |
| Wrong product | A certain match is corrected: its quotes and old points vanish from the wrong ingredient, next week goes to the right one, undo brings both back |
| Own ingredients | Offer "Haselnussaufstrich" with an own ingredient of that name: asked once, then certain next week; "Haselnussaufstrich Kakao" is asked again; own yoghurt beside the built-in one leaves the built-in quote alone; retired is priced but never suggested; aisle median used and marked `estimate`; Persian-only name breaks nothing |
| Typed and scanned titles | Persian title equal to a name or alias matches; "Reis" and "Dill" ask and suggest all their ids; unknown typed title asks; `matchOffer({ title })` alone never throws and gives at most 3 suggestions |
| Traps | About 80 titles: Tomatenketchup, Butterschinken, Kartoffelsalat, Fruchtjoghurt, Milchreis, Erdnussbutter, Süßkartoffeln, Basmatireis, flavour after a brand, canned against fresh, mixed offers, unknown prefix |
| Every ingredient is reachable | Each of WP2's ids has an entry, an example title that matches and a starter value; no word leads to two entries of the same state, unless `alsoWith` says so |
| Normalised prices | Table: 4 × 125 g, "je 100 g" loose, 150 to 180 g, 0.75 l oil, 10 eggs, drained can, "4 Stück" multi-buy; missing density gives a gap, not a guess |
| Quotes | First and last valid day count, the day after does not; card off hides the offer; two pack sizes stay; every step of the estimate chain; order is stable; a newer, dearer point replaces an older, cheaper one of the same pack; organic and loose stay apart; `notSold` appears, and is lifted by a later receipt |
| Source and date | Day 42 is `known`, day 43 is `estimate`; day 366 is ignored; a promo price never becomes a shelf price, not even as an outdated estimate; two packs for €2.58 against an offer of €1.29 are `promo`; 734 g loose gives a price per kg, in every tier; UVP is never stored |
| Estimated share | 0, 1 and mixed baskets; one estimated cent is never shown as 0% |
| Receipts | Sum check in both directions, returned deposit, linked and basket discount, replacement, only the total, draft survives closing the app; ۱٫۲۹ equals 1,29; two phones create no double leaflet points; untouched expected prices create no point, ✓ and "All other prices are right" do; a line of €0 or less creates none; with `empty` no price is visible until asked for, one tap reveals one line only, and a blank line creates no point; two receipts of one trip share its rows without repeating any; no trip gives `null` |
| Budget and savings | Hand-worked receipts: parts add up to the total, no discount counted twice, split of a basket discount; `usualCents` takes the lower value and fits 1, 2 and 3 packs, multi-buy and loose weight, is `null` with only an estimate or a price of day 91, and stays after a later price change |
| Bought off the list | Unplanned line adds stock once, also after saving again and on two phones; list items never add twice; "Already added?" case; used lots are not corrected; undo removes receipt, prices and stock together; three unplanned lines give three different `ref`s and three lots |
| Same slip twice | Typed on two offline phones, then synced: one warning, budget and stock count once, the history shows each price once; "This is another one" counts both; a different total gives no warning |
| Privacy, speed | The evaluation refuses a path in the repository and prints no title; 1,000 offers and 5,000 points: book ready in 200 ms, 10,000 `quotes` calls in 100 ms on CI |
## 6. Contract change requests
**Lactose-free versions:** own lexicon entries and the first estimate: [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** foods reached by a swap count as used, raw sausages are asked about, step A4: [cook-around.md](cook-around.md).

1. **WP7, manual entry:** a chosen name that is in `sharedAliases` ("Dill") is still asked once, so "without asking" does not hold for those.
2. **WP6 and WP10:** a list row whose match is `fatUnknown` shows "Offer does not state the fat. Take …".
3. **WP10, `compareTrip`:** a trip may have several receipts, so "one receipt counts per plan and shop" should become all counted receipts of the same `planId`, `chain` and `trip`.
4. **Later, not in version 1:** `Offer.fatVarieties` for offers that list several fat contents. It would have saved no question on the saved pages.
## 7. Risks and known limits
- A person's wrong answer is repeated every week. The price check catches only gross cases; "Wrong product" and the answer list correct it.
- Leaflets that print only a brand or a range ("versch. Sorten") are asked about or lost. The sample was a New Year week; normal weeks may differ.
- A flavour named only in the description ("mit Kräutern") is invisible to the phone unless WP7 has a hint for it. The evaluation shows how often this happens.
- Too many questions would annoy: if a normal week asks more than 15 after the filter, add `complements` from the development weeks before loosening a rule.
- Every own ingredient costs at least one question per product and shop. Matching own ingredients, typed Persian titles and `suggested` were not prototyped, nor were the wider `titleKey` and "Wrong product".
- An offer without a fat content may be for another variety than last time under the same title. The price is then wrong until someone notices in the shop; the calories are not, if the variety named on the list is bought.
- A slip typed twice with different totals is not recognised. A receipt line and a manual stock entry of the same thing can still be counted twice if they are more than a day apart; WP11's weekly check is the safety net.
- Shops without a reader depend on typed titles, and run C shows short titles are harder. WP7's entry screen should suggest ingredient names.
- Crossed-out prices cover only products that go on offer. Cheap own brands may be missing, so estimates can be too high until receipts arrive.
- **Not verified:** how well crossed-out prices match the shelf, full coverage of Open Prices for all of WP2's ids (23 categories tried), speed on a phone, the number of titles to skim.
## 8. Questions for the owner
None block building. Later: a shelf round of about 30 minutes and an estimated two hours of label checking, which can be split. Default: both, once WP7 runs.
## Sources
[Open Prices API](https://prices.openfoodfacts.org/api/docs), [Open Prices data and licence](https://www.data.gouv.fr/datasets/open-prices), [ODbL summary](https://opendatacommons.org/licenses/odbl/summary/), [Destatis on average prices](https://www.destatis.de/DE/Themen/Wirtschaft/Preise/Verbraucherpreisindex/_inhalt.html), [fat content of milk (LGL)](https://www.lgl.bayern.de/lebensmittel/warengruppen/wc_01_milch/index.htm), [MilchPQV](https://www.gesetze-im-internet.de/milchpqv/BJNR1180B0025.html), [§ 11 PAngV](https://www.gesetze-im-internet.de/pangv_2022/__11.html)
