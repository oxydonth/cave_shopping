# WP7: Offer collection

Goal: current food offers from Kaufland and Aldi Nord arrive in the household's own database without anyone doing anything, other shops can be typed in within minutes, and the app always shows when offer data is missing or old. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md), version 5. Runs on the home server of [WP-16](WP-16.md), writes through [WP-5](WP-5.md), feeds [WP-8](WP-8.md).

## 1. Findings (30 December 2026)
| Question | Result |
|---|---|
| Terms of use | Neither shop's imprint or offers-page footer contains or links general terms of use, and no ban on automated reading was found there. The sitemaps were not searched, so build step 1 repeats the check. This is not legal advice |
| Machine-readable rules | Both `robots.txt` files allow the pages used here, and the pages say `index,follow`. Kaufland blocks its store finder data (`klstorefinder`), so we never call it. German law (§ 44b UrhG) ties a reservation for online works to machine-readable form and requires copies to be deleted after use |
| Kaufland data | One script block `window.SSR['<uuid>'] = {…}` holds everything as JSON: 967 entries, 632 unique, this week plus part of next week |
| Aldi data | `__NEXT_DATA__` holds everything as JSON, start and end dates included. Next week: `https://www.aldi-nord.de/angebote-vorschau.html`, same format. **Item and section end dates often disagree:** 31 of 177 food items this week and 80 of 199 in the preview end 3 to 4 days later than their section. Nothing on the page says which is right |
| Kaufland branches | Offers and prices differ by branch. Public third-party code selects one with the cookie `x-aem-variant=<code>` and reads the branch's article numbers from `/.kloffers.storeName=<code>.json`; the page itself names that second address. Without a cookie the site is reported to guess a region from the IP address. Confirmed by the gate below |
| Crossed-out prices | Both shops mix their own former price with the maker's recommended price (UVP). Kaufland: 384 own, 40 "UVP". Aldi, two pages: 60 without a label, 150 "UVP". For multi-buy the crossed-out price covers all packs, like the price |
| Computing | A 3.4 MB Kaufland page and both Aldi pages, read and parsed in one Node 22 process on a desktop limited to 192 MB: under 0.1 s, peak 72 MB. Not measured on the server, and without network and database code |
| Trial of the rules below on the saved pages | Pack and price agree with the printed base price for 291 of 292 offers at Kaufland and all 315 at Aldi. All 7 multi-buy deals are read. No usable offer is dropped by the bounds; one without a normal price leaves only its card offer |

### Gate (31 December 2026)
Repeat it whenever a reader changes. Twelve requests in all, at least 5 s apart, with the user agent below; all answered 200, none redirected or refused. This is not legal advice.

| Chain | Checked | Result |
|---|---|---|
| Kaufland | `robots.txt`; sitemap (6296 addresses); imprint; links and meta tag of the offers page; response headers | **Allowed.** No rule matches the offers page or the branch list. No terms of use found or linked, no machine-readable reservation in what was read |
| Aldi Nord | `robots.txt`; sitemap index and its page sitemap (677 addresses); the "Teilnahmebedingungen & AGB" overview; imprint; response headers | **Allowed.** No rule matches the two offer pages. The overview lists only terms for charging stations and competitions, the imprint has no usage clause. The single terms pages behind the overview and the other three sitemaps (products, stores, help) were not read |

### Gate for Penny and Lidl (1 January 2027)
Same agent name, at least 5 s apart, no redirect and no refusal. Not legal advice.

| Chain | Checked | Result |
|---|---|---|
| Penny | `robots.txt`; sitemap index and its page sitemap (223 addresses); the imprint and the offers page, read earlier the same day | **Allowed.** `robots.txt` allows everything. The sitemap lists no terms of use for the website, only terms of competitions and privacy notes; none of these was read. The imprint has no word on automated reading |
| Lidl | `robots.txt` of `www.lidl.de`, the leaflet host and its data host; one leaflet page of next week; the data of that leaflet; the imprint, read earlier | **Allowed as far as read, but no reader:** the food offers are pictures |

What a Lidl leaflet holds as data (one leaflet, 66 pages, one request):
- A list of 152 products with title, brand, price and description: online shop goods, mostly not food, besides wine and spirits. No pack field and no dates per product; the leaflet has one date range.
- Per page the picture, a short description of it and a bag of single words for the search. Neither says which price or pack belongs to which food.
- The address of the data was not taken from the page's script: the leaflet host answers `robots.txt` with a web page, which counts as "not allowed" here, so nothing else was fetched from it. The data host has no `robots.txt` (404).
- A PDF of the leaflet is named in the data and was not fetched; the page does not offer it for download.

Lidl stays a shop with typed offers.

Kaufland branch test with two branches in different regions, neither the household's (food offers of sections 01 to 08 valid this week, counted by article number):

| Measure | Branch A | Branch B |
|---|---|---|
| Food offers | 330 | 322 |
| Share in its own branch list | 100% | 100% |
| Share in the other branch's list | 86.7% | 88.8% |

