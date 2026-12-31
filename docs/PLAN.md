# Meal and shopping planner: project plan

Status: draft for approval, 30 December 2026, revised after one independent review. No app code exists yet.

This file is written for a public repository. It contains no names, addresses, locations, body data or personal calorie targets, and none may be added. The two shop chains with public readers hint at a broad region; that is accepted. All other shops are named only in private settings.

## 1. What the app does

A phone app for a two-person household that cooks together but has two different calorie targets.

1. **Plans the week.** German and Persian dishes, portioned so each person lands on their own daily target.
2. **Writes the shopping list.** One combined list, in pack sizes that shops really sell, shared live between both phones.
3. **Picks the shop.** One shop by default. A second one appears only when it saves more than a set amount.
4. **Uses offers.** Reads weekly offers (Angebote) and prefers meals that use them.
5. **Knows what is at home.** An inventory of fridge, freezer and cupboard that both people can update. Meals use it up first, and only what is missing is bought. A limit for freezer space keeps the plan from buying or freezing more than fits.
6. **Respects each person's taste.** A food selector per person: never, not raw, or not cooked. If a food is only added on the plate, that person's portion goes without it and the calories are adjusted; the other person still gets it.
7. **Fits real life.** Eating out or skipping a meal in one tap, own private recipes, guests, a calorie buffer for untracked extras, time limits for busy evenings, and shopping days that avoid public holidays.
8. **Learns.** A private weight log with trend and target suggestions, dish ratings and a monthly food budget.
9. **Speaks the household's languages.** English and German. Persian was postponed by the owner on 2026-12-30; the code stays ready for it.
10. **Scans barcodes** of packaged food, for the inventory and for own ingredients.
11. **Helps with portioning.** Weigh the finished pot, and the app says how many grams go on each plate.

### Not in the first version

Automatic ordering, loyalty accounts, photo reading of receipts, more than one household, and push notifications. Due hints (new offers, use-by dates, what to do next) appear inside the app; push would need Apple, Google or Mozilla as go-between.

## 2. Findings that shape the plan

Tested on 30 December 2026.

| Source | Result | Use |
|---|---|---|
| Kaufland offers page | A plain script read 632 unique offers, food and non-food, with price, unit and exact valid-from/to dates. Next week's were partly listed already. | Automatic |
| Aldi Nord offers page | A plain script read 261 priced items, food and non-food, with start and end dates. Next week has its own page. | Automatic |
| Other chains checked | One only links to flyers, one refuses automated reading (we respect that), others appear only on comparison sites with gaps. | Manual entry at first |
| BLS 4.0 (German nutrient database) | Free, 7,140 foods, CC BY 4.0. The Max Rubner-Institut must be credited. | Calorie source |

**The main limit:** shops publish offers, not normal shelf prices. A full comparison of a basket needs both. The app therefore starts with estimated shelf prices, replaces them with real ones from receipts, and always shows how much of a total is estimated.

## 3. Decisions

| Topic | Decision | Reason |
|---|---|---|
| App type | Installable web app (PWA) in TypeScript, React and Vite | One codebase for any phone, no app store |
| Hosting | The household's own home server, in containers. It serves the app, the database and the offer job | The data stays at home; no provider can read it and nothing is public |
| Access from outside | A private device network (Tailscale). No open router ports; phones reach only the app's port | Works anywhere without exposing the home network |
| Private data | PostgreSQL on the home server, sign-up closed, two accounts. One small own service handles sign-in and sync, because the server is too small for the full Supabase stack | Live sync, access rules enforced in the database; the same schema could move to a cloud later |
| Offer job | Scheduled on the home server, not in GitHub Actions | Logs of a public repository's Actions are public and could reveal the chosen stores |
| Development | On a separate computer, with invented data only | Real data never leaves the server and the phones; daily use never depends on the development computer |
| Offline | Shopping list works without reception and syncs later | Supermarkets often have poor signal |
| AI at runtime | None | No running cost, repeatable results |
| Languages | Starts in English with German product names and Persian dish names in Latin letters. The German interface follows in WP14, Persian perhaps later | Matches the shelves; all text is kept separate from the start |

**What is public and what is private**

| Public repository | Private database only |
|---|---|
| Code, tests, recipes, ingredient data | Names, accounts, calorie targets, dislikes and allergies |
| Invented sample data | Chosen stores and region |
| Setup scripts with placeholders | Collected offers, receipts, price history, plans, lists |
| | Server name, addresses, network settings and every key |

