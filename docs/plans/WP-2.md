# WP2: Ingredients and nutrition

Goal: about 200 ingredients whose numbers all trace to a BLS 4.0 code or a named source, a check that catches wrong values here and in the app, and the words people use for each food. Types: [ARCHITECTURE.md](../ARCHITECTURE.md). The ids in the last section are fixed, so other packages can start from them.

> **Persian is postponed** (owner, 2026-12-30). See the rule in [ARCHITECTURE.md](../ARCHITECTURE.md); it overrides what this plan says about Persian texts and readers.


## Design

### Facts checked on 30 December 2026

Read: the BLS site, its 4.0 manual (January 2026), its errata (August 2026) and the archive itself: 14,263,306 bytes, SHA-256 `12b7a6ba62807ec9b301eb276f897dc85f99b2292311618dec3749a12d984c91`.

| Fact | Effect on us |
|---|---|
| The archive holds one folder, `BLS_4_0_2025_DE/`, with `BLS_4_0_Daten_2025_DE.xlsx`, `BLS_4_0_Components_DE_EN.xlsx` and `BLS_4_0_Dokumentation_DE.pdf` | Find the data file by the end of its path; read only that |
| The data file has one sheet, `xl/worksheets/sheet1.xml` (99.6 MB unpacked): a header and 7,140 foods, 418 columns, no code twice | Food count is checked |
| All text, marks included, is in `sharedStrings.xml` (23,988 entries, no rich text); there are no inline strings | Resolve shared strings; still accept inline ones |
| Columns A to C: `BLS Code`, `Lebensmittelbezeichnung`, `Food name`. Then three per nutrient, for example `PROT625 Protein (Nx6,25) [g/100g]`, `PROT625 Datenherkunft`, `PROT625 Referenz` | Find the value column by its first word, without `Datenherkunft` or `Referenz`, and check the unit in brackets; never by position |
| Values are per 100 g edible part. Numbers are numeric cells; no comma text occurs. Marks: `TR` = trace; `<LOQ`, `<LOD` and `<LOD or <LOQ` = below the limit; `-` = no data, which must not be read as zero. | Strict cell parser below |
| Energy formula: 4 × protein + 9 × fat + 4 × (carbs − polyols) + 2 × fibre + 7 × alcohol + 3 × organic acids + 2.4 × polyols | We calculate it ourselves |
| **Published energy is wrong for 411 foods**: available oligosaccharides (`OLSAC`) are counted twice. Mean 1.2%, worst 23%. Affects kohlrabi, radish, kidney and other dried beans, wholemeal bread and rolls, among others. To be fixed in BLS 4.1. **The archive still has the error**, whatever its server date: exactly 411 foods have `OLSAC` above 0, and all 140 with at least 0.5 g show the surplus | Never use `ENERCC` as our value |
| Published energy fits our formula, or the formula + 2 × `OLSAC`, for 7,138 of 7,140 foods. Exceptions: dried apple pectin `R466000`, bitter liqueur `P560100` | We need neither |
| The manual mentions no edible share, pack size or cooked factor | Other sources needed |
| Licence CC BY 4.0, Max Rubner-Institut to be named as publisher, says the manual on the website. The archive has no licence file, and its own older manual (December 2025) only allows free use and asks for the source | Attribution below; cite the website's manual |

### Files

| Path | Content |
|---|---|
| `tools/nutrition/lib/xlsx.mjs` | ZIP and XLSX reader using `node:zlib` only |
| `tools/nutrition/lib/bls.mjs` | `parseHeader(cells)`, `parseCell(raw)`, `readFoods(path)` |
| `tools/nutrition/extract.mjs` | Archive to `bls-extract.json`; `candidates` mode for matching |
| `tools/nutrition/match.mjs` | `batches`: the candidates of 20 ids per file, without values. `check`: refuses a code that was not offered |
| `tools/nutrition/build.mjs` | Seeds, matches and extract to the two generated files; `--check` compares without writing |
| `tools/nutrition/seed/<group>.json` | Hand-written fields: names, state, packs, piece data, keeping times, labels, family, factors, each with a source key |
| `tools/nutrition/matches.json` | `{ [id]: { code, blsName, cookedCode?, checkedBy: 'opus' \| 'sonnet' \| 'human', analogue?, note?, excuses?: { [rule]: reason } } }` |
| `tools/nutrition/ranges.json`, `ranges.lock.json` | Expected ranges per id, written before any value is looked up; the lock is the state at the gate |
| `tools/nutrition/shared-aliases.json` | Reviewed list of words that may fit several ids |
| `tools/nutrition/bls-extract.json` | Only the matched rows and needed columns, so that CI can rebuild without the archive |
| `src/data/ingredients/ingredients.json`, `sources.json` | Generated; never edited by hand |
| `src/data/ingredients/index.ts` | Exports below |
| `src/data/ingredients/attribution.ts` | The BLS attribution, also written into `ingredients.json` |
| `src/data/ingredients/aliases.ts` | The one list of other names, hand-written, for WP8, WP11 and WP12 |
| `src/data/ingredients/check.ts` | Rules that need nothing but the ingredient. Pure; imports only types and `lists.ts`, so the app can bundle it |
| `src/data/ingredients/lists.ts` | `AISLES`, `FAMILIES` and `VINEGAR`, without food data; `index.ts` passes them on |
| `tools/nutrition/lib/audit.mjs` | Rules that need the seed, sources or BLS row. Build only |

```ts
// index.ts
export const ingredients: ReadonlyMap<Id, Ingredient>;
export const AISLES: { id: Aisle; de: string; en: string }[];     // walking order, as in the table at the end
export const FAMILIES: { id: string; de: string; en: string }[];   // labels; members carry `family`
export const VINEGAR: { itself: Avoid['what'][]; contains: Id[] };  // for the screen where someone excludes alcohol
export const attribution: string;                                 // plain text with the links written out
// aliases.ts
export const aliases: Record<Id, string[]>;
export function sharedAliases(a: Record<Id, string[]>, i: ReadonlyMap<Id, Ingredient>): { word: string; ids: Id[] }[];
                                                                  // words, names included, that fit more than one id
export const ASK_FIRST: ReadonlySet<string>;                     // folded words that are never sure
export function sureId(word: string, a: Record<Id, string[]>, i: ReadonlyMap<Id, Ingredient>): Id | undefined;
// check.ts
export type RuleName = 'energy' | 'mass' | 'range' | 'shape';
export interface Finding { id: Id; rule: RuleName; level: 'error' | 'warning'; values: Record<string, number | string> }
export const rules: Record<RuleName, (i: Ingredient, o: CheckOptions) => Finding[]>;
export interface CheckOptions { quality: 'published' | 'label'; otherKcal?: number; fibreKnown?: boolean; only?: RuleName[] }
export function checkIngredient(i: Ingredient, o: CheckOptions): Finding[];
// sources.json, build only
type FieldSource = { key: string; quality: 'published' | 'label' | 'analogue' | 'assumed'; note?: string };
type Sources = { nutrition: FieldSource; edibleShare: FieldSource; packs: FieldSource; keepsDays: FieldSource;
  cookedFactor?: FieldSource; gramsPerPiece?: FieldSource; gramsPerMl?: FieldSource; otherKcal: number };
```

`Finding.values` holds numbers and field names, never a sentence, because the interface text goes through `t()`. Ids may be slugs or UUIDs, so own ingredients pass the same check.

`sources.json` is not loaded by the app, so it costs no download time. BLS attribution: "Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank. DOI 10.25826/Data20251217-134202-0. CC BY 4.0. Changed: selection of foods, energy recalculated. Some values are estimates or are taken from similar foods." WP6 shows it in the app; it also goes in a `README` in the data folder.

### Import