- **The cookie works:** 44 food articles stand only on page A, 36 only on page B. Of the 286 on both, 2 differ in price.
- **Limits of the branch check: 95% and 60% stay.** A foreign list matches clearly less than the own one, so an ignored cookie cannot reach `complete`, and coverage may be `complete` at 95% or more. A page of another region still matched 87%, so the 60% limit catches only a broken page or list, not an ignored cookie. One pair on one day.
- A page is 3.3 MB unpacked and about 245 kB as sent; the list about 39 kB. The size limits count unpacked bytes.

## 2. Design
### Decisions
| Decision | Reason |
|---|---|
| Read the embedded JSON, never the HTML tiles, never run page scripts | Exact dates and prices; no HTML parser needed |
| One Node process per chain and run, started by a systemd timer in a container (192 MB, 60 seconds), then gone | One shop's failure cannot affect the other, and nothing stays in memory beside the home automation |
| No web address, no secret key: the job logs in to PostgreSQL as `caveshop_offers` (password file from `/etc/caveshop/secrets`, never in an argument, variable or log), which may only run the three functions under "One run" | Nothing to call from outside; a broken job cannot read private data |
| **In doubt:** the earlier end date, `partial` instead of `complete`, and no withdrawal | A missed offer costs cents; an offer that does not exist costs trust |
| No branch code set: Kaufland is not fetched, status `unchecked` | A guessed region gives wrong prices |
| Nothing is replaced unless the new page passes all health checks | "Keeps the last good data" |
| Raw pages stay in memory only; no images or descriptions are stored, only hint words from a closed list | Legal duty, privacy, size |
| If a site refuses: stop, no workaround | We are a guest there |

### Files
| Path | Content |
|---|---|
| `server/offers/main.ts`, `job.ts` | The program, argument `kaufland`, `aldi-nord` or `penny`. `main.ts` connects as `caveshop_offers` (`DB_PASSWORD_FILE`, default `/run/secrets/db_offers`) and handles crashes; `runOfferJob(chain, { query, log, now?, fetch?, sleep? })` is the run: settings, due check, fetch, read, check, write. Only `fetch.ts` uses the network |
| `server/offers/fetch.ts`, `robots.ts` | `fetchPage(url, opts): Promise<{ text } \| { reason }>` with all limits below; `visitShop(chain, opts)`, the requests of one run in order, `null` without a request for Kaufland without a branch code; `mayFetch(robotsText, path): boolean`. WP8's private evaluation uses both |
| `server/offers/kaufland.ts`, `aldi.ts` | `readKaufland(html, branchList \| null, today): ReadResult`, `readAldi(html, week: 'current' \| 'next', today): ReadResult` |
| `server/offers/penny.ts` | `readPenny(html, today): ReadResult` |
| `server/offers/pack.ts` | `parsePack(text): Pack \| null`, `parseBase(text): Base \| null`; for the readers `resolvePack({ text, priceCents, packCount, base, drainedGrams? }): { pack, compared, agreed }`, which also does the pack rules that need a price. No imports; the entry screen uses it too |
| `server/offers/hints.ts` | `HINTS`, `type Hint`, `findHints(texts: string[]): Hint[]`, `readFat(title: string, texts: string[]): number \| undefined`. No imports; WP8 and the entry screen use it too |
| `server/offers/food.ts`, `health.ts`, `schedule.ts` | `isFood(chain, sections, item: { title, packText, base })`; `checkHealth(result, { foodCounts, today, week }): { reason: Reason \| null; thin: boolean }`; `isDue(state, today)`, `robotsDue(robotsAt, today)`, `coverage(page, thin, today): OfferCoverage[]`, one page at a time (`page` = `ReadResult` with `chain`, `week`, `checkedAt`), `withdrawIn(coverage)` |
| `server/offers/offer.ts` | What both readers share: `ReadResult`, `Reason`, `ReadError` (`noData` or `wrongWeek`, thrown by a reader), cleaning and checking of one offer, its id |
| `server/offers/testing/pages.ts` | Builds invented pages |
| `src/ui/offer-entry/` | `slot.tsx`, `messages.ts`, `quickLine.ts`, `EntryScreen.tsx`, `SourceStatus.tsx`, `SourceSettings.tsx`, `shops.ts` (`shopKey`, `activeShops`, pure) |

WP1's build turns `main.ts` into one file. All readers are pure. No new dependency: `pg` is already there, `fetch` is part of Node.