Keys and server addresses never enter the repository, a public build or a chat. The app reads its server settings at start from the server that delivers it.

## 4. How the planner works

### Calories

- Targets are per person and per day. Breakfast, lunch, dinner and snacks each get a share.
- Shared dishes are cooked once and split unevenly. Individual items such as breakfast and snacks close the remaining gap. Whoever eats the same breakfast every day sets it once as "usual": it stays fixed in dish and amount, does not count as repetition, and the other meals close the gap.
- **Tolerance:** each day within 3% of target, the weekly average within 1%, as calculated from the ingredients. Real intake varies more, since food tables and kitchen weighing are approximate.
- Raw and cooked weights are kept apart. Rice, pasta and pulses gain water, and mixing the two up would be the largest likely error.
- Cooking oil and butter are always counted.
- Each day also has a protein minimum, so a cheap plan does not become a poor one.
- The app warns when a target is set unusually low. It is a planning aid, not medical advice.

### Choosing the shop

For each shop, the app builds the cheapest valid week it can, then compares the results.

**What "cheapest" means:** the cost of food used this week, plus leftovers that will not keep. Leftovers that keep count as stock, so a large pack on offer is not punished. The amount paid at the till is shown separately.

1. Build candidate weeks from recipes that meet the calorie, protein, variety and food selection rules of each person.
2. Price the basket in whole packs, using offers valid on the shopping day, which is a setting.
3. Improve the week by swapping one or two meals at a time, from several starting weeks, while the total falls.
4. Repeat for each shop, then for pairs of shops.
5. Recommend the best single shop. Suggest a pair only if its expected saving reaches the threshold (default €8, adjustable) and it still saves something when estimated prices are varied by a set margin.

Rules that keep the result sensible:

- Offers needing an app or loyalty card count only if that card is switched on in settings.
- A shop without current offer data is marked "offers not checked". It is never ranked as if it had no offers.
- Meals using fresh fish or mince are placed early in the week.
- Persian staples such as dried limes, barberries and saffron go on a separate stock-up list every few weeks. They never trigger a weekly extra trip.
- The result shows its reasons: total, saving, and the share based on estimated prices.

## 5. Keeping personal data out of the repository

This is work package 0. Apart from the licence file, nothing is committed until its checks pass on every file, this plan included.

| Layer | What it does |
|---|---|
| Before commit | Scans staged files and the commit message; blocks on a match |
| Before push | Scans every outgoing commit, including author name and email |
| Before sending | Scans branch names, and pull request text and comments written by Claude Code. Text typed into GitHub's website is not covered |
| On GitHub | Repeats the scan. This is an alarm, not protection: by then the content is already public |
| Commit identity | Uses the GitHub no-reply address; GitHub's "block pushes that expose my email" should be switched on |
| Reviews | Every review checks for personal details that a pattern cannot recognise |

**What it blocks:** email addresses, phone numbers, IBANs, postcodes with town, coordinates, API keys and tokens, `.env` files, receipts, photos with location data, home-folder paths, and calorie targets or body data outside marked sample files.

**The private word list must not leak either.** Names, town and real targets are listed in a file outside the repository. A copy sits in GitHub's encrypted secrets for the online scan. If the local file is missing, the commit is blocked. Local reports name the file and line, never the matched text. The online scan reports only pass or fail, because its logs are public.

**What it lets through:** a short, reviewed allowlist covers GitHub's no-reply address, and the Claude co-author address. Real calorie targets match only next to a calorie word or target field, so "500 g" in a recipe is never blocked by accident.

**Known limits:** hooks can be bypassed with `--no-verify`, so Claude Code gets a rule that refuses it. Pull requests from strangers' forks run only the general rules, because GitHub withholds secrets from them.

## 6. Work packages

### The cycle

Every package goes through four steps on its own branch. A package that others wait for is delivered in several pull requests, one per group of build steps, each with its own code review.

1. **Plan.** Writes `docs/plans/WP-<n>.md`: scope, interfaces, tests, risks.
2. **Plan review.** A fresh agent that has not seen the planning looks for gaps. Blocking findings are fixed first.
3. **Code.** Implements the approved plan, tests included.
4. **Code review.** A fresh agent checks the change against the plan, the tests and section 5.