1. The owner's archive stays **outside the repository**. `CAVE_BLS_FILE` points to it; a path inside the repository is refused. The privacy gate would block it anyway.
2. The script prints the archive's SHA-256. The accepted hash is committed. The server dates the file 7 September 2026, but the files inside are from December 2025. A different hash stops the import until reviewed.
3. Read the outer ZIP, then the workbook in memory. Inflate the sheet as a stream and process one `</row>` at a time. Resolve shared strings. Decode XML entities. Reject encrypted, ZIP64 or unknown compression.
4. `parseCell`: a number stays; text matching `^\d+(,\d+)?$` becomes a number; `TR`, `<LOQ`, `<LOD`, `<LOD or <LOQ` become 0 with a trace flag; `-` or empty becomes `null`; anything else stops the import with its cell address.
5. Needed columns: `ENERCC PROT625 FAT CHO FIBT ALC OA POLYL OLSAC WATER ASH`. A missing column or a food count other than 7,140 stops the import.
6. `null` in protein, fat, carbs or fibre blocks the ingredient until a named source fills it. In the file this affects 14 foods, none on our list. `null` in alcohol, acids, polyols or oligosaccharides counts as 0 and is listed in the report.
7. `kcal` = the formula above. `carbs` = `CHO`, which includes polyols. `otherKcal` = 3 × acids − 1.6 × polyols, kept in `sources.json` so the five-nutrient check still adds up for vinegar and lemons.
8. **Other sources count carbohydrate differently.** Every non-BLS row states `carbMethod`: `available` (EU labels) or `byDifference` (USDA), where fibre is still inside. For `byDifference`, `carbs` = carbohydrate − fibre, never below 0; missing fibre blocks the row. `kcal` then comes from the same formula, not from the source. A row without `carbMethod` is refused.

Reader reason: a new dependency would touch `package.json` for a tool that runs once. A trial reader of about 40 lines read the real archive, 2,977,743 cells, correctly: 1.5 seconds in the first run, 7 to 9 seconds while the laptop was under heavy load, 150 MB of memory. CI does not run it, since it builds from the extract.

### Matching ids to BLS codes

1. **Seeds first.** Each seed states `state` (`raw`, `dry`, `drained`, `ready`), and search words. `ranges.json` holds the plausible kcal, edible share and piece weight, written *before* anyone sees a source and reviewed by Opus. It is the independent guard against a wrong match or a slip (limits under "Checks").
2. **Candidates, by script.** Leave out groups X and Y (finished dishes). Score by shared words and trigrams on the German and English names. Lower the score for a state conflict (`gekocht`, `gebraten`, `gegrillt`, `Konserve` and so on) and for `paniert`, `Backteig`, `mariniert`, `gesüßt`, `in Öl`, `Saft` or `Pulver` when the seed does not ask for it. Keep the best 20. Search words use BLS's own terms: `Speisezwiebel`, `Köhler/Seelachs`, `Reis poliert`, and `reif` for dried pulses, which are never called "getrocknet".
3. **Haiku picks,** in batches of 20 ids. Input: id, names, state and the candidates' codes and names, without energy values. Output: up to three codes in order, a reason, and `unsure: true` where needed. A script rejects any code that was not offered.
4. **Opus checks every id,** not a sample: one line each with id, state, chosen BLS name, runner-up, energy, range and water. It accepts, changes or marks as open, and writes `matches.json`.
5. **A person decides** open ones, every ingredient without a BLS match, and any with a warning.

**Trial on 20 ids of different kinds, real file.** The right entry came first for 16; after the extra penalties and one corrected search word, for 18, but these were tuned on the same 20. The other two have no exact entry. "One clear candidate" means the first is in the expected range and leads by at least 0.2 points: 13 of 20.

| Result | Ids |
|---|---|
| Clear (13) | carrot, parsley, lemon, brown-lentils-dry, tuna-can, beef-mince, egg, yoghurt-3-5, gouda, rapeseed-oil, walnuts, wheat-flour, tomato-paste |
| Right entry first, small lead (4) | onion, short-pasta, saithe-frozen; basmati-rice, for which BLS only has white rice in general, `C352000` |
| Right entry first, outside the range (1) | kidney-beans-can: 128 kcal, expected 85–125. The range was too narrow; widen it with a note |
| No exact entry (2) | barberries: the script offers other dried fruit, so `unsure` matters. chicken-thigh: only with skin, or chicken meat in general without skin, `V413000`, as `analogue` |

Haiku and Opus run as Claude Code agents. There is no API key and no script that calls a model. Their raw output stays in scratch; only `matches.json` is committed.

**No BLS match:** use, in order, USDA FoodData Central, then the average of two product labels (product and date noted), then a published paper. Not Open Food Facts: its database licence has share-alike terms. A close BLS relative comes first where one exists, marked `analogue`. Expected cases: kashk, reshteh, dried lime, barberries, golpar, saffron, sumac, verjuice, advieh, dried herb mixes, pomegranate molasses.

### Raw and cooked

- `per100g` always describes the food **as bought**: dry rice, raw meat, drained canned beans. Cooked BLS entries are never used for it.
- Code pattern in the file, last two digits: `00` as bought, `02` drained, `32` boiled or poached, `42` braised, `52` stewed (`gedünstet`), `62` oven, `72` grilled or toasted, `82` pan-fried, `92` deep-fried. Some finished products, such as cakes, also end in `00`. A mismatch with `state` is a warning, since the manual does not promise the pattern.
- `cookedFactor` is only for estimates such as "300 g dry gives about 900 g cooked". Portions use the weighed pot. Energy never depends on it.
- It is set only where the food is cooked alone. Meat and vegetables in a stew get none, because published stew factors describe the whole dish including sauce.

Source: Bognár (2002), *Tables on weight yield of food and retention factors*, BFE-R-02-03, edible-part column.

| Food | Factor | Table | | Food | Factor | Table |
|---|---|---|---|---|---|---|
| White long-grain rice, boiled | 2.98 | 29 | | Potato, peeled, boiled | 1.00 | 21 |
| Parboiled long-grain rice | 2.90 | 29 | | Broccoli, boiled | 1.11 | 19 |
| White round rice | 3.19 | 29 | | Cauliflower, boiled | 1.00 | 19 |
| Pearl barley | 2.50 | 29 | | Green beans, boiled | 0.93 | 20 |
| Pasta without egg | 2.10 | 30 | | Peas, fresh or frozen, boiled | 0.89 | 20 |
| Pasta with egg | 2.60 | 30 | | Spinach, stewed | 0.84 | 18 |
| Dried lentils | 2.73 | 20 | | Chicken breast, pan-fried | 0.80 | 9 |
| Dried white and red beans | 2.50 | 20 | | Minced meat patty, pan-fried | 0.81 | 7 |
| Dried peas | 2.45 | 20 | | Fish fillet, fried | 0.80 | 13 |

Pinto beans, chickpeas, mung beans and dried broad beans take the bean value, split peas the pea value, basmati the long-grain value, all marked `analogue`. For dry goods, `matches.json` also names the cooked BLS entry: raw energy divided by cooked energy must be within 15% of the factor, otherwise it is a warning.

### Edible share, packs, pieces, keeping times