```ts
interface Pack { amount: number; unit: 'g' | 'ml' | 'piece'; loose: boolean }
interface Base { unit: 'g' | 'ml'; low: number; high: number }      // euros per kg or litre
interface ReadResult { offers: Omit<Offer, 'source' | 'fetchedAt'>[]; seen: number; food: number; noPrice: number;
  noPack: number; baseChecked: number; baseAgreed: number; branchMatched: number | null; badItems: number; unreadDeals: number }
type Reason = 'http' | 'refused' | 'tooSmall' | 'tooLarge' | 'timeout' | 'noData' | 'wrongWeek' | 'tooFew'
  | 'badPrices' | 'badItems' | 'branch' | 'robots' | 'robotsUnread' | 'interrupted'
  | 'preview';                 // this week is fine, next week failed
interface Run { state: 'ok' | 'failed' | 'refused'; reason: Reason | null; at: string; ms: number;
  robotsAt: string | null;     // set when robots.txt was read in this run
  withdrawIn: DateStr[];       // Mondays of the calendar weeks with `complete` coverage; missing offers are withdrawn only there
  offers: ReadResult['offers']; coverage: OfferCoverage[]; counts: Record<string, number> }   // third argument of replace_offers
```

### One run
1. `offer_job_config()` gives household, chain, branch code, state, last reason, last try, last `robotsAt`, failures in a row and the food counts of the last eight stored runs. Not due, switched off or refused: end with code 0, no request.
2. `begin_offer_run(household, chain)` records the try **before the first request**: last try, one more failure in a row, state `failed`, reason `interrupted`. It returns `false` if today (Europe/Berlin) already has a try; then the job ends. A killed or crashed run therefore stays visible and is not repeated the same day.
3. Fetch, read, check.
4. `replace_offers(household, chain, run)` replaces that state in one transaction. Exit code 0 once a result is stored, even a failed one, otherwise 1.

`replace_offers` upserts the offers, marks missing automatic ones as `withdrawn` only if their `validFrom` lies in a week of `withdrawIn`, and writes coverage and source status. Typed offers are never touched. A failed run changes only status and run log.

**One bad item never spoils the run.** Before writing, each offer is checked: control characters removed; price 1 cent to €500; pack 1 to 50,000; dates real, in order and at most 21 days apart; article number 1 to 20 letters, digits or hyphens; all numbers finite. What fails is dropped and counted in `badItems`.

### Being a considerate visitor
- **The shops see the household's own internet address,** as with any visit from home, at Kaufland together with the branch code. The owner decides this in WP-16; if not wanted, both chains become manual shops.
- **One request per page and run**, two pages per chain, 5 s apart, no images or scripts, no retry, no redirects followed. Due on Sunday, Monday, Wednesday and Friday: with `robots.txt` about 18 requests a week in total. After a failure the next day is tried too, at most three days in a row, then only the normal days.
- **`robots.txt`** is read first when the last reading is 7 days old. Rules for our name, otherwise for `*`; the longest matching rule wins; blank lines do not end a group. A ban on a page we use counts as refusal (`robots`). Status 404 or an empty file means no rules. An HTML page, or a file without a single line of a `robots.txt`, allows nothing: the run stops with `robotsUnread`. If it cannot be read, this run stops with `http`.
- Never more than one try per chain and day, also after a restart or a missed timer.
- Limits per request: 12 s in total, so three requests and their pauses fit into the 60 seconds, 6 MB unpacked (reading stops there), only `https`, only the two fixed host names.
- **Refusal:** 401, 403, 429, a ban in `robots.txt`, or a bot check. A bot check is an HTML page without the data block, or under 200 kB, that names a captcha, a challenge or denied or refused access; a small page without the data block and without such words is `tooSmall` the first time and a refusal the second time in a row. Then no further page is requested, the chain is switched off, and only a person can turn it on again in settings. Nothing is tried to get around it.
- User agent `household-offer-reader/1.0 (private, non-commercial)`. No repository link, since that would connect the public alias with a branch and an address. No browser disguise. Only the branch cookie is sent; none is kept.

### Reading Kaufland
1. `https://filiale.kaufland.de/angebote/uebersicht.html` with the branch cookie, then the branch list `/.kloffers.storeName=<code>.json`.
2. Find `window.SSR[`, take the text from the first `] = ` after it up to `</script>`, `JSON.parse`. Path: `props.offerData.cycles[].categories[].offers[]`. A missing step means `noData`.
3. Merge entries with the same `offerId`, collecting their category names. In the sample, repeats were identical.
4. **Branch check.** Share of this week's food offers whose `klNr` is in the branch list with overlapping dates:

| Share | Result |
|---|---|
| at least 95% | Matching offers are kept. Coverage may be `complete` |
| 60% to 95% | Matching offers are kept, coverage `partial` |
| under 60% | The page belongs to another region: failed, reason `branch`, nothing written |
| branch list missing or unreadable | All kept, coverage `partial` |

The list holds article numbers and dates but no prices, so it cannot prove that the prices are right. Only build step 1 can, by comparing two branches. If a page matches a foreign list as well as its own, the job could not notice an ignored cookie; then Kaufland coverage never rises above `partial`. The two limits are first guesses and are set from that comparison.