The owner approves each merge; nothing merges by itself. Merging is done on the command line, never with GitHub's buttons, so that every commit carries the alias and passes the privacy check. WP0 is built locally and pushed only after its own checks pass.

**When a review fails:** fix and review again. After a second failure, raise effort by one level. After a third, stop and ask the owner.

### Commits and pushes

- WP0 comes first, because nothing may be committed without it. The next commit holds all reviewed plans.
- After that, commit and push after every build step whose checks pass, after a plan passes its review, and after review findings are fixed. One topic per commit, always on the package's own branch, never directly on `main`.
- The privacy check runs before each commit and again before each push. A blocked commit is fixed, never forced through.

### Speed of the GitHub checks

Waiting time adds up over 18 packages, so it is limited from the start:

- **Targets:** the quick checks (privacy, format, lint, types, logic tests) finish within 3 minutes, everything for a pull request within 8. Each job has a hard time limit. A run that misses its target twice is treated as a defect.
- Independent jobs run side by side, packages come from a cache (test browsers too if that measures faster), and a new push cancels the older run of the same pull request, except the privacy check.
- Browser and database tests run only when a change can affect them, decided inside the job so that a skipped test never leaves a pull request stuck. On `main` and before a release everything runs.
- One browser on pull requests; the second one on `main` and before a release. Screenshots in both languages run only for interface changes. Long simulations (calorie logic, optimiser) run small on each push and in full on `main`.
- **The privacy check always runs, on every push, and is never skipped to save time.**

### Models and effort

| Model | Price per million tokens (in / out) | Used for |
|---|---|---|
| Opus 5.6 | $4 / $20 | Planning, reviews, difficult logic |
| Sonnet 5.6 | $2 / $10 | Most coding from an approved plan |
| Haiku 5.5 | from $0.10 / $0.50 | Bulk sorting and matching of data |

API list prices; under a Claude subscription, usage counts against its limits instead. Medium is the recommended starting effort for all three. Higher levels are used where a mistake is costly: privacy, access rules, calorie logic and the shop optimiser. Fable 5.2 ($8 / $40) is not planned; it is the fallback if WP9 fails its reviews.

| WP | Package | Plan | Plan review | Code | Code review | Needs |
|---|---|---|---|---|---|---|
| 0 | Privacy gate | Opus, high | Opus, high | Sonnet, high | Opus, high | – |
| 1 | Project base and hosting | Sonnet, medium | Opus, low | Sonnet, medium | Sonnet, medium | 0 |
| 2 | Ingredients and nutrition | Opus, medium | Sonnet, high | Sonnet, medium; bulk matching Haiku, medium | Opus, medium | 1 |
| 3 | Recipes | Opus, medium | Sonnet, medium | Sonnet, medium | Opus, high, then the household | 2 |
| 4 | Calories, portions and shopping list logic | Opus, high | Opus, high | Opus, medium | Opus, high | 2 |
| 5 | Private database and sync | Opus, high | Opus, high | Sonnet, high | Opus, xhigh | 1 |
| 6 | App screens | Opus, medium | Sonnet, medium | Sonnet, medium | Opus, medium | 3, 4, 5 |
| 7 | Offer collection | Opus, medium | Opus, medium | Sonnet, medium | Opus, medium | 6 |
| 8 | Price book and offer matching | Opus, high | Sonnet, high | Sonnet, medium; test labels Haiku, medium | Opus, high | 2, 5, 6, 7, 11 |
| 9 | Shop and meal optimiser | Opus, xhigh | Opus, high | Opus, high | Opus, xhigh | 3, 4, 8 |
| 10 | Offer screens and trial | Opus, medium | Sonnet, medium | Sonnet, medium | Opus, high | 6, 9, 11, 16; trial needs the budget part of 13 |
| 11 | Home inventory | Opus, medium | Sonnet, high | Sonnet, medium | Opus, medium | 4, 5, first step of 6 |
| 12 | Own recipes and ingredients | Opus, medium | Sonnet, medium | Sonnet, medium | Opus, medium | 3 (its checks), 4, 5, first step of 6 |
| 13 | Weight, ratings and budget | Opus, medium | Opus, medium | Sonnet, medium | Opus, high | 6; budget needs 8 and 10.2 |
| 14 | German interface | Sonnet, medium | Opus, low | Sonnet, medium | Opus, medium | formatting part: 1; the rest: 6; repeated at the end |
| 15 | Barcode scanning | Sonnet, high | Opus, medium | Sonnet, medium | Opus, medium | 5, 8, 11, 12, 16 |
| 16 | Home server | Opus, high | Opus, high | Sonnet, high | Opus, high | first steps: 1; the rest: 5 |
| 17 | Security checks | Opus, high | Opus, high | Sonnet, high | Opus, xhigh | first steps: 1; attack tests: 5, 16 |