- **Edible share:** 1 for anything without waste. For about 60 fresh items, bones and eggs, use the "refuse" percentage in USDA's Standard Reference, which draws on USDA Handbook 102. Record the food number. Household peeling differs, so round to 0.05. Eggs: 0.90, from Bognár's boiled egg.
- **Drained goods:** `packs.grams` is the drained weight and `edibleShare` is 1. Label: "Dose, 240 g abgetropft". German unit prices must use drained weight too (§ 5 (4) PAngV), so prices compare correctly. Goods used with their liquid, such as chopped tomatoes, use net weight.
- **Packs:** one to three common sizes, **most common first**, because WP11 enters `packs[0]` with one tap. Read from public product pages or shelves of at least two chains; chain names go in no file. Loose goods have a first entry of one piece with the label exactly `lose`. Liquids are converted with `gramsPerMl` (for example milk 1.03, oil 0.92; each value sourced), which every liquid must have.
- **`gramsPerPiece`:** weight of one piece **as bought**, with peel, shell or bone. Edible weight of a piece = `gramsPerPiece × edibleShare`. A piece is what the shop counts: a garlic bulb, not a clove; cloves, bunches and slices are WP12's measures. Set for all loose produce, eggs, rolls, sausages, whole fish and whole chicken.
- **Sources for piece weights,** in this order: (1) net weight divided by the count printed on packs (rolls, sausages, nets of fruit) and the EU size classes for eggs; (2) USDA FoodData Central's "medium" portion, which is the edible part, so divided by (1 − refuse); (3) at least five pieces weighed in a shop, marked `assumed`. The source key names which one.
- **Egg:** size M, `gramsPerPiece` 61, share 0.90, so 54.9 g edible. WP3's recipes use multiples of 55 g.
- **`pieceStep`:** set only where part of a piece is impractical or spoils the dish, because every step makes portions coarser. It needs `gramsPerPiece`.

| Step | Ids |
|---|---|
| 1 | `egg`, `bratwurst`, `wiener-sausage`, `trout`, `chicken-whole`, `dried-lime` |
| 0.5 | `wheat-roll` |
| none | Everything else. Bread, toast, sliced meat, flatbread, fruit and vegetables are weighed, since they close the calorie gap |

- **Keeping times:** whole days, at most 730. `closed` counts from purchase, `opened` from opening or cutting. In the `frozen` aisle both mean "kept in the freezer", so an opened bag of peas has 90 days, not 1. Source: the USDA FoodKeeper data; where German advice is stricter, use the stricter. Raw mince and fresh fish are fixed at 1 day, poultry at 2. These are planning values; the pack date wins.
- **`keepsDays.frozen`:** days in a home freezer at −18 °C, counted from freezing. Absent means "do not plan to freeze": WP4 then never postpones a dish this way. Never set in the `frozen` aisle, where `closed` already says it. Starting values below; the build step gives each a source and only lowers them without a review.

| Foods | Days |
|---|---|
| Mince of all kinds, smoked and cured meat, `chicken-breast-sliced`, sausages, `smoked-salmon`, `salmon-fillet`, `trout` | 60 |
| Bread, `toast-bread`, rolls, `flatbread`, `lavash` | 60 |
| Raw poultry, stewing and roasting meat, butter, parsley, dill, chives, coriander leaf, mint, chilli, spinach, green beans | 180 |
| Absent: eggs, milk, yoghurt, quark, cream, cheese, salad vegetables, potatoes, pickled goods, everything that keeps in the cupboard | – |

- **`rawAnimal`:** true for exactly these 22: `kassler`, and 21 with `state` `raw`: `beef-mince`, `mixed-mince`, `lamb-mince`, `beef-stewing`, `beef-roulade`, `lamb-shoulder`, `lamb-shank`, `pork-shoulder`, `pork-loin`, `pork-neck`, `chicken-breast`, `chicken-thigh`, `chicken-whole`, `turkey-breast`, `salmon-fillet`, `trout`, `saithe-frozen`, `prawns-frozen`, `pork-tenderloin`, `pork-leg-roast`, `beef-rump`. Never for cured, smoked, scalded, cooked or canned goods: `kassler`, `bacon`, `ham-cooked`, `chicken-breast-sliced`, `bratwurst` (defined as scalded), `wiener-sausage`, `smoked-salmon`, `tuna-can`. Eggs have their own rules in WP3. `kassler` is often sold cured but uncooked and is then cooked through like raw meat, so it has the mark although its `state` is `ready` and its value is that of the ready loin; as raw cured meat it keeps 5 days closed (limits 3–7) and 3 opened.

### One exact meaning per id

If common variants differ in calories, waste or labels, `name.de` and `name.en` say which one is meant, and the BLS match, share and label follow the name. Aliases may be shorter.

| Id | `name.de` | | Id | `name.de` |
|---|---|---|---|---|
| `tuna-can` | Thunfisch in eigenem Saft | | `chicken-thigh` | Hähnchenoberschenkelfilet, ohne Haut und Knochen |
| `sour-cream` | Saure Sahne, 10 % Fett | | `chicken-breast`, `turkey-breast` | …brustfilet, natur |
| `creme-fraiche` | Crème fraîche, 30 % Fett | | `chicken-whole` | Hähnchen, ganz, mit Haut |
| `cream` | Schlagsahne, 30 % Fett | | `lamb-shoulder` | Lammschulter, ohne Knochen |
| `greek-yoghurt` | Griechischer Joghurt, 10 % Fett | | `lamb-shank` | Lammhaxe, mit Knochen |
| `quark-low-fat` | Magerquark | | `pork-loin`, `pork-neck` | Schweinelachs / Schweinenacken, ohne Knochen |
| `gouda` | Gouda, jung, 48 % Fett i. Tr. | | `beef-mince` | Rinderhackfleisch, bis 20 % Fett |
| `emmental` | Emmentaler, 45 % Fett i. Tr. | | `mixed-mince` | Hackfleisch, halb Rind, halb Schwein |
| `parmesan` | Parmigiano Reggiano (ohne Ei) | | `bacon` | Bauchspeck, geräuchert, gewürfelt |
| `feta` | Feta, aus Schaf- und Ziegenmilch | | `salmon-fillet` | Lachsfilet, mit Haut |
| `mozzarella`, `cream-cheese` | full-fat version | | `trout` | Forelle, ganz, ausgenommen |
| `kashk` | Kaschk, flüssig | | `prawns-frozen` | Garnelen, roh, geschält, tiefgefroren |
| `spinach-frozen` | Blattspinat, tiefgefroren | | `saithe-frozen` | Seelachsfilet, natur, tiefgefroren |
| `kale-frozen`; `peas-frozen` | Grünkohl, tiefgefroren; Erbsen, tiefgefroren | | `oat-drink` | Haferdrink, ungesüßt |
| `cocoa` | Backkakao, ungesüßt (ohne Milch) | | `peanut-butter` | Erdnussmus, 100 % Erdnüsse |
| `apple-sauce` | Apfelmark, ungesüßt | | `dried-lime` | Getrocknete Limette, ganz |
| `toast-bread` | Toastbrot, Weizen | | `chicken-breast-sliced` | Hähnchenbrust-Aufschnitt, gegart |

Whoever writes a seed adds further variants here if they find any. Raw meat and fish are always plain, never marinated or breaded.

**BLS entries for the two sandwich foods:**

- `toast-bread`: `B314000` Weizentoastbrot/Buttertoastbrot, 261 kcal. Not `B314072`, the toasted one with 319 kcal: slices lose water in the toaster, so weigh them before. The BLS name also covers butter toast; the label follows our name, so the match needs a note.
- `chicken-breast-sliced`: BLS has no chicken cold cut. Use `W561000`, turkey breast cold cut, cooked and cured, 107 kcal and 23 g protein, as `analogue`; runner-up `V416132`, boiled chicken breast, 116 kcal. State `ready`, so the cooking-word rule does not apply. A person confirms, ideally against two packs. Never `V416100`, which is raw.

### Labels

A label decides what a person with an allergy or a religious rule gets to see, so the rule is strict. For each of milk, gluten, egg, wine or other alcohol, and nuts:

1. The food contains it: label.
2. Common versions differ: **either** the name says "ohne …" **or** the food gets the label. There is no third way, and no silent definition.
3. "ohne …" needs at least two chains that sell that version. This is checked while writing the seed. If it fails, the label is set and WP3 is told, because dishes may drop out.
4. Traces ("Kann Spuren von … enthalten") are not labelled; the app says "check the pack". The contract's stricter rule for traces is for products the household types or scans, where a person holds one pack.