### Reading Aldi Nord
1. `https://www.aldi-nord.de/angebote.html`, then `…/angebote-vorschau.html`. If only the second fails, this week is stored with reason `preview`.
2. Parse the `__NEXT_DATA__` script, then parse the string `props.pageProps.apiData` again. Take the entry named `OFFER_GET`. `req.week` must be `current` or `next` as expected, else `wrongWeek`.
3. Products are in `res.algoliaDataMap`, sections in `res.categories[].content[]` (`title`, `productIds`); the section's `startDate` and `endDate` stand one level up, on `res.categories[]`. Some blocks have neither (banners), and some ids have no product. Skip both, and items with `isRecall` or without `isAvailable`.

### Reading Penny
One page, `https://www.penny.de/angebote`, holds this week and the next as JSON-LD: one `OfferCatalog` per section, each product with one `Offer`.

- `name` holds brand and product in one line; `splitBrand` of `src/prices/brand.ts` takes the words in capitals as the brand. `description` is the pack text with the base price; "1 I" is read as "1 l".
- The offer text "Nur mit App" gives `condition: 'app'`, never a normal price. Any other text is a condition that is not known: the price is left out and counted in `unreadDeals`.
- No former price is on the page, so `usualCents` is `null`. The end is the earlier of `validThrough` and `priceValidUntil`.
- No article number is given: `articleNo` is a short hash of the last part of the product's address.
- The page is read without a chosen store and offers to choose one to see everything, so Penny is never `complete` and nothing is withdrawn. Next week is shown too and is `partial` like Kaufland's.

### Field mapping
| `Offer` | Kaufland | Aldi Nord |
|---|---|---|
| `articleNo` | `klNr` | `objectID` |
| `brand`, `title` | `title`, `subtitle`; if `subtitle` is empty, `title` is the product and there is no brand | `brandName`, `name` |
| `priceCents` | `Math.round(price * 100)` | same, from `promotionPrices[0].priceValue` |
| `usualCents` | `formattedOldPrice` if it is a plain number; with "UVP" or anything else `null` | `strikePrice.strikePriceValue` if there is no `strikePrice.strikePriceLabel`; with any label `null` |
| `packText` | `unit` | `salesUnit` |
| `validFrom`, `validTo` | `salesFrom`, `salesTo` (weekend offers already carry just their day) | later of `validFromLocalDate` and the section's `startDate`; **earlier** of `validUntilLocalDate` and the section's `endDate` |
| `hints` from | title, subtitle, `detailDescription`, pack text | name, short and long description, pack text; `isFreezing` adds `frozen` |

- `usualCents` is for all `packCount` packs, exactly as printed. It is dropped if it is not above `priceCents`. The card offer uses `loyaltyFormattedOldPrice`.
- Texts: decode entities, turn `&#x2028;` and line breaks into spaces, trim, cut at 120 characters. They are shown as plain text only.
- **End dates:** if the new week's page still lists an Aldi item, it gets that section's dates as a new offer, so a real longer offer returns on Monday by itself. The same rule repairs one item dated a year too early. If no end date exists, set `validToAssumed`. **An assumed end is marked and never later than what the page says:** an Aldi offer with the item's or the section's end missing counts for its first day only; a Kaufland offer without `salesTo` ends with `dateTo`, at most on that Saturday, and without it on its first day.
- **Article numbers:** Kaufland writes a few with "_", stored as "-". The branch list is compared as written.
- **In doubt, left out:** an Aldi price label that names a condition ("3 für 2", "App") and a card price that is unreadable or not below the price count as unread deals; an offer stated in two ways is a bad item. A drained weight that is not one number of grams leaves no pack.
- **Id:** UUID v5 as in WP-5, from chain, article number, start date and condition. A second run updates instead of duplicating. Deposit is never part of the price.

| Card and multi-buy prices | Result |
|---|---|
| `loyaltyFormattedPrice` ("1.29*") | Second offer with `condition: 'card'`. If `price` is 0, only the card offer exists |
| `bbyMessage` is a **list of two texts**: `["4 Stück", "entspr. pro Becher 0.75"]` | `price` is the total for four. `condition: 'multiBuy'`, `packCount: 4`, `priceCents` for all four |
| `["5 + 1 gratis", "entspr. pro Riegel 1.50"]` | `packCount: 6` |
| Any other form, or `price` ÷ `packCount` differs from the "entspr." value by more than 1 cent | Offer dropped and counted in `unreadDeals`, never guessed. One unread food deal makes that week `partial` |
| `bonusbuy: true` with neither `bbyMessage` nor a card price | An unread deal: the price is left out, it may be a total |

### Hints
WP8 needs words such as "vom Jungbullen" that stand only in the description. Descriptions are not stored, so the job keeps the ids it finds from this closed list. `HINTS` maps each id to German word beginnings or phrases.