**Milestone 1, after WP6, WP11, WP12, WP16 and step 4 of WP17:** a usable app with weekly plan, portions, shared list, home inventory and own recipes, but no shop comparison.
**Milestone 2, after WP10:** shop choice and offer-based planning.
**Milestone 3, after WP13 to WP15:** weight trend, ratings, the budget screen, German interface, barcodes.

**Order of building.** Numbers after the point are build steps in the package plans. Within a wave everything runs at the same time, with invented data standing in for what is not ready.

| Wave | Packages and steps |
|---|---|
| 0 | 0. Beside it, without committing anything: 16.1 (look at the server), 7.1, 14.2a, download of the nutrition table |
| 1 | 1 |
| 2 | 14.0 first; 2.1 to 2.4, 4.1 to 4.3, 5.1 to 5.2, 7.2 (`hints`, `pack`), 9.1, 10.1, 13.1, 14.1, 15.1 to 15.2, 16.2 to 16.3 |
| 3 | 6.1, 2.5 to 2.7, 3.1 to 3.4, 5.3 to 5.6, 7.2a to c, 8.1, 12.1 to 12.2, 16.4, 17.1 to 17.2 |
| 4 | 6.2, 3.5 to 3.6, 7.2d, 8.2, 9.2 to 9.3, 11.1 to 11.2, 12.3 to 12.5, 16.5 to 16.6, 17.3 |
| 5 | 4.4, then 6.3 to 6.5 with 11.3 to 11.4 and 12.6; 5.7, 16.7, 6.6, 11.5, 17.4: **milestone 1** |
| 6 | 7.3 to 7.5, 8.3 to 8.5, 9.4 |
| 7 | 10.2 to 10.3, then 13.2 (budget), then 10.4 to 10.5, 17.5: **milestone 2** |
| 8 | 13.3, 15.3 to 15.6, 14.2b to 14.7, 17.5 again: **milestone 3** |

**An early version** can be tried as soon as 6.4 and 16.6 are merged: weekly plan, portions and shared list, before inventory and own recipes are complete. **With invented data only, until 17.4 has passed;** a shop's branch code counts as real data. Step 17.4 removes the trial accounts and their data.

Collecting offers for WP8's evaluation starts as soon as 7.2c is merged, because it needs three to five calendar weeks. WP4 merges its typed function signatures before 6.1.

### Scope and acceptance

**WP0: Privacy gate**
- Hooks for commit, message and push; scan of pull request text written by Claude Code; online scan; private word list; commit identity; setup guide.
- Done when: planted samples of every blocked type are stopped, spelling variants of listed words (umlauts, Persian script) are caught, clean files pass, and output never repeats a match. A normal Claude Code commit passes; a Supabase secret key is blocked.

**WP1: Project base and hosting**
- App skeleton, tests, automatic checks within the time targets of section 6, a versioned release package without any server settings, installable on a phone.
- Done when: automated and local browser tests show that an empty app installs, opens without a connection and updates itself. The real phones follow in WP16's first steps.

**WP2: Ingredients and nutrition**
- About 200 ingredients with BLS values, raw-to-cooked factors, edible share, usual pack sizes, shelf life and German names. Also fixes the recipe format that WP3 and WP4 share.
- Done when: every value traces to a BLS code or a named source, and a check flags any item whose calories do not fit its protein, fat, carbohydrate, fibre and alcohol.

**WP3: Recipes**
- About 74: 29 German, 27 Persian, 10 breakfasts and 8 snacks. At least 8 of the dishes are quick lunches, and enough quick ones use only food that keeps, for the end of the week with little freezer space. Own wording, with gram amounts, steps, time and storage.
- Labels for pork, alcohol, meat, fish, nuts, gluten and lactose, so dishes can be excluded.
- Done when: calories are calculated from ingredients, never typed in, and both people have marked what they would not eat. Those marks are stored privately; recipes are not removed from the repository because of them.