| "ohne …" in both names | Ids |
|---|---|
| ohne Milch | `wholemeal-bread`, `wheat-roll`, `cocoa`, `mayonnaise` |
| ohne Milch und Gluten | `wiener-sausage` |
| ohne Ei | `short-pasta`, `parmesan` (some cheese contains lysozyme from egg) |
| ohne Gluten | `baking-powder` |
| ohne Wein | `mustard`, `sauerkraut`, `red-cabbage-jar` |

**Checked on 30 and 31 December 2026.** "Confirmed" means an ingredient list of that version was read at two chains; a product name alone does not count, and neither does the list of a wholemeal, spelt or pita kind for the plain one. Not confirmed, so these carry the labels and no "ohne …": `kassler`, `bacon`, `ham-cooked`, `chicken-breast-sliced`, `kale-frozen`, `potato-dumpling-dough`, `vegetable-broth-powder` (milk and gluten); `mixed-rye-bread`, `lavash`, `spaetzle-fresh`, `spinach-frozen`, `peas-frozen`, `green-beans-frozen`, `broad-beans-frozen` (milk); `red-cabbage-jar`, `kale-frozen` (lard); `potato-dumpling-dough` (egg); `reshteh`, `gouda`, `emmental` (egg); `kashk`, `advieh` (gluten); `rose-water`, `verjuice` (alcohol). `toast-bread` (milk), `spaghetti` (egg), `breadcrumbs` (milk) and `flatbread` (milk and egg) are unconfirmed for the plain kind. The milk-free toast breads that were seen list alcohol or are treated with it, so `toast-bread` also carries `alcohol`.