| Group | Ids |
|---|---|
| Species | `beef`, `veal`, `pork`, `lamb`, `chicken`, `turkey`, `duck`, `goose`, `game` |
| Cut | `shoulder`, `leg`, `neck`, `loin`, `fillet`, `belly`, `breast`, `boneless` |
| State | `frozen`, `raw`, `cooked`, `ownJuice`, `sugared` |
| Processing | `seasoned`, `refined`, `marinated`, `breaded`, `smoked`, `cured`, `sliced`, `grated`, `peeled`, `vegan` |
| Potatoes and pasta | `waxy`, `mainlyWaxy`, `floury`; `spaghetti`, `penne`, `fusilli`, `farfalle`, `tagliatelle`, `macaroni`, `lasagne`, `soupPasta` |
| Several kinds | `assorted` ("versch. Sorten", "verschiedene Sorten") |

- Text is lower-cased and split into words. A beginning fits any word starting with it ("schweine" fits "Schweinelachse"); the longest entry wins, so "vorwiegend festkochend" is not also `waxy`.
- After "ohne", "nicht", "kein", "nie", "weder", "statt", "frei von" or "un-" the next word gives no hint, also behind words such as "vom", and so do further words of the same group joined to it. "mit und ohne Knochen" gives no `boneless`; "ohne Knochen" is itself the phrase for `boneless`.
- "natur oder mariniert" gives `marinated`: WP8 then asks. The result is sorted and without repeats. Adding an id needs a change in WP8's rules too.

### Fat content
`fatPercent` is read by `readFat` from title and descriptions, before the descriptions are thrown away.

1. A value is a number directly before `% Fett` or `% Fettgehalt`: "3,5 % Fett", "nur 5 % Fett", "mind. 3,5 % Fett".
2. **Fat in dry matter is skipped:** "45 % Fett i. Tr.", "in Tr.", "in der Trockenmasse". It is far above the real fat content. "30 % weniger Fett" is not a value either.
3. **No single value, no result:** a range or choice ("7 - 31 %", "1,5 oder 3,5 %"), a limit ("max. 1 %", "weniger als 1 %"), two different values, or a list of varieties in which not every line has the same value.
4. Without any such value, a lone percentage in the **title** counts if the title contains Milch, Joghurt, Kefir or Sahne ("Milch 3,5%"). Not for Quark and cheese, where it usually means dry matter.
5. **In doubt, none:** only a mark, a size, a bracket or a few harmless words may follow "% Fett" ("30 % Fett reduziert" gives nothing). A title percentage counts only up to 45, with nothing but a mark or size behind it, and not for plant drinks.
6. Bounds: 0.1 to 100. Otherwise the field is left out. Words such as "Vollmilch" or "fettarm" are never turned into a number; WP8 asks.

On the saved pages 40 offers mention "% Fett", 27 of them only as dry matter. Four get a value, checked by eye: 1.8, 8.5, 1.8 and 5. None is wrong. The other nine, with a range, a limit or several varieties, correctly get none.

### Pack sizes
Remove a leading "je" and "z. B.", use the part before "oder", then take the first rule that fits. **The rest must be read completely:** a word or number left over ("4 Becher je 125 g", "6er-Pack à 0,33 l", "1 500 g") gives `null`.

| Text | Pack |
|---|---|
| `je kg`, `kg-Preis` | 1000 g, `loose` |
| `je 100 g` (counter) | 100 g, `loose` |
| `z. B. 500 g`, `z. B. 1.000 g` | 500 g, 1000 g, both `loose`: every piece weighs something else |
| `z. B. 1.000` without a unit | 1000 g, `loose`, only if price and base price per kg confirm it, otherwise `null` |
| `je 1-kg-Netz`, `250-g-Schale`, `0,5-l-Fl.` | the amount in g or ml |
| `4 x 125-g-Packg.`, `4 St. = 500-g-Packg.` | 500 g; weight wins over count |
| `150 - 180-g-Packg.`, also with a dash of any length, "bis" or "/" | 150 g, the smaller size, so a price per kilogram is never too good. "1/2" is not a range |
| `6er-Packung`, `10-St.-Packg.`, `2 Paar`, `Stück` | pieces |
| `Packung`, `Becher` with a base price | price ÷ highest base price ÷ `packCount`, rounded to 5 g, under 50 g to 1 g, under 20 g `null`: the printed price is rounded to cents |
| anything else | `null` |

A jar or tin (Glas, Dose and their compounds) has a pack only where a base price of the same kind of unit agrees with it: its printed weight may be the gross one.

With g and ml, a point before three digits groups thousands ("1.000 g"); with kg and l it is a decimal point. A drained weight replaces the pack weight, because the printed base price refers to it. Then `priceCents` ÷ `packCount` ÷ pack is compared with the printed base price (3% tolerance). On disagreement the pack becomes `null`; the offer stays.

### Food filter
- **Kaufland:** category numbers 01 to 08 are food. Categories 09 to 12, fireworks and `_NF` are not. An offer found only in promotion or next-week categories is kept if it has a weight, a volume, a base price per kg or l, or the unit `je Stück`.
- **Aldi:** sections with known food words (Obst, Fleisch, Fisch, Wochen-Angebote, Wochenend-Angebote, tiefgekühlt, Haltbare, Snacks, Getränke) are food. In any other section an item needs a base price per kg or litre.
- **Both:** a word list then removes cleaning agents, cosmetics, pet food, plants, flowers, candles and fuel. When unsure, keep: an extra offer matches no ingredient in WP8, a lost one is invisible.