**WP4: Calories, portions and shopping list logic**
- Splits dishes between two targets and builds valid weeks. Converts pot weight, minus the saved weight of the empty pot, to plate weight.
- Adds guest servings, keeps the calorie buffer free, respects time limits per weekday and moves the shopping day off Sundays and public holidays.
- Combines ingredients into one list in whole packs, subtracts stock, records leftovers and keeps the separate stock-up list.
- Adjusts an existing week when someone eats out: list, leftovers, portions and the calories of the remaining days.
- Uses invented recipes in the shared format until WP3 is finished.
- Done when: 1,000 generated weeks with varied invented targets meet the section 4 tolerances, or say plainly why no valid week exists, and the list always covers what the week needs. The test is repeated with the real recipes before WP6 starts.

**WP5: Private database and sync**
- Tables including stock, access rules, two accounts, live shopping list, offline changes, export and delete of all data.
- Done when: tests prove that a signed-out visitor and a foreign account read and write nothing, and two phones editing offline lose no entry.

**WP6: App screens**
- Week, recipe with cooking steps, plate portions, shopping list by aisle, settings with a list of pots. Swap a meal, add guests, set the buffer, time limits and holiday region.
- **Food selector:** each person searches or browses foods and marks them "never", "not raw" or "not cooked". The recipe and the plate show who goes without what; a dish that no longer fits is replaced with one tap.
- **Eating out:** one tap for a meal, an evening or a whole day, for one person or both, before or after shopping. The restaurant meal counts with an estimate that can be changed, or with nothing if simply skipped. The dish that is no longer needed moves to another day, is frozen or is dropped, whichever keeps bought food from spoiling. Undo restores the week.
- Done when: a full week can be planned, shopped and cooked on a small phone using one hand, and an evening out takes at most two taps. A food marked "not raw" for one person never appears raw on that person's plate, still appears cooked, and the other person's meals stay as they were.

**WP7: Offer collection**
- Readers for Kaufland and Aldi Nord, several runs a week, and a quick manual entry screen for other shops.
- First tasks: check both sites' terms of use, confirm how a Kaufland branch is selected, since offers differ by region, and confirm the job runs on the home server.
- Done when: a changed or empty page raises a visible warning and keeps the last good data. Expired offers never count. Tests use invented pages, not copies of the shops' pages.

**WP8: Price book and offer matching**
- Links "Rispentomaten, 500-g-Schale" to the ingredient "tomato", with normalised prices per kilogram, litre or piece. Shelf prices per shop and ingredient, each with source and date. Receipt entry screen and price history.
- First task: find a usable source for starting prices. If there is none, about 60 common items are noted once in each shop that matters.
- Done when: on 270 real offers, drawn over three to five weeks so that enough belong to known ingredients, labelled by Haiku and then checked by a person, who also skims the rest, at least 95% of the matches made are right and at least 80% of the offers for known ingredients are matched without asking. Unclear ones are asked, not guessed. The real offers stay outside the repository; public tests use invented ones.

**WP9: Shop and meal optimiser**
- The method in section 4.
- Done when: on small cases it comes within 2% of the exact best answer found by trying everything, a shop with missing offer data is never ranked as if complete, it returns a full week in under 5 seconds on a phone, and a second shop never appears below the threshold.

**WP10: Offer screens and trial**
- Shop recommendation with reasons, offers per meal, warnings for outdated data, then two weeks of real use.
- Done when: the total predicted for a shopping trip is within 10% of the receipt in the second week. If not, the price estimates are corrected first.

**WP11: Home inventory**
- Fast first entry of a full kitchen, everyday updates by both people, rough amounts where weighing makes no sense, use-by hints inside the app, "cook with what we have", and a quick weekly check.
- Done when: a kitchen with 80 items is entered in under 20 minutes, a planned week never asks to buy something that is there in sufficient amount, and both phones can change the same item offline without losing either change.

**WP12: Own recipes and ingredients**
- Add, edit and copy recipes in the app, with calories calculated from ingredients. Ingredients missing from the list can be added from the values on the pack. Everything stays in the private database.
- Done when: a family recipe with 12 ingredients is entered on a phone in under 5 minutes, takes part in planning and shopping like any other, and nothing of it reaches the repository.

**WP13: Weight, ratings and budget**
- Private weight log per person with a smoothed trend and cautious target suggestions; dish ratings that influence planning; monthly spending against a budget, with savings from offers.
- Done when: a person's weight is unreadable for the other one unless shared, a suggestion never appears from short-term swings or below the safety limit, and disliked dishes become rarer without breaking calorie rules.