`parmesan` needs no shop check: the product specification of the protected name Parmigiano Reggiano, art. 1, allows no additives ("non è ammesso l'uso di additivi"), and lysozyme is one. It binds everything sold under that name ([specification](https://backend.parmigianoreggiano.com/uploads/Disciplinare_Parmigiano_Reggiano_1a92c5e19a.pdf), read 31 December 2026).

**To settle from the shelf.** Each of these labels can be dropped once the ingredient lists of two packs of the plain food, from two chains, have been read and are free of the substance. "ohne …" then returns to the names, and both tables change.

| Look for | Ids |
|---|---|
| milk | `toast-bread`, `breadcrumbs`, `flatbread`, `lavash`, `mixed-rye-bread`, `spaetzle-fresh`, `spinach-frozen`, `peas-frozen`, `green-beans-frozen`, `broad-beans-frozen` |
| egg | `flatbread`, `spaghetti`, `reshteh`, `gouda`, `emmental` (lysozyme counts), `potato-dumpling-dough` |
| milk and gluten (each settles its own label) | `kassler`, `bacon`, `ham-cooked`, `chicken-breast-sliced`, `kale-frozen`, `potato-dumpling-dough`, `vegetable-broth-powder` |
| gluten | `kashk`, `advieh` |
| pork and meat (lard) | `red-cabbage-jar`, `kale-frozen` |
| wine or other alcohol | `toast-bread`, `rose-water`, `verjuice` |

**Values a pack can settle.** The entry or estimate behind these is the weakest or the least certain, and the nutrition table on one or two packs would settle each. Until then the value in the second column stands.

| Id | kcal per 100 g | Why it is open |
|---|---|---|
| `lamb-shoulder` | 191 | BLS neck row; its shoulder row describes trimmed meat (121) |
| `lamb-mince` | 234 | No lamb mince in BLS; mutton leg with the same fat |
| `lamb-shank` | 180 | No lamb shank in BLS; hind shank of sheep, medium fat |
| `kassler` | 131 | Cooked loin; raw-cured cuts have 107 and neck is fatter |
| `dates` | 312 | Calculated for 20 g water from the dried row |
| `kashk` | 110 | No kashk in BLS; quark with 20 % fat in dry matter |
| `oat-drink` | 29 | Drinks with more sugar from the starch lie higher |
| `barberries` | 298 | Estimate; no source |
| `dried-lime` | 236 | Estimate; no source |
| `white-beans-dry` | 334 | The BLS row adds up to 108.5 g, so it is perhaps 30 kcal too high |
| `chickpeas-dry` | 317 | The BLS row adds up to 91.3 g, so it may be 30 kcal too low |
| `almonds` | 544 | The BLS row adds up to 91.1 g, so it is probably too low |
| `almond-slivers` | 544 | As `almonds`: BLS gives blanched ones the same values |
| `yoghurt-1-5` | 62 | Near whole milk yoghurt |
| `creme-fraiche` | 265 | The BLS row holds 27 g fat under a 30 % name |
| `sour-cherries-jar` | 52 | Below raw fruit (69); shops' jars with more sugar lie higher |
| the 12 ids `…-lactose-free` | as the ordinary food | Everything is taken over from the ordinary food: values, labels, packs, keeping times. In `sources.json` each such field is an `analogue` with the note "as the ordinary food, not checked on a pack" |

At matching 17 ranges were moved, each with its reason in `ranges.json`, and the lock was renewed with them.

`bratwurst` varies too much for a name, so it carries every label its common versions need.

**Expected labels for all 211 ids.** This table is the test data.

| Labels | Ids |
|---|---|
| Pork, meat | mixed-mince, pork-shoulder, pork-loin, pork-neck, wiener-sausage, red-cabbage-jar, pork-tenderloin, pork-leg-roast |
| Pork, meat, gluten, lactose | kassler, bacon, ham-cooked, kale-frozen, salami |
| Pork, meat, gluten, lactose, egg | bratwurst |
| Meat | beef-mince, lamb-mince, beef-stewing, beef-roulade, lamb-shoulder, lamb-shank, chicken-breast, chicken-thigh, chicken-whole, turkey-breast, beef-rump |
| Meat, gluten, lactose | chicken-breast-sliced |
| Fish | salmon-fillet, trout, smoked-salmon, tuna-can, saithe-frozen, prawns-frozen |
| Nuts | peanut-butter, walnuts, almonds, pistachio-slivers, almond-slivers |
| Gluten | wholemeal-bread, wheat-roll, oat-drink, short-pasta, pearl-barley, wheat-flour, semolina, rolled-oats, advieh, couscous |
| Gluten, lactose | mixed-rye-bread, lavash, breadcrumbs, vegetable-broth-powder, kashk |
| Gluten, lactose, egg | flatbread, spaetzle-fresh, potato-dumpling-dough |
| Gluten, lactose, alcohol | toast-bread |
| Gluten, egg | spaghetti, egg-noodles, reshteh |
| Gluten, alcohol | beer |
| Lactose | milk-1-5, milk-3-5, yoghurt-1-5, yoghurt-3-5, greek-yoghurt, quark-low-fat, cream, sour-cream, creme-fraiche, butter, parmesan, feta, mozzarella, cream-cheese, ghee, peas-frozen, spinach-frozen, green-beans-frozen, broad-beans-frozen, milk-1-5-lactose-free, milk-3-5-lactose-free, yoghurt-1-5-lactose-free, yoghurt-3-5-lactose-free, greek-yoghurt-lactose-free, quark-low-fat-lactose-free, cream-lactose-free, sour-cream-lactose-free, creme-fraiche-lactose-free, butter-lactose-free, mozzarella-lactose-free, cream-cheese-lactose-free, skyr, cottage-cheese |
| Lactose, egg | gouda, emmental, mountain-cheese |
| Egg | egg, mayonnaise |
| Alcohol | white-wine, red-wine, verjuice, rose-water |
| None | the other 120 ids |

`lactose` means made from milk, so butter, ghee, hard cheese and kashk have it. Seafood counts as `fish`, peanuts as `nuts`, oats as `gluten`. Seeds, sesame and tahini have no label.

**Vinegar** of any kind does not count as `alcohol`; the contract says so at `Label`. The screen where someone excludes alcohol states this and offers to avoid vinegar too. The list has one vinegar, so that offer stores `{ ingredientId: 'wine-vinegar' }`. If a second one is added, both join a new family `vinegar` and the offer switches to it; the build fails if two vinegars lack that family. `mustard`, `mayonnaise`, `gherkins`, `capers` and `red-cabbage-jar` contain vinegar as an ingredient, which the offer does not cover; the screen should name them.

**A name alone never replaces a label,** because the filter reads labels only. A name with "ohne …" defines which food the id is; the missing label then follows from that food. Words such as "natur" or "ungesüßt" are not enough where versions with milk, gluten, egg or alcohol are sold under the same word: those ids are in the "ohne …" table. Breaded, marinated or creamed products are other foods, never these ids.

With these labels a script recalculated the label column of the first 66 dishes in WP-3; every one agrees. The eight added later are still to be run.

Labels are filters for dishes, not an allergy guarantee.

### Families

A family is what a person means by one food when saying "I don't eat that", or "not raw". The food selector stores `{ family }`, so varieties added later are included at once. 27 families cover 72 ids; each id is in at most one.

| Family | Label (German · English) | Members |
|---|---|---|
| `onion` | Zwiebeln · Onions | onion, red-onion, spring-onion |
| `tomato` | Tomaten · Tomatoes | tomato, cherry-tomato, chopped-tomatoes, passata, tomato-paste |
| `potato` | Kartoffeln · Potatoes | potato-waxy, potato-floury |
| `green-beans` | Grüne Bohnen · Green beans | green-beans, green-beans-frozen |
| `broad-beans` | Dicke Bohnen · Broad beans | broad-beans-frozen, broad-beans-dry |
| `spinach` | Spinat · Spinach | spinach, spinach-frozen |
| `red-cabbage` | Rotkohl · Red cabbage | red-cabbage, red-cabbage-jar |
| `chilli` | Chili · Chilli | chilli, chilli-flakes |
| `dill` | Dill · Dill | dill, dried-dill |
| `mint` | Minze · Mint | mint, dried-mint |
| `apple` | Äpfel · Apples | apple, apple-sauce |
| `kidney-beans` | Kidneybohnen · Kidney beans | kidney-beans-dry, kidney-beans-can |
| `white-beans` | Weiße Bohnen · White beans | white-beans-dry, white-beans-can |
| `chickpeas` | Kichererbsen · Chickpeas | chickpeas-dry, chickpeas-can |
| `lentils` | Linsen · Lentils | brown-lentils-dry, red-lentils-dry |
| `rice` | Reis · Rice | basmati-rice, parboiled-rice, round-rice |
| `pasta` | Nudeln · Pasta | spaghetti, short-pasta, egg-noodles |
| `flatbread` | Fladenbrot · Flatbread | flatbread, lavash |
| `almonds` | Mandeln · Almonds | almonds, almond-slivers |
| `sesame` | Sesam · Sesame | sesame, tahini |
| `milk` | Milch · Milk | milk-1-5, milk-1-5-lactose-free, milk-3-5, milk-3-5-lactose-free |
| `yoghurt` | Joghurt · Yoghurt | yoghurt-1-5, yoghurt-1-5-lactose-free, yoghurt-3-5, yoghurt-3-5-lactose-free, greek-yoghurt, greek-yoghurt-lactose-free |
| `beef` | Rindfleisch · Beef | beef-mince, beef-stewing, beef-roulade, mixed-mince, beef-rump |
| `lamb` | Lammfleisch · Lamb | lamb-mince, lamb-shoulder, lamb-shank |
| `chicken` | Hähnchen · Chicken | chicken-breast, chicken-breast-sliced, chicken-thigh, chicken-whole |
| `salmon` | Lachs · Salmon | salmon-fillet, smoked-salmon |
| `celery` | Sellerie · Celery and celeriac | celery, celeriac |

**Rule:** the same food in another variety, cut, size or pack: fresh, frozen, canned, dried or pureed, with at most salt, sugar or acid added. It is a different food, with no family link, if

- it is mixed with other foods: ketchup, dumpling dough, frozen berry mix, herb mixes;
- it is fermented, pickled, cured or smoked: sauerkraut, gherkins, ham. Exceptions: smoked salmon, which people call salmon and serve in the same places, and sliced chicken breast, because whoever avoids chicken means it too;
- only a part is used: juice, oil, broth, ghee, orange peel;
- it is only a category: cabbage, cheese, nuts, all beans, bread, herbs.

| Borderline case | Decision |
|---|---|
| Tomato paste, passata | In `tomato`: puréed or concentrated is still the same food. Whoever wants only some members marks those one by one |
| Ketchup | Not on the list today. If added: outside, because it is a mixed sauce |
| Bell pepper | One id stands for all colours, so it needs no family and is marked directly. If a frozen or jarred kind is added, both get `bell-pepper`. Paprika powder stays outside: a spice people judge on its own |
| Leek, garlic | Outside `onion`: people like one and not the other. Spring onions are inside |
| Mixed mince | In `beef`. Pork needs no family: the label `pork` also covers ham, bacon and sausages. The same goes for fish |
| Celery, celeriac | One family: German says "Sellerie" for both, and they share the taste |
| Split peas and green peas | Separate foods in the kitchen |
| Spaetzle, reshteh | Outside `pasta`: known as foods of their own |

`FAMILIES` is exported with German and English labels; Persian labels come from WP14. Family ids are fixed like ingredient ids, because private settings point to them: never renamed or removed, and members leave only with a reviewer's agreement. Own ingredients may join a family in WP12's form; without one, "never celery" would miss the household's own frozen celery. When all foods found for a search word share a family, WP6's selector can offer the family first.

### Names and aliases

- WP2 fills `name.de` and `name.en`. `name.fa` stays empty: WP14 adds it through `withPersianNames`.
- `aliases` holds, for every id, what people type, say or read elsewhere and `name` lacks, in one flat list: German everyday and regional words (`Möhre`, `Karotte`), British and American English (`courgette`, `zucchini`), **Persian script** (`پیاز`) and **Persian in Latin letters** (`piaz`, `sib zamini`, `limoo amani`). Every food with an everyday Persian name has at least one entry in each script, so search and parsing do not depend on WP14's file.
- Entries are single foods in natural spelling, with Persian ک and ی. No brands, amounts, or preparation words such as "gehackt". Spellings that WP11's folding merges anyway are listed once: `limoo` covers `limu`. Folding and ranking belong to WP11, line parsing to WP12, offer rules to WP8.
- **A word that fits several foods is listed under each of them**, for example `Reis` under all three kinds of rice. A user of the list treats any word with more than one id as unclear: WP11 shows all, WP12 and WP8 ask. An exact name is no exception: "Dill" is the name of `dill` and an alias of `dried-dill`, so it is unclear.
- **A word for a food the list only comes close to** (`broth`, `Krabben`, `Germ`) stays with the nearest id and is in `ASK_FIRST`: its foods are offered in a search and never count as sure, even with a single id. No second id is made up for it. `sureId` answers both rules.
- `sharedAliases` reports every such word, compared after NFKC, lower case, Arabic to Persian letters and half-space to space. The build compares the report with a reviewed list, `tools/nutrition/shared-aliases.json`. A new clash fails until somebody removes the word or accepts it there.

| Accepted shared words, first entries | Ids |
|---|---|
| Reis, rice, برنج, berenj | `basmati-rice`, `parboiled-rice`, `round-rice` |
| لوبیا, loobia, Bohnen, beans | `kidney-beans-can`, `kidney-beans-dry`, `pinto-beans-dry`, `white-beans-can`, `white-beans-dry`, `green-beans`, `green-beans-frozen` |
| Kidneybohnen, لوبیا قرمز | `kidney-beans-can`, `kidney-beans-dry` |
| Sellerie | `celeriac`, `celery` |
| رب, rob | `tomato-paste`, `pomegranate-molasses` |
| شوید, shevid, Dill | `dill`, `dried-dill` |
| نعناع, نعنا, nana, Minze, mint | `mint`, `dried-mint` |
| زیره, zireh | `cumin`, `caraway` |
| عدس, adas, Linsen, lentils | `brown-lentils-dry`, `red-lentils-dry` |
| Milch, milk, شیر | `milk-1-5`, `milk-3-5` |
| Hähnchen, chicken, مرغ, morgh | `chicken-breast`, `chicken-breast-sliced`, `chicken-thigh`, `chicken-whole` |

**Variants of one food always share its plain word:** the build fails if a family's own label, for example "Weiße Bohnen", does not lead to every member; exceptions, such as tomato paste, need a note. A version has only words of its own: "Milch" means the ordinary one, "laktosefreie Milch" the version. Everyday Persian spellings are listed beside the formal ones. Words for yoghurt, mince, potatoes, onions, pasta, bread, flour and cabbage follow the same way.

### Checks

Errors fail the build. Warnings need a `note` in `matches.json`, otherwise they fail too. The first four rules are in `check.ts` and also run in the app (WP12, WP15); the rest are in `audit.mjs`.

| Rule | Level | Condition |
|---|---|---|
| `energy` | error | \|kcal − (4P + 9F + 4C + 2Fi + 7A) − otherKcal\| above the larger of 1 kcal and 1%; with quality `label` 5 kcal and 5%. If `fibreKnown` is false, kcal may exceed the sum by a further 2 × min(40, 100 − P − F − C − A) |
| `mass` | error | Protein, fat, carbs, fibre and alcohol add up to more than 102 g |
| `range` | error | A nutrient below 0 or above 100, kcal below 0 or above 902 |
| `shape` | error | Share not above 0 or over 1; no pack or a pack of 0 g; unknown aisle, label or family; empty name; `rawAnimal` without `meat` or `fish`; first pack `lose` but not equal to `gramsPerPiece`; `pieceStep` without `gramsPerPiece`; keeping days not whole, under 0 or over 730; `opened` longer than `closed`; `frozen` set in the `frozen` aisle; `pork` without `meat`; `lactose` with an unknown word or without the label `lactose`; `versionOf` names no food, itself or another version, or the family differs (`checkVersion`) |
| `families` | error | A family with fewer than two members (retired ones count), without a German or English label, or with a label used twice; an id whose family differs from the table |
| `published-energy` | error | BLS `ENERCC` matches neither our formula nor our formula + 2 × `OLSAC`, same tolerance |
| `expected` | error | kcal, `edibleShare` or `gramsPerPiece` outside `ranges.json`. Widest range allowed: kcal 40 or 30% of the middle, whichever is larger; share 0.15; piece weight highest = 1.6 × lowest. A range that leaves the one in `ranges.lock.json` needs a note of the form `<id>: <reason>`. Once a value has a source, a missing lock file fails |
| `limits` | error | `gramsPerMl` outside 0.85–1.45; pack outside 5–5,000 g (saffron from 0.1 g); `cookedFactor` of a `dry` food outside 2.0–3.5, else 0.5–1.25; `closed` outside the aisle's limits: meat 1–30, but `rawAnimal` 1–3 (not in the `frozen` aisle), fish 1–14, bakery 2–14, produce 2–90, dairy 5–90, frozen 90–365, all others 60–730 |
| `rawAnimal` | error | Set differs from the 22 ids listed; `kassler` not 3–7 days closed; fresh mince and fish not 1 day; fresh poultry not 2 |
| `labels`, `names` | error | An id in `VINEGAR` does not exist; labels differ from the table; a name says "ohne …" and the label is set; an id in the "ohne" table lacks the words in either language; two vinegars without the family `vinegar`; `lactose` or `versionOf` differs from [lactose-free.md](lactose-free.md) |
| `state` | error | `raw` or `dry`: the source's name contains a cooking word (`gekocht`, `gegart`, `gebraten`, `gegrillt`, `gedünstet`, `geschmort`, `gebacken`, `frittiert`, `pochiert`, `gedämpft`, `gargezogen`, `gratiniert`, `getoastet`, and the English ones: `boiled`, `cooked`, `fried`, `roasted`, `baked`, `poached`, `steamed`, `toasted`). `raw` meat, fish or vegetable: under 40 g water, or none of `roh`, `raw`, `tiefgefroren` in the name without the excuse `raw-word` (BLS leaves out "roh" for frozen food). Raw meat over 25 g protein. `dry`: over 20 g water. `drained`: name without `abgetropft`/`drained`, or water outside 50–95 g (tuna and olives: excuse `water`). `bacon`, `bratwurst`, `ham-cooked`, `kassler`, `smoked-salmon` and `wiener-sausage`, sold ready, take no cooking word either. A marinated row fails unless the name says so. A blank `sourceName` fails; a `dry` food with a `cookedFactor` and no `cookedCode` states why in `noCookedRow` |
| `sources` | error | A filled field without a source, a duplicate id, or a match for an unknown id; an `analogue` or `assumed` value without a note; a match without `checkedBy`, or beside an `other` row; a `cookedCode` whose row is not cooked or does not keep every word of the raw name |
| `sources` | error | `black-tea` is the one infusion: its dry leaves are bought and stay in the pot, so the build counts them as 0 without any source row. The flag on another id, or a match on this one, fails |
| `aliases` | error | An id without an entry or an entry without an id; a repeated or empty word; Arabic ك or ي; a shared word that is not accepted |
| `balance` | warning | All of these plus acids, water and ash add up to less than 90 or more than 105 g |
| `other-energy` | warning | `otherKcal` above 5 |
| `cooked` | warning | Factor and BLS cooked entry differ by more than 15% |

A warning stops the build unless the match excuses that rule by name (`excuses`), so one reason never covers a second finding. An `other` row may state `organicAcids` in grams, counted at 3 kcal.

`energy` cannot catch a wrong BLS match, because we calculate the energy from the same numbers. `published-energy`, `expected` and `state` do that job. The word rule was tried on the 108 vegetable, meat and fish entries named in the errata: it agreed with the preparation digit in 107; the exception is a pâté baked in pastry. In the app `energy` is the main guard, since the user types both sides. WP12 may let the user override it; the caller decides that, not the rule. Tolerances are starting values; loosening one after the download needs a written reason.

**A version's seed** holds `id`, `name`, `versionOf` and `lactose`; the build takes everything else from the ordinary food and marks it, see "Values a pack can settle".

**Changing the list later.** An id is never renamed, reused or deleted. A food that is no longer wanted gets `retired: true`, so old plans and stock still resolve.

## Build steps

1. `check.ts`, `AISLES`, `FAMILIES` and the id list with tests; WP3, WP4, WP11 and WP12 can use these at once. *Needs WP1's `src/domain` types and test setup; until then a copy of the contract types and `node --test` in scratch. WP12 needs only this step.*
2. Reader, parser and `build.mjs`, against an invented workbook made by the test. *Parallel with 1 and 3.*
3. Seeds and `ranges.json` in four groups: produce; meat, fish and dairy; grains, cans, baking and breakfast; the rest. *Parallel, one file per aisle, no BLS needed.* Each group first checks in two chains that its "ohne …" versions exist. Opus reviews ranges and names against this plan.
4. `aliases.ts` for all ids, drafted by Sonnet, checked by Opus and then by a fluent Persian reader. *Parallel; needs only the ids. Early, since WP8, WP11 and WP12 start from it.*
5. **Gate: ranges fixed.** The download is approved and the file checked (see "Facts checked"). Commit the hash (`ARCHIVE_SHA256` in `lib/bls.mjs`) and `ranges.lock.json` before anyone looks up values. Tests use 15 rows marked `invented`.
6. Candidates, Haiku, Opus, open cases.
7. Build, resolve all findings, spot-check 20 random ids by hand against the workbook.

## Tests

| Done when | Test |
|---|---|
| Every value traces to a BLS code or named source | Every id has a source for each filled field. Every BLS code exists in the extract, and all five nutrients equal it. Removing one source or changing one value by 0.5 g must fail. |
| | `build --check`: the committed files equal a fresh build |
| Energy check flags bad items | Planted faults, each caught by the named rule: fat ×10, kJ stored as kcal, protein and carbs swapped with fat, cooked rice under a dry id, boiled carrot under a raw id. Vinegar, wine and kohlrabi pass. |
| Import is safe | Invented workbook: reordered columns work; missing column, unknown mark, wrong count and wrong hash stop; `-` never becomes 0 in a main nutrient; `TR` does; comma text and numeric cells give the same result; `<LOD or <LOQ` counts as a trace; the folder inside the archive may have any name; split multi-byte letters survive |
| Other sources are converted | Invented row by difference: protein 8, fat 10, carbohydrate 15, fibre 6 gives carbs 9 and 170 kcal, not 194. The same row without fibre, or without `carbMethod`, is refused |
| About 200 ingredients with all fields | The id list equals the list in this plan; every aisle is used; every id in WP3's appendix exists |
| Usable in the app | `check.ts` bundles without `sources.json`, seeds or Node modules. An own ingredient with a UUID and label values passes; the same with kJ typed as kcal fails; a label without fibre passes only with `fibreKnown: false` |
| Pieces and freezing | `pieceStep` equals the table; egg: `gramsPerPiece × edibleShare` is 55 ± 0.5 g; mince, stewing meat and bread have `frozen`; eggs, yoghurt and frozen peas do not. Planted faults fail: share 0.09 for 0.90, a piece ten times too heavy, a loose pack that differs from the piece, a range widened after the lock |
| Raw animal foods | The 19 ids, no others. `tuna-can` with the mark fails; `trout` without it fails; cooked chicken under `chicken-breast` fails on name and on protein |
| Families | Members equal the table. Planted faults fail: a family with one member, an unknown family, a missing label. An invented mixed sauce with a family link is caught by the table; retiring one of two members still passes |
| One alias list | Every id has an entry and every entry an id. Planted faults fail: unknown id, a word added to a second id, an Arabic ك. An accepted clash passes, and removing it from the accepted list fails. 40 fixed spellings, 10 each in German, English, Persian and Latin Persian, lead to the right id or ids |
| Labels | All 211 ids equal the table; removing one label or one "ohne …" fails. The labels of every WP3 dish equal WP3's table |

**Spot check of step 7.** 20 of the 172 ids with a BLS row, drawn with Python's `random.Random(20261231)` from the sorted ids, compared cell by cell with the data workbook by a second reader that shares no code with ours (Python's `zipfile` and XML parser). Row is the sheet row; the nutrients are the cells of columns M, P, S, V and Y: protein, fat, carbohydrate, fibre, alcohol.

| Id | Code | Row | Protein / fat / carbs / fibre / alcohol | Published kcal | Ours | Result |
|---|---|---|---|---|---|---|
| `honey` | `S121000` | 39 | 0.38 / 0 / 78.557 / 0 / 0 | 318 | 315.748 | equal |
| `jam` | `S132000` | 1655 | 0.4 / 0.2 / 56.3 / 1.1 / 0.2 | 234 | 234.534 | equal |
| `yoghurt-1-5` | `M141200` | 688 | 5.035 / 1.6 / 6.046 / 0 / 0 | 62 | 62.414 | equal |
| `apple` | `F110100` | 238 | 0.424 / 0.5 / 11.7 / 2.275 / 0.019 | 58 | 58.084 | equal |
| `prawns-frozen` | `T753200` | 3638 | 18.6 / 1.44 / 0 / 0 / 0 | 87 | 87.36 | equal |
| `ham-cooked` | `W424000` | 993 | 22.5 / 3.7 / 0.74 / 0 / 0 | 130 | 130.079 | equal |
| `bell-pepper` | `G543100` | 18 | 1.025 / 0.2 / 6.19 / 2.2 / 0 | 36 | 36.02 | equal |
| `tahini` | `Q901000` | 391 | 18 / 56 / 0.7 / 8.2 / 0 | 595 | 595.2 | equal |
| `lamb-shoulder` | `U837100` | 946 | 18.6 / 13 / 0 / 0 / 0 | 191 | 191.4 | equal |
| `cucumber` | `G520100` | 525 | 1.062 / 0.2 / 1.97 / 0.9 / 0 | 16 | 16.508 | equal |
| `chicken-breast-sliced` | `W561000` | 1292 | 23.02 / 1.63 / 0 / <LOD / <LOD | 107 | 106.75 | equal |
| `cherry-tomato` | `G561100` | 294 | 0.95 / 0.11 / 3.25 / 1.3 / 0 | 22 | 21.551 | equal |
| `apple-sauce` | `F923900` | 588 | 0.4 / 0.27 / 14.07 / 1.14 / 0.019 | 63 | 63.427 | equal |
| `oat-drink` | `C660000` | 226 | 0.74 / 1.01 / 4 / 0.45 / 0 | 29 | 28.95 | equal |
| `sauerkraut` | `G345902` | 289 | 1.15 / 0.41 / 2.37 / 3.95 / 0.32 | 34 | 34.133 | equal |
| `saithe-frozen` | `T207200` | 898 | 17.75 / 1.1 / 0 / 0 / 0 | 81 | 80.9 | equal |
| `toast-bread` | `B314000` | 535 | 8.29 / 3.59 / 46.8 / 3.947 / <LOD | 261 | 261.224 | equal |
| `gouda` | `M402600` | 353 | 22.47 / 31.58 / 0 / 0 / <LOD | 379 | 378.627 | equal |
| `lemon` | `F601100` | 1032 | 0.7 / 0.4 / 3.16 / 1.29 / 0.021 | 40 | 39.797 | equal |
| `savoy-cabbage` | `G343100` | 625 | 2.779 / 0.32 / 4.1 / 2.8 / 0 | 37 | 36.589 | equal |

## Risks and known limits

- Natural variation, brand and fat trimming easily exceed our 1% tolerance. The tolerance proves arithmetic, not truth.
- Persian rice is soaked, part-boiled and steamed with fat; the boiled-rice factor is only a guide. Weigh the pot.
- Pack sizes age. WP8's receipts will show the real ones.
- The Persian aliases need a fluent reader's check before the package is accepted.
- Someone who buys another brand of broth or sausage may get milk or gluten that the label does not show. The "ohne …" on the list and "check the pack" are the only guard.
- BLS 4.1 will change energy values. Re-import with a new hash; our recalculated energy should barely move.
- Not verified: the freezing times; the piece weights themselves, and that USDA's portion weights mean the edible part; whether BLS separates all the variants named above (tried for 22 ids); USDA's licence and refuse table layout (its site did not answer the reader), and the FoodKeeper values themselves (its catalogue entry states CC0).

## Contract change requests

**Lactose-free versions:** 12 products with `versionOf`, the groups in `lactose`, aliases: [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** `chicken-leg` and the field `meat`, step A1: [cook-around.md](cook-around.md).

None.

## Questions for the owner

Decided by the owner on 2026-12-30: 1 is approved and the archive is downloaded and checked. For 2 the recommendation applies.

1. **BLS archive:** done. `BLS_4_0_2025_DE.zip` from https://blsdb.de/download, CC BY 4.0.
2. **May we also download two free US government data sets?** Standard Reference "SR Legacy" from https://fdc.nal.usda.gov/download-datasets for edible shares (size not verified), and `foodkeeper.json` from fsis.usda.gov for keeping times (size not verified; the server refused a plain request). Recommended: no; look up the roughly 60 and 100 values on the public pages instead.

## Ingredient list

Ids are fixed; additions are allowed. `stockUp` is true for the whole last row and false everywhere else. State is part of the meaning: `-dry` is dried, `-can` is drained from a can or jar.

| Aisle | Ids |
|---|---|
| `produce` (46) | onion, red-onion, spring-onion, leek, garlic, potato-waxy, potato-floury, carrot, celeriac, celery, kohlrabi, white-cabbage, red-cabbage, savoy-cabbage, cauliflower, broccoli, brussels-sprouts, spinach, lettuce, cucumber, tomato, cherry-tomato, bell-pepper, chilli, courgette, aubergine, hokkaido-squash, green-beans, mushrooms, radish, beetroot, white-asparagus, parsley, coriander-leaf, dill, mint, chives, basil, apple, banana, lemon, orange, pomegranate, avocado, iceberg-lettuce, leaf-salad |
| `bakery` (6) | mixed-rye-bread, wholemeal-bread, toast-bread, wheat-roll, flatbread, lavash |
| `meat` (24) | beef-mince, mixed-mince, lamb-mince, beef-stewing, beef-roulade, lamb-shoulder, lamb-shank, pork-shoulder, pork-loin, pork-neck, kassler, bacon, ham-cooked, bratwurst, wiener-sausage, chicken-breast, chicken-breast-sliced, chicken-thigh, chicken-whole, turkey-breast, salami, pork-tenderloin, pork-leg-roast, beef-rump |
| `fish` (3) | salmon-fillet, trout, smoked-salmon |
| `dairy` (35) | egg, milk-1-5, milk-1-5-lactose-free, milk-3-5, milk-3-5-lactose-free, oat-drink, yoghurt-1-5, yoghurt-1-5-lactose-free, yoghurt-3-5, yoghurt-3-5-lactose-free, greek-yoghurt, greek-yoghurt-lactose-free, quark-low-fat, quark-low-fat-lactose-free, cream, cream-lactose-free, sour-cream, sour-cream-lactose-free, creme-fraiche, creme-fraiche-lactose-free, butter, butter-lactose-free, gouda, emmental, parmesan, feta, mozzarella, mozzarella-lactose-free, cream-cheese, cream-cheese-lactose-free, spaetzle-fresh, potato-dumpling-dough, skyr, cottage-cheese, mountain-cheese |
| `grains` (16) | basmati-rice, parboiled-rice, round-rice, spaghetti, short-pasta, egg-noodles, pearl-barley, brown-lentils-dry, red-lentils-dry, yellow-split-peas-dry, chickpeas-dry, kidney-beans-dry, white-beans-dry, mung-beans-dry, pinto-beans-dry, couscous |
| `cans` (15) | chickpeas-can, kidney-beans-can, sweetcorn-can, chopped-tomatoes, passata, tomato-paste, sauerkraut, red-cabbage-jar, gherkins, olives, sour-cherries-jar, tuna-can, white-beans-can, capers, apple-sauce |
| `baking` (9) | wheat-flour, semolina, cornstarch, breadcrumbs, sugar, vanilla-sugar, baking-powder, dry-yeast, cocoa |
| `breakfast` (4) | rolled-oats, honey, jam, peanut-butter |
| `nuts` (8) | walnuts, almonds, sesame, raisins, dates, dried-apricots, prunes, pumpkin-seeds |
| `oils` (9) | rapeseed-oil, olive-oil, sunflower-oil, ghee, wine-vinegar, mustard, mayonnaise, tahini, vegetable-broth-powder |
| `spices` (14) | salt, black-pepper, sweet-paprika, chilli-flakes, caraway, cumin, cinnamon, turmeric, nutmeg, bay-leaf, marjoram, thyme, oregano, juniper |
| `frozen` (8) | peas-frozen, spinach-frozen, broad-beans-frozen, kale-frozen, berries-frozen, saithe-frozen, prawns-frozen, green-beans-frozen |
| `drinks` (4) | white-wine, red-wine, beer, black-tea |
| `speciality` (21) | saffron, dried-lime, barberries, sumac, pomegranate-molasses, verjuice, rose-water, golpar, advieh, cardamom, dried-mint, dried-fenugreek-leaf, dried-dill, ghormeh-herbs-dry, kashk, reshteh, pistachio-slivers, almond-slivers, orange-peel-slivers, broad-beans-dry, tamarind-paste |

Total: 222 ids. WP3's recipes use 109. The other 113 each have a named use:

| Use | Ids |
|---|---|
| Lactose-free versions, for the person who needs them ([lactose-free.md](lactose-free.md)) | milk-1-5-lactose-free, milk-3-5-lactose-free, yoghurt-1-5-lactose-free, yoghurt-3-5-lactose-free, greek-yoghurt-lactose-free, quark-low-fat-lactose-free, cream-lactose-free, sour-cream-lactose-free, creme-fraiche-lactose-free, butter-lactose-free, mozzarella-lactose-free, cream-cheese-lactose-free |
| Often on offer, so that the offer can be used (added 2027-01-01, matches checked by Sonnet) | avocado, iceberg-lettuce, leaf-salad, salami, pork-tenderloin, pork-leg-roast, beef-rump, skyr, cottage-cheese, mountain-cheese, couscous |
| WP3 reserve dishes | celery, apple-sauce, mayonnaise |
| Classic version or fresh form of a WP3 dish | lamb-shoulder, lamb-shank, lamb-mince, chicken-whole, spinach, green-beans, chickpeas-dry, kidney-beans-dry, white-beans-dry, pinto-beans-dry, pearl-barley, ghormeh-herbs-dry, dried-dill, advieh, cardamom, broad-beans-dry, pistachio-slivers, almond-slivers, orange-peel-slivers, mixed-mince, cherry-tomato |
| Persian family dishes (WP12): abghooreh, polo with sour cherries or prawns, mash polo, ghelyeh mahi, sholeh zard, fruit stews, ardeh, tea | verjuice, sour-cherries-jar, prawns-frozen, mung-beans-dry, tamarind-paste, chilli, chilli-flakes, rose-water, prunes, dried-apricots, tahini, sesame, lavash, golpar, sumac, ghee, basil, pomegranate, olives, black-tea, thyme, spring-onion, red-onion, beetroot |
| German family dishes (WP12): roasts, roulades, schnitzel, sausages, dumplings, red cabbage, sauerkraut, asparagus, bakes, baking | pork-shoulder, pork-loin, pork-neck, beef-roulade, bratwurst, wiener-sausage, potato-dumpling-dough, red-cabbage, red-cabbage-jar, sauerkraut, juniper, white-asparagus, cauliflower, broccoli, brussels-sprouts, red-wine, white-wine, beer, cream, creme-fraiche, vegetable-broth-powder, semolina, vanilla-sugar, dry-yeast, trout, egg-noodles |
| Everyday stock and swaps (WP8, WP11): pasta, pizza, bread and salad | toast-bread, chicken-breast-sliced (cooked, from the pack), spaghetti, passata, parmesan, mozzarella, oregano, olive-oil, sunflower-oil, cream-cheese, smoked-salmon, salmon-fillet, milk-3-5, yoghurt-1-5, greek-yoghurt, sweetcorn-can |

An id without a use is not added. Foods of the household that are missing are entered as own ingredients (WP12).