### Health checks and coverage
| Check | Fails when |
|---|---|
| Answer | not 200, not HTML, under 200 kB, or over a limit above. A failed branch list alone only means `partial`, unless it is a refusal |
| Structure | JSON path missing, wrong week |
| Amount | current page: food offers under 40, or under 40% of the median of the last eight stored runs. Aldi preview: under 20 |
| Prices | over 10% without a price, or under 90% agreement with the base price (from 20 comparisons) |
| Items | over 10% in `badItems`; no offer valid in the page's week (this week, for the preview the next) is `wrongWeek` |

A single bad item makes a week `partial`; watch in real use how often that happens.

**Food count:** amount and thinness count the food articles with an offer in the page's week (`weekFood`), so a page read in a later week fails. A run stores this count.

**Thin page:** 40% to 80% of the median, or fewer than two stored runs to compare with. Its offers are stored, coverage is `partial`, nothing is withdrawn. Thin runs count in the median, so a lasting change becomes normal after two to three weeks.

After a failure the old offers stay and expire by their own dates. Every reader of offers must filter `validFrom <= day <= validTo`; `src/sync` already leaves out withdrawn ones.

**Offer weeks are calendar weeks,** Monday to Sunday, whatever day the household's planned week starts on. **Coverage** is written per chain and day, today to the end of the weeks read, with `checkedAt`. A week is `complete` only if the page passed every check, is not thin and, at Kaufland, passed the branch check, and if nothing is missing: no unread deal, no unreadable or unpriced item, no empty food category, at most 35% of offers without a base price to check, 10% without a pack and 5% with an assumed end. Kaufland's next week is always `partial`, because its preview is incomplete. Otherwise `partial`; no row means `unchecked`. A failed run never changes coverage.

### Keeping the branch private
- The code sits only in the private `chains` table. The user copies the four digits from the address of their branch's page on Kaufland's website; the app accepts `DE` plus four digits and offers no search.
- It also goes into the private word list of WP0. Fixtures use `DE0000`. Campaign numbers inside `offerId` and `offerCategoryId` can reveal a region, so they are neither stored nor copied into the repository.
- The container's local log gets one line per run: chain, reason, counts, milliseconds. Never the code, a web address, a title or an error's text. `main.ts` first installs handlers for uncaught exceptions and rejected promises that print only the chain and `crash` and end with code 1, because Node would otherwise print a stack with the address. WP-16's status page shows only chain, state and time.

### In the app
- `SourceStatus`: per shop "142 food offers, checked today", or a warning with reason, date of the last good data and "Enter offers". Shown in settings and on the entry screen; WP10 places it on its screens.
- It warns when the last attempt failed, the chain is switched off, or the last good run is over 60 hours old.
- `SourceSettings` fills WP6's `SettingsSection` and is the only place where shops are edited (`Shop`, table `chains`, saved with the port's `rows` change). Kaufland and Aldi Nord are offered with a reader; **"Add another shop"** asks only for a name and creates a shop with typed offers. Per shop: name, on or off, "We have the card", "We use the app", and for a shop with a reader automatic or typed, "Turn on again" (sets `chains.resumed_at`) and at Kaufland the branch code, with the remark that the shop sees the home internet address.
- The key `chain` is made from the first name (small letters, digits, hyphens; a short hash if it has no Latin letters) and never changes, so renaming keeps offers and prices. A name that gives an existing key opens that shop instead. Shops are switched off, not deleted.
- **At most 5 shops are on:** the sixth switch says "Turn one off first". If two phones offline switch on more, `activeShops(shops): Shop[]` returns the first five by `chain`, for WP10's comparison too, and settings ask to turn one off.

### Manual entry
1. The top bar sets shop, dates (default: Monday to Saturday of the calendar week with the next shopping day; one tap for the week before or after) and stays fixed for all entries.
2. One text field: `Möhren 500g 1,29`. A preview shows title, pack, **price per pack and total**. Enter saves, clears the field and keeps the keyboard open.
3. `parseQuickLine(text)` runs WP14's `normalizeDigits` first, so Persian digits work. Then in this order, each step removing what it used:
   - `2x` directly before a price: two packs at that price each, so the total is doubled. `3 für 2,00`: the total for three. Both set `packCount` and `multiBuy`; a tap on the preview switches between "each" and "together".
   - `/kg`, `/l`, `/100g`: loose goods, that amount.
   - a number with a unit (`1,25l`, `4x150g`, `10 Stück`): the pack, by `parsePack`. It is never a price.
   - a number before `%` stays in the title and is never a price.
   - a number with two decimals or before `€`: the price. None or more than one left: it asks and saves nothing.
   - the rest is the title, in any of the three languages.