**WP14: German interface**
- Complete translation, language per person. Persian texts, right-to-left layout and the reader's review are postponed.
- Done when: no text is missing or cut off in either language.

**WP15: Barcode scanning**
- Scan packaged food into the inventory or as an own ingredient, with a check of the found values and typing the number as a fallback.
- Done when: it works on both phones, wrong or missing product data is never accepted without a look, and a lookup sends nothing but the product code, a neutral app name and a contact alias. The product database sees the household's internet address, as any visited website does; online lookup is off until the household agrees at the first scan, and can be switched off again; values are then typed in. Missing allergy information is never shown as "not contained".

**WP16: Home server**
- **Fixed rule: the home automation always comes first.** The app runs in its own Docker Compose project with its own network, volumes and names, and never touches the containers, files or timers already there. Hard memory limits, at most about 700 MB in total. A lower share of processor and disk time. If memory runs out, the app's containers are stopped first. All its data lies in a space of fixed size, so it can never fill the disk, and its containers cannot reach the home automation or other devices at home.
- Docker containers for app, database, sign-in, sync and offer job; private network access limited to one port; updates; encrypted backups; a status page.
- **Backups:** encrypted on the server before they go anywhere. One copy on a USB stick for quick repairs, one in a cloud bucket against theft, fire and break-ins. The provider can read nothing, and the server's key cannot destroy older copies. The home automation's own backups keep priority on the stick.
- First steps, right after WP1: the empty app installs on both phones and opens without a connection.
- Done when: both phones work at home and on mobile data, no other port of the server or home network is reachable from them through the private network, a restart brings everything back by itself, a backup is restored on a clean machine, and existing services on the server run as before. With the app under full load, the home automation responds as fast as without it, and when the app is made to use up its memory, only the app restarts.

**WP17: Security checks**
- Looks at the whole app from an attacker's side. The packages keep their own protection tests; this one looks for what falls between them.
- A list of what must be protected, from whom, and which test proves it. Known limits are named, such as what a thief can read if a server's disk is not encrypted.
- Automatic checks on GitHub within the time targets: known faults in third-party code, risky patterns in our own code, pinned build steps, the container images.
- Attack tests against our own app only, first on test systems: sign-in, sessions, foreign accounts, the other person's private rows, hostile offer pages, product data, recipes and backups. A test on the home server is read-only or agreed with the owner beforehand.
- Done when: no serious finding is open **before real data goes in**, every protected item has a test that fails when the protection is removed, and the checks run again before each milestone and every month. Findings that would help an attacker are not written into the public repository before both phones run the repair. A repair is never held up by another open finding.

## 7. Risks

| Risk | Response |
|---|---|
| Kaufland or Aldi change their page or block reading | Warning in the app, manual entry still works, readers are separate and replaceable |
| Terms of use forbid automated reading | That shop moves to manual entry |
| Shelf price estimates are wrong | Estimated share always shown; receipts correct them |
| The home server fails or is lost | Encrypted nightly backup to a USB stick and a locked cloud bucket, tested by restoring it; the phones keep working meanwhile |
| The home server is off or unreachable | Plan and list work offline and sync later; the app shows how old its data is |
| Someone breaks into the server or the network account | Isolated containers, regular updates, an access rule for one port, two-factor sign-in and approval of new devices |
| Personal data is committed anyway | Remove it from history, change any affected key, and treat it as seen, since copies may exist |

## 8. Needed before starting

1. The public GitHub repository. Done: it holds only a licence, and commits use GitHub's no-reply address.
2. The private word list, filled in locally during WP0.
3. The home server: system, memory and disk checked, a storage bucket at a cloud provider with its own restricted key for backups, and a private network account with two-factor sign-in, before WP16.
4. The shops worth considering, plus foods that one or both people avoid, before WP3 and WP7. These are entered in the app only, never here.

## Sources

- Nutrition: Max Rubner-Institut (2025), Bundeslebensmittelschlüssel (BLS), Version 4.0, https://blsdb.de/download
- Model guidance: https://platform.claude.com/docs/en/models/overview and https://platform.claude.com/docs/en/build-with-claude/effort
- Hosting: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- Self-hosting: https://supabase.com/docs/guides/self-hosting/docker.md
- Private network: https://tailscale.com/blog/pricing-v4
- Offers: https://filiale.kaufland.de/angebote/uebersicht.html and https://www.aldi-nord.de/angebote.html