4. **Suggestions while typing:** ingredient names and WP2's `aliases` in all three languages, own ingredients, then earlier entries of that shop. A chosen name becomes the title, so WP8 matches it without asking. Only a name shared by several ingredients (WP2's `sharedAliases`, such as "Dill") is asked once.
5. Buttons per entry: card, app, weekend only. Card or app on a shop where it is off asks once whether to switch it on. Under "more": usual price, for all packs. `hints` and `fatPercent` come from the title.
6. The list below allows edit, delete and undo. A possible duplicate (same title and dates) is pointed out, not blocked.
7. Coverage is `partial` after the first entry. "I entered everything we buy" sets `complete` for those days. `checkedAt` is the time of the last entry or confirmation.
8. **Typing for a shop with a reader** is always possible, for example after a failure. `src/sync` joins both: the typed offer wins over an automatic one for the same product and days, and coverage is the better of the two. A confirmation covers only the days chosen in the top bar.

Entries go through WP5's outbox, so this works offline. Target: 15 offers in 4 minutes. If WP14 has released a language for this slot, German and Persian texts are drafted with the English ones.

### What step 3 must guarantee
- **One try per chain and day,** recorded atomically before the first request (`begin_offer_run`), also across restarts and two starts at once.
- **A refusal on any request,** not only the first (the branch list and the preview too, and a ban in `robots.txt`), switches the chain off.
- A ban in `robots.txt` stores no reading time, so the run after "Turn on again" reads it anew.
- Only stored pages carry `counts.food`, the history of the health check. Offers that start more than 60 days from today are not handed in.
- **The UUID namespace** in `offer.ts` is agreed with WP5 before the first real run: changing it later duplicates offers.

### Aldi Nord's own range (added 2 January 2027)
So that normal prices come by themselves, `node offers.mjs prices aldi-nord` reads once a week robots.txt, the sitemap and the category pages of food (some 45 requests, 6 s apart, the offer job's limits, stop at the first refusal, which stops the offer job too). Of each product the price outside offers is taken: a lasting price as it stands, of an offer only the shop's own old price, nothing of goods of a season or of a few days. The rows (`shop_prices`, written by the server) are matched on the phone like offers; certain ones are known prices of that shop with source `shop` and their day, after a receipt of a later day and before leaflets. Nothing is deleted for being missing: a price goes out by its age. A run with under 300 products or under 70 % of the usual number stores nothing. Both jobs ask a shop once per run and store the result for every household (Kaufland once per branch), and a refusal stored for one household holds for all until someone turns the shop on again. The price job also stores nothing, with the run's state `jumped`, where more than 5 % (and more than 3) of the known articles moved by a factor over 1.5, or more than 2 by 5 or more; the limits come from the saved pages (see `PRICE_LIMITS`). It compares with rows of the last 35 days, so a lasting change gets through in the end. A pack is never weighed by the price per kilogram against a weight the text names. Open: a timer for this job (WP-16), other shops.

**Our list** (`src/prices/known/aldi-nord.json`) names the products we looked at, each with our food or none of ours; an entry holds while title and pack are unchanged, wins over the matcher and gives way to a household's own answer. A food still missing after the category pages is looked for on the single pages the list names, at most 40. Shop prices never raise a question: what neither the list nor the matcher is sure of is not used. Questions stay for offers.

**Reported prices** (`src/prices/open/open-prices.json`) are Open Prices data (Open Food Facts, ODbL 1.0), summed up per food: the middle price over German shops of the last year with their number and newest day, and per shop of ours the last one. A food counts from three reports on (with one or two the middle was off by a factor of 1.5 against known shelf prices, our own guess by 1.16). Rows further than a factor of 1.8 from the middle, organic goods and unclear packs are left out; a shop's last report is believed only within a factor of 1.5. No user, proof or place is stored. The price book takes them as `open: openPrices`: a shop's price for 90 days unless we have a fresh or newer one of our own there, beside the other sizes; elsewhere an estimate before our invented one. The quote carries the number of reports (`reports`). It is data in the repo, renewed before a release with `tools/open-prices/build.ts` (at most 40 requests to datasets-server.huggingface.co).

Coverage of the 222 foods (2 January 2027): 102 with a published price, 2 with a reported one, 3 with a median only, 115 with our guess alone; of the 114 foods our recipes use 60, 2, 2 and 50. No screen reads the price book yet.

## 3. Build steps
1. **Gate, before any code:**
   - Search both sitemaps for a terms page and read it, read `robots.txt` again. If automated reading is forbidden, that chain gets no reader and appears as a manual shop.
   - Kaufland, four requests in all: page and branch list for **two branches in different regions, neither the household's**. The cookie works if some article numbers have different prices or are missing on one page. Compare each page with both lists to set the limits of the branch check. If the two pages are equal, the cookie is unproven: repeat once with another pair, then make Kaufland a manual shop.
   - The result goes into this plan as numbers only, never naming a branch or region. The gate is repeated whenever a reader changes.
2. `pack.ts`, `hints.ts`, `food.ts` and the invented pages. `hints.ts` first, since WP8 needs it. Then in parallel: (a) Kaufland reader, (b) Aldi reader, (c) fetch, health and schedule, (d) entry screen with WP6's fake port, once it exists.
3. `main.ts` with WP5's functions; until then a fake writer. WP-16's timers run dummy jobs until this step.
4. First real runs on the server, started by the owner. Read time and peak memory from the container and compare 20 offers per chain with the website by hand, for Aldi including five whose end dates disagree, with the shelf label if possible. Results stay out of the repository and out of chats.
5. Connect `SourceStatus` and `SourceSettings`.

## 4. Tests
All pages are invented: made-up brands, articles and ids, built by code. Requests go to a test server on the same machine, never to a shop.

| Done when | Tests |
|---|---|
| Changed or empty page warns and keeps data | Empty page, missing marker, renamed field, cut-off JSON, 10% of the usual offers, prices ten times too high, wrong week, 500, timeout: each gives its reason, writes no offer and leaves coverage alone. The status component shows the warning. Only the preview fails: this week is new, next week's old offers stay |
| `complete` is earned | **45% of the usual offers:** stored, `partial`, nothing withdrawn; 85%: `complete`, missing ones withdrawn. Branch share 97%, 80%, 50% and no list. One unread deal gives `partial`. First run ever gives `partial` |
| Bad items and crashes | `\u0000` in a title is removed. Price `1e999`, pack 0, reversed dates, article number of 200 characters: only that item is dropped. The rest is stored in a real PostgreSQL. A run killed after the first request: state `interrupted`, second start the same day sends nothing |
| Considerate visitor | The test server counts: two requests per run, none when not due, none on a second start the same day, no retry after 500, no second request after 403, none in later runs until resumed, no redirect followed; tries on three days after a failure, not on a fourth. `robots.txt` once in 7 days; a new ban stops before the page; a ban on other paths does not; blank lines inside a group. Captcha page: refused at once; small unknown page: refused the second time |
| Expired offers never count | **Item ends Wednesday, section ends Saturday: gone on Monday,** back if the new page lists it. Weekend-only offer on Friday, Saturday, Sunday; year-long date; missing end date; turn of the year; summer time change |
| Prices are right | Card price, card price with `price: 0`; deals as lists of two texts, with the crossed-out price for all packs; "5 + 1 gratis"; a plain string, an unknown text and a wrong "entspr." value are dropped and counted; `usualCents` `null` for UVP and for unknown labels; every row of the pack table; base price disagreement gives `null`, also for a deal |
| Hints | At least one phrase per id; "ohne Zuckerzusatz" gives no `sugared`; "vorwiegend festkochend" gives only `mainlyWaxy`; every id used in WP8's lexicon exists here; no description text reaches the writer |
| Fat content | Every phrase in the rules above, with comma, point and missing space; dry matter alone gives nothing, beside a real value the real one; 0 and 350 give nothing; typed `Milch 3,5% 1l 1,09` gives 3.5, pack 1 l, price €1.09 |
| No duplicates | Same offer in three categories; two runs give the same rows; a missing offer is withdrawn, a typed one stays |
| Food filter | One example per rule, including a cucumber found only in a promotion category |
| Runs on the home server | The built file reads an invented 3.5 MB page with a 192 MB limit in under 60 s including database; a 7 MB answer is stopped. As `caveshop_offers`, reading any table directly fails |
| Privacy | With every error forced, including an exception and a rejected promise outside all handlers whose texts contain them, the output never contains the code `DE0000`, a web address or a title |
| Shops | Add, rename (key and offers stay), same name twice, switch off; a card offer counts only after "We have the card"; the sixth shop is refused; six after syncing two phones: the same five on both |
| Manual entry | 25 quick lines including Persian digits, `Cola 0,99 1,25l` (€0.99), `Butter 2x 1,29` (€2.58 for two), `3 für 2,00`, `1,29/100g` and `Milch 1,09 0,99` (asks); 15 entries offline arrive after reconnecting; a person times 15 entries on a phone |

## 5. Risks and known limits
- Both sources are undocumented and can change any week. The checks notice it; manual entry bridges the gap.
- A page that changes meaning but still looks healthy gets through. The base price comparison catches most price and pack errors.
- Branch selection rests on an undocumented cookie (confirmed in step 1). If it stops working, the branch check notices most of it: coverage drops to `partial`.
- Aldi offers that really run into the next week are missing from Sunday until Monday's run.
- If the server is off or busy at the start time, that run is skipped and the data gets older. The app shows its age.
- The filters and hint words were tuned on a New Year week. Unknown section names fall back to the base price rule.

## 6. Contract change requests
**Lactose-free versions:** the hint `lactoseFree` and a tick in the entry form: [lactose-free.md](lactose-free.md).

None.

## 7. Questions for the owner
None block building. Whether the shops may see the home internet address is question 4 in WP-16. The branch code is entered in the app later and must not be posted in chat, issues or here.
