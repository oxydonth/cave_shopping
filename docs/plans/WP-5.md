# WP5: Private database and sync

Goal: everything private lives in one PostgreSQL database at home that only two accounts can reach through a small Node service, and both phones can edit without reception and lose no entry. Contracts: [ARCHITECTURE.md](../ARCHITECTURE.md). Server, network, limits and backups: [WP-16](WP-16.md).

**Attacker model:** knows the source and has reached the app's address, perhaps with an account in another household, or is one of the two people looking for the other's weight. Not covered: whoever takes over the server or the app service (WP-16, "What a break-in gives").

## 1. Main decisions
| Topic | Decision | Reason |
|---|---|---|
| Sync unit | The whole row, with an edit stamp per field group; the server merges group by group, the higher stamp wins | Repeated, reordered or lost requests do no harm |
| Reads and writes | Two database functions, `pull` and `push`, run with the caller's rights | One transaction per sync; access rules always apply |
| Who is asking | The database finds the person from the session's hash on every statement. The service passes hashes and never names a user | A fault in the service cannot simply act as the other person |
| Delete | A `deleted` flag; weigh-ins also lose their content | The other phone must hear of it |
| Edit against delete | Every edit, a tick included, also marks the row as not deleted | A later edit brings an entry back instead of losing it |
| Stock | A list of movements; what counts is decided by WP11's `lotViews`, not here | Both phones' changes add up |
| Live updates | An event stream saying only "changed"; the phone then pulls | A lost signal costs nothing |

**Tried in scratch** (PGlite 0.4.6 = PostgreSQL 17.5, Node 22, invented data). Every broken version made its suite fail:

| Trial | Checks passed | Broken versions |
|---|---|---|
| Access rules, sharing, restore with a new server key, wrong claim, wipe | 332, on 16 tables, six of them holding rows | 13 |
| Sign-in service over a Unix socket | 62 | 9 |
| Offers, question before binding, backup role | 22 | 5 |
| Old app with new column and the reverse; one unreadable text in a push | 9 and 2 | 4 |
| Little free space, `507`, status file missing, old or unreadable | 19 | 3 |
| Several restores and wipes, same and new machine | 14 fixed checks and 150 random histories | 4 |
| Own weight on the phone after five kinds of restore and correction | 5 | 1 |
| Two phones, clocks up to 30 s wrong: cooking, stock, undo, automatic against person | 60 histories | 4 |
| Two phones, WP6's `deriveList` rules: ticking, unticking, swapping, finishing, late syncs | 200 histories, no needed food missing, nothing twice | 2; marking rows as deleted instead lost food in 9 of 60 |

Section 9 says what was not tried.

## 2. Tables
Synced tables are in `public`, everything else in `private`. Each synced table has `household_id, id, deleted, stamps jsonb, seq bigint, updated_at`; primary key `(household_id, id)`, for tables with an owner `(household_id, person_id, id)`; index `(household_id, seq)`. References are `(household_id, parent_id)`, so no row points into another household.

`private.register_table(name, position, fixed text[], groups jsonb, owner text default null, read text default 'household', writer text default 'people')` is the only way to add a table, for later packages too. It adds the standard columns, key, index, row-level security, grants, policies and trigger, refuses a column that is not fixed or in exactly one group, stores the upsert and rebuilds `pull`. `private.add_column(table, column, type, group)` is the only way to add a column: always a new group of its own, nullable, and it rebuilds the upsert. A package adds a migration `<time>_wp<n>_<name>.sql`, an entry in `src/sync/tables.ts` and the mapping to its field of `SyncData` (section 4).

**A migration that is on `main` is never changed or removed;** a change is a new file. Databases keep its name and SHA-256, and an update stops at a changed file ([WP-16](WP-16.md)). `server/migrations.test.ts` fails if one differs from what `main` held where the branch left it (on `main`: before the push, which CI's `unit` job passes, else the commit before); it needs the history, which that job fetches.

Merge groups are separated by `;`. *Fixed* columns never change after insert. Every table also has the group `life` (`deleted`). **This table is the conflict rule per table.**

| Table | Fixed | Merge groups | Id |
|---|---|---|---|
| `people` | `position` | `display_name`; `language`; `daily_kcal, protein_min_g, slot_shares`; `buffer_kcal`; `rules_answered` | derived |
| `exclusions` | `person_id, kind, ref`; kind = `label` or `recipe` | – | derived |
| `avoids` | `person_id, kind, ref`; kind = `ingredient` or `family` | `when` | derived |
| `usual_meals` | `person_id, slot`; slot = `breakfast`, `lunch` or `snack` | `recipe_id, servings` | derived |
| `settings` | `key` | `value` | derived |
| `chains` | `slug` | `name`; `enabled`; `branch_code, reader`; `has_card, has_app`; `resumed_at` | derived |
| `pots` | – | `name`; `empty_g` | random |
| `week_plans` | `week_start` | `shopping_day`; `chosen`; `chains` | random |
| `batches` | `plan_id` | `recipe_id, scale, cooked_on`; `cook_date` | random |
| `meals` | `plan_id, person_id, date, slot` | `kind, batch_id, share, without, kcal_assumed` | derived |
| `guest_meals` | `plan_id, date, slot, batch_id` | `servings` | derived |
| `cook_logs` | `batch_id, group` | `cooked_on, net_g, pot_id, cooking` | derived. Each cooking also writes rows of its own, `group` = `by\|op\|group`: a pot is cooked while one stands, so an Undo on one phone leaves the other's cooking. "Not quite" writes `group` = `no\|op\|meal` rows, which hold nothing else. Only the `by` rows hold `cooking`, all that belongs to the cooking ([WP-6](WP-6.md), "Pots marked as cooked") |
| `list_items` | `plan_id, source, list, part` | `ingredient_id, text, packs, needed_g, dropped`; `chain`; `checked, checked_packs`; `finished` (trip, on) | plan: from plan, list, ingredient, `part`; manual: random |
| `stock_lots` | `ingredient_id, origin, ref, number, from_lot, got_on, pack_grams` | `place, moved_on`; `thawed_on`; `opened_on`; `use_by, use_by_for` | derived, WP-11 section 2 |
| `stock_moves` | `lot_id, kind, ref, op, to_lot` | `grams, rough` | from `lot_id, kind, ref, op` |
| `household_items` | – | `text`; `place`; `level`; `use_by`; `grams`; `thrown_on` | random |
| `receipts` | – | `chain, bought_on, total_cents`; `state, slip_key`; `distinct`; `plan_id, trip` | random |
| `receipt_lines` | `receipt_id` | `kind, text, packs, pack_grams, loose, cents, price_from, promo, usual_cents, for_line_id`; `ingredient_id, title_key, list_item_id`; `to_stock` | random |
| `price_points` | `chain, ingredient_id, seen_on, source, ref` | `pack_grams, pack_count, loose, organic, price_cents, promo, title_key` | from `source, ref, ingredient_id` |
| `match_decisions` | `chain, title_key` | `ingredient_ids, verdict, decided_by, cents_per_kg` | derived |
| `manual_offers` | – | all `Offer` fields | random |
| `manual_coverage` | `chain, valid_on` | `status, confirmed, checked_at` | derived |
| `offers`, `offer_coverage`, `offer_sources`, `person_shares` | written by the server only | – | made by the server |

- **Derived ids** are UUID v5 of a constant namespace, table name and naming columns, so two phones creating the same thing offline make one row. The household is left out, so an export fits a new server.
- Ingredient and recipe columns take slugs and UUIDs. `settings` holds one row per setting, `freezerGrams` and `freezerWeek` among them, `timeLimit:1` to `timeLimit:7` separately, so two phones changing two settings keep both.
- `chosen` is set on the chosen plan and cleared on every plan this phone knew. Two chosen plans for a week are the conflict that `choosePlan` resolves; until then the higher stamp is active. Plans of two different weeks may overlap after the shopping weekday was changed; that is no conflict, and the newer plan wins from its first day.
- If both phones together switch on a sixth shop, the one switched on last counts as off.
- `offer_sources` has `state, reason, last_try, last_good, food_count, failures, robots_at`. `private.offer_runs` keeps 90 days.
- Tables of other packages, with their columns in those plans: `own_recipes`, `own_recipe_versions`, `own_recipe_marks`, `own_ingredients` (WP12), `barcodes` (WP15), `not_sold` (WP8), `accepted_weeks`, `trip_predictions`, `trial_entries` (WP10), `weight_entries`, `weight_prefs`, `weight_goals`, `target_notes`, `ratings` (WP13).

## 3. Access rules
**Roles** (created once as superuser, all else runs as `caveshop_owner`):

| Role | May |
|---|---|
| `caveshop_owner` | Own everything, run migrations; not a superuser |
| `caveshop_app` | No table. Run the sign-in functions; become `authenticated` (`inherit false`) |
| `authenticated` (no login) | `select, insert, update` on tables written by people, `select` on the rest, never `delete`; run `pull`, `push`, `claim_person`, `set_share`, `wipe_household`, `settle_wipe` and the helpers the policies need |
| `caveshop_offers` | Only `offer_job_config()`, `begin_offer_run`, `replace_offers` |
| `caveshop_backup` | Read everything (`BYPASSRLS`, `pg_read_all_data`), write nothing |

First migration: `alter default privileges revoke execute on functions from public`; `public` is taken from the role `PUBLIC`. Definer functions are only in `private`, and all functions set `search_path = pg_catalog, pg_temp`, so that no temporary object is found first. `roles.sql` also takes the right to temporary objects from `PUBLIC`; copying or restoring a database does not keep that.

**The person.** For each request the service opens a transaction, sets `caveshop.session` and `caveshop.network` (hex hashes) with `set_config(…, true)`, then `set local role authenticated`. `private.current_user_id()` returns a user only if the session exists, has not expired and its account has this network hash. `my_household()` and `my_person()` build on it. Local settings end with the transaction, so a reused connection is nobody.

**Policies,** always `to authenticated`: household = `(select private.my_household())`. With `owner`, insert and update also need `person_id = my_person()`; `read` decides who sees the rows:

| `read` | Seen by | Used for |
|---|---|---|
| `household` | both people | `ratings`: both read, only the owner writes |
| `shareable` | the owner, and the other person while shared | `weight_entries` |
| `owner` | the owner only | `weight_prefs`, `weight_goals`, `target_notes` |

**Weight and people**
- `claim_person(id)` works once per account and only for an existing, free person. `set_share(table, on)` accepts only the caller's own person and `shareable` tables. "On" gives the owner's rows a new `seq`, otherwise the other phone's cursor would skip them; "off" acts at once.
- **Wrong "I am …":** only the server's owner corrects it. `private.unclaim(name)` deletes that person's owner-only rows and shares, clears the link and notes the person in `members.revoked`, all in one transaction. Claiming that person again clears the note.
- **Restored backup:** `private.after_restore(old)` runs before the service starts. It turns every share off, ends all sessions, clears the pauses **and the network bindings** (a new machine has a new server key, so old ones never match) and adds the epoch `restored`. `old` comes from `private.list_epochs()` of the replaced database (household, epoch, kind, time); on a new machine it is empty. Section 4 says what they mean. Phones never send shares.

**What a phone does with its own weight rows,** decided by each reply. It never erases on a mere difference, because after a restore it may hold the only copy:

| Reply | Own rows |
|---|---|
| `person_id` is the stored person, status `ok` or `restored` | kept and sent |
| status `ok` and `revoked` is the stored person | erased, unsent ones too, never sent |
| `person_id` empty, not revoked | the phone sends `people`, claims its person again, then goes on |
| anything else | kept, not sent; the app says that the owner must correct "I am …", and offers `exportOwn` |

## 4. Sync protocol
**Stamp:** `<rank>-<13-digit ms>-<4-digit counter>-<8 hex device>`, compared as text with `collate "C"`. Time is the larger of the corrected clock and the newest stamp seen plus 1 ms; the correction comes from `server_now` in each reply. The server read it between the request leaving and the reply arriving, so the correction lies between `server_now - received` and `server_now - sent`: the one held is kept if it fits, else it goes to the nearer end. A reply that was long on its way, or slept over, so moves nothing; taking its arrival as the server's time put the clock behind by the whole delay, and a later edit lost against an earlier one.

| Rank | For |
|---|---|
| 0 | Rows the app writes by itself, such as the recalculated list or a new lot (WP11: with time zero) |
| 1 | A person's change |
| 2 | "Cooked" |

- **A person's change uses the higher of its own rank and the rank this phone already sees in that group.** So someone who sees "cooked" can take it back, while a phone that did not know of it cannot undo it by swapping the recipe. An automatic write keeps rank 0 and always loses to a person's, even an older one.
- **Automatic writes never touch `life` of an existing row.** What `deriveList` removes gets `dropped: true` in the row's own automatic group, and what it needs again gets `dropped: false`; the later calculation wins. So unticking and swapping a dish cannot leave needed food off the list. The snapshot leaves out dropped rows **unless they are ticked**, so a bought item never vanishes because the other phone recalculated.
- Removing by hand sets `deleted` and always beats automatic writes. It exists for manual rows only; `Tx.remove` refuses rows from a plan.
- When an unsent change is overruled by "cooked", the phone says so.

**`merge_row`** (trigger before insert and update):
1. `42501` unless the household is the caller's. `life` needs a stamp. **A missing stamp of another group counts as the lowest,** on both sides, so apps that do not know a new column keep working. A malformed stamp gives `22023`. Stamps over 2 minutes ahead are set to now, with `seq` as counter, so their order stays.
2. Update: start from the old row, copy each group whose new stamp is higher. Fixed columns stay, unknown ones are ignored. If nothing advanced, return the old row unchanged.
3. Otherwise take the next `seq` from the household's row in `sync_clock`. That lock makes commit order equal `seq` order, so a pull cannot skip a late commit. Server-written tables do the same.

**`pull(p_since, p_epoch, p_client, p_wipes)`** → `{status, household_id, person_id, revoked, epoch, wipes, server_now, rows: [{table, row}], next, more}`, at most 2,000 rows by `seq`, from **one** `union all` statement, because several could see different states.

**`push(p_epoch, p_client, p_rows json, p_wipes)`** → the same head plus `rows` (merged) and `rejected: [{index, table, id, code}]`.
1. **Lock the household's `sync_clock` row, then read session and epoch.** `wipe_household`, `set_share` and `replace_offers` take the same lock first, so a push cannot land in a household just emptied.
2. At most 2,000 rows. The body arrives as `json`, not `jsonb`; each row is converted on its own, so a NUL character or half an emoji refuses only that row (`22P05`, `22P02`).
3. Parents first, table names only from the registry, each row in its own subtransaction. Errors of classes 22, 23 and 42 refuse that row, all others abort the call. Codes besides: `read_only`, `unknown_table`.
4. Last a `pg_notify`: `household:<id>`, or `person:<household>:<person>` if only unshared owner rows changed (person ids repeat in every household).

| `status` | When | The phone |
|---|---|---|
| `ok` | | goes on |
| `reset` | epoch not the current one, and the server knows a wipe that is not in `p_wipes`; for `push` the missing wipe alone is enough, also without an epoch, so a phone pulls before its first push | stops, offers export or erase; cannot bring data back. Erasing also clears `cave_shopping:barcode:*` |
| `wipeUnknown` | otherwise, if the server does not know a wipe from `p_wipes` | sends and takes nothing, keeps all entries, **asks** (below) |
| `restored` | otherwise, epoch not the current one | keeps its rows, sets the cursor to 0, marks everything it may write as unsent and sends it again |
| `upgrade` | app below the server's minimum | keeps unsent rows, asks for an update |
| `no_household` | no valid session or no household | asks to sign in, discards nothing |

A different `household_id` than the stored one counts as `reset`.

**Wipes and restored backups.** `private.epochs` lists every epoch of the household with kind (`new`, `wiped`, `restored`) and time. `wipes` in a reply are all epochs of kind `wiped`; the phone stores them on `ok` and `restored` and sends them as `p_wipes`. Whether a phone knows the *epoch* does not matter, only whether it knows the *wipes*.
- **Same machine:** `after_restore` adds all epochs of the replaced database that the copy lacks, **with kind `restored`**. A later wipe thereby counts as undone, which the owner agreed to at the prompt of `caveshop restore`. Phones get `restored` and send their unsent entries, also after restoring copy A and then the older copy B.
- **New machine:** nobody can tell the server about a wipe made after the copy; the phones can. The first one gets `wipeUnknown` and asks: "The server was set up from a copy made before you deleted all data. Keep it deleted, or bring the old data back?" Both need the password and call `private.settle_wipe(wipes, keep_deleted)`, which takes **all** the phone's wipes at once. "Keep" empties the household and records them as `wiped`; "bring back" records them as `restored`. Then the phone sends its entries. The other phone is not asked again; a phone that missed the wipe gets `reset` after "keep".

**On the phone** (`idb`, database `cave_shopping:local`): `rows` (key `[table, id]`; `row`, `rev`, `dirty`), `rejected`, `undo`, `kv` (cursor, epoch, clock correction, device, identity, a sign-out still to be sent). The unsent changes are the `dirty` rows, written in the same transaction as the edit.
1. One tab syncs at a time (Web Lock): 500 ms after an edit, app visible, back online, live signal, every 60 s while visible. Failures retry after 2 s, rising to 60 s. The live stream (`live.ts`) is open only while the app is visible and signed in, and is opened again after the same pauses; while the app is hidden, nothing is asked again. A tab knows whom it is for: account and identity are checked inside every change and before every send, and a tab of the former person shows and stores nothing. The tab that changes them tells the others.
2. Pull all pages, then apply them in one transaction with the same group rule. If an unsent stamp is more than 2 minutes ahead of `server_now`, which the server would change, `moveBack` puts the latest at exactly 2 minutes ahead and every other below the one after it, so their order stays and no change lands below what it changed; they are stored before they are sent: the server gives a future stamp the time it arrives, so a second try would otherwise beat the other phone's entry. Within those 2 minutes, what the other phone writes without having seen such an entry gives way to it. `Clock.correct` forgets times seen that are ahead of the corrected clock. Push the `dirty` rows, **the whole set sorted by table so that parents go first**, in calls of at most 500 rows and 1 MB.
3. On reply take the server's row; clear `dirty` only if `rev` is unchanged, otherwise merge and stay `dirty`.
4. A rejected row stays, is shown, and is retried after an edit or update; `23503` (parent missing) is retried at every sync. If a whole call is refused with 400 or 413, the phone halves it until the bad row is alone. **Nothing is dropped silently.** 507 gives `full`: entries stay on the phone. A phone that can store nothing more says `storageFull`. `put` removes NUL and half characters from all text.
5. After every pull with status `ok` or `restored`, erase the *other* person's weight rows unless that person shares; one's own follow the table in section 3. With "do not keep weight on this device" weight rows are dropped on arrival and stored ones erased, except unsent ones, which go after they are sent. Switching it off again sets the cursor to 0, so that old ones return.
6. Tell WP6 which tables changed, so that `deriveList` runs.

**Undo:** each operation stores its touched groups before the change; the last 20 stay on this phone. Undo writes them back with new stamps and refuses a group that somebody changed since. A row the step created is refused when any group of it changed. A calculated list row is not removed but dropped, so that the next calculation can bring it back; only a person's change stands in the way of that. Stock steps use WP11's `undoWrites`. `silent` operations have no undo, nor has "Delete my weight data", which asks first. Undoing an automatic write is automatic too.

**Joining offers:** typed and automatic offers and coverage are joined here as ARCHITECTURE.md states above `OfferSource`, with `matchOffer` passed in. In doubt both offers stay.

**Exports of `src/sync`** (`openMemorySync(sample)` gives the same interface without a server):
```ts
openSync(cfg: { baseUrl: string; release?: string }): Promise<OpenSync>;     // a `Sync` with `sync()` and `close()`; rejects with `NoStorage`
interface Sync {
  state(): SyncState; onState(cb): Unsubscribe; snapshot(): SyncData; subscribe(cb): Unsubscribe;
  onSynced(cb: (tables: ReadonlySet<TableName>) => void): Unsubscribe;
  refused(): { table: TableName; row: Record<string, unknown> & { id: Id } }[];   // what the server did not take, until it is changed
  edit(opId: Id, fn: (tx: Tx) => void, o?: { silent?: true }): Promise<void>;   // stored here, all or nothing, one undo step
  undo(opId: Id, then?: (tx: Tx) => void): Promise<{ ok: true } | { ok: false; reason: 'changedSince' | 'unknown' }>;   // `then`: in the same edit, after the undo
  signIn(name, password, confirm?: true): Promise<SignInReply>; changePassword(current, next): Promise<Reply>;   // `tooShort`: new password under 12
  signOut(o: { discardUnsent: boolean }): Promise<Reply>;      // refuses if entries are unsent and this is false; rejects with `NotErased`
  claimPerson(id): Promise<boolean>; setShare(on: boolean): Promise<boolean>; keepWeightHere(on: boolean): Promise<void>;   // the first two reject without a server
  exportAll(): Promise<File>; exportOwn(): Promise<File>; deleteAll(password): Promise<Reply>;
  settleWipe(password, keep: 'deleted' | 'old'): Promise<Reply>;                 // answers `wipeUnknown`
  lookupBarcode(code): Promise<LookupReply | { status: 'offline' }>;             // sends unsent changes first
  retry(): void }                                                              // asks again now; a read without an answer is asked once more beside it, the first answer counts
interface Tx { put(table, idOrFixed, patch): Id; remove(table, id): void; auto(fn: (tx: Tx) => void): void;   // rank 0; its remove = dropped, list rows only
  follow(table, id, patch): void;   // worked out from other rows: the group's time counted one on, no `life`; any change wins, Undo still works
  view(): Pick<SyncData, 'plans' | 'planInfo' | 'people'>;   // as this edit has left them so far
  saveWeek(plan: WeekPlan, chains: string[]): void; choosePlan(planId): void;
  finishShopping(items: { id: Id; chain: string | null; trip: number }[], on: DateStr, writes: Write[]): void;   // chain null: no shop set up yet
                                                                                 // sets `finished` and the shop; writes from WP11's toWrites
  cookBatch(batchId, logs: CookLog[], writes: Write[]): void; uncook(batchId): void; forgetNotCooked(batchId): void; undoMoves(writes: Write[]): void }
interface SyncState { account: 'in' | 'out' | 'signInAgain'; wrongPerson: boolean;   // true: only the owner can correct "I am …"
  unsent: number; rejected: number; lastSync: string | null;
  notices: { code: string; since: string }[]; planConflicts: { weekStart: DateStr; planIds: Id[] }[]; overruled: Id[];
  server: 'ok' | 'syncing' | 'offline' | 'unreachable' | 'full' | 'storageFull' | 'upgrade' | 'reset' | 'restored' | 'wipeUnknown' | 'noHousehold' }
type SignInReply = 'ok' | 'wrong' | 'confirmPhone' | 'otherPhone' | { waitSeconds: number } | 'offline';
```
**`SyncData`: everything the screens may read.** WP6's `Snapshot` extends it. Step 1 creates all fields; each is empty until its package fills it.
```ts
interface SyncData {
  me: Id | null; people: Person[]; profiles: PersonProfile[];             // people, exclusions, avoids, usual_meals
  settings: Settings; lookupAsked: boolean; shops: Shop[]; pots: Pot[];   // settings (defaults filled in; lookupAsked = the row exists), chains, pots
  plans: WeekPlan[];                                                      // week_plans, batches, meals, guest_meals
  planInfo: ReadonlyMap<Id, { chains: string[]; chosen: boolean; chosenAt: string | null }>;   // by plan; higher chosenAt = newer plan
  cookLogs: CookLog[]; list: ListItem[];                                  // cook_logs, list_items
  lots: Lot[]; moves: Move[]; householdItems: HouseholdItem[];            // moves include deleted ones, marked
  offers: Offer[]; coverage: OfferCoverage[]; sources: OfferSource[];     // joined from offers, manual_offers; offer_coverage, manual_coverage; offer_sources, chains
  typedCoverage: { chain: string; validOn: DateStr; status: OfferCoverage['status']; confirmed: boolean; checkedAt: string }[];   // for WP7's entry screen
  receipts: Receipt[]; pricePoints: PricePoint[];                         // receipts with receipt_lines; price_points
  decisions: ReadonlyMap<string, Decision>;                               // match_decisions, key `<chain>|<titleKey>`
  notSold: { chain: string; ingredientId: Id; setOn: DateStr }[];
  acceptedWeeks: ReadonlyMap<Id, Row<'accepted_weeks'>>; predictions: TripPrediction[]; trialEntries: Row<'trial_entries'>[];   // first one by plan
  own: { recipes: ReadonlyMap<Id, Row<'own_recipes'>>; versions: ReadonlyMap<Id, Row<'own_recipe_versions'>>;
    marks: Row<'own_recipe_marks'>[]; ingredients: ReadonlyMap<Id, Row<'own_ingredients'>> };     // input of WP12's createCatalogue
  barcodes: ReadonlyMap<string, Row<'barcodes'>>;                         // by code
  ratings: (Rating & { ratedOn: DateStr })[];
  weight: WeightEntry[]; shares: { personId: Id; shared: boolean }[];     // own entries, the other person's only while shared
  weightPrefs: Row<'weight_prefs'> | null; weightGoals: Row<'weight_goals'>[]; targetNotes: Row<'target_notes'>[];   // own only
  keepsWeight: boolean }                                                  // this phone's switch
rowId(table: TableName, fixed: object): Id;                               // the derived id, for `rows` changes
```
- `Row<T>` has the columns of section 2 or of the owner's plan in camelCase, plus `id`; `tables.ts` holds one row type per table, written by the package that adds it.
- `tables.ts` must name a field for **every** table (`satisfies Record<TableName, keyof SyncData>`), so a table without one does not compile.
- Deleted rows, dropped list rows without a tick and withdrawn offers are left out. Unchanged fields keep their identity, so a screen redraws only when its field changes.
- Lists are sorted by id, plans by `weekStart`, so both phones calculate from the same order. `Move.stamp` has no rank; `on` and `device` come from it. `Batch.cooked` is true if `cooked_on` is set.

Files: `tables`, `stamp`, `merge`, `ids`, `store`, `store-version`, `errors`, `engine`, `session`, `map`, `offers`, `backup`, `memory`, `index`, `slot`, `messages`.

**Versions.** Migrations only add. An older app cannot clear a new column (`add_column`); phones keep unknown columns, stamps and tables. If a newer app meets an older schema, the reply lacks the new stamp, so that change stays unsent and is sent again later. `STORE_VERSION` in `src/sync/store-version.ts` is the IndexedDB version. **Whoever changes the layout in `store.ts` raises it in the same change**; a test compares a stored picture of the layout. Upgrades never clear `rows`. If an older app meets a newer store (`VersionError`), it changes nothing, keeps the entries and asks for a reload (`server: 'upgrade'`, also from the start and whatever `account` says); it shows nothing of the entries any more, as it would not hear of a sign-out in the newer app, and it neither syncs nor deletes. The server refuses such releases (WP16).

## 5. Export, deletion, removal
- **Export:** one JSON file with all rows, unsent ones included, works offline; **no weight, goals, height or notes of anyone.** `exportOwn` writes one's own to a separate file. Files: `cave-shopping-household-<date>.json` with `"kind": "cave_shopping/household"`, and `cave-shopping-weight-<date>.json` with `"kind": "cave_shopping/weight"`; always indented, so that WP0's check finds the text. An export is for reading and keeping; it cannot be loaded back in. Recovery comes from the server's backups.
- **Delete all data:** needs the password. The database checks it in the same transaction, deletes **every row of the household at once**, clears the claims and adds the epoch `wiped`. The phone clears its store and `cave_shopping:barcode:*`. It leaves Cache Storage alone, which holds only public app files. A phone that is offline erases or exports when it next connects. Accounts stay.
- **Weigh-ins and trial data:** deleting empties the content, on the server at that phone's next sync, and sets the flag. An empty row with its date stays until "Delete all data", because id and date belong together. "Delete my weight data" says: "The weights are gone. The dates on which you weighed yourself stay on the server."
- **Backups follow later.** All these dialogs carry the text of WP-16 section 6.

## 6. Sign-in
Service `server/app`, taken over from WP1 (files, headers and `/config.json` stay; `release.json` says `api: true`, `SERVES_API`, now that `/api/live` exists: the server's update then asks `/api/me` and `/api/live`). Routes are in WP-16 section 3, plus `POST /api/claim` `{personId}`, `POST /api/share` `{table, on}` and `POST /api/settle-wipe` `{password, wipes, keepDeleted}`. A list `routes.ts` lets WP15 add its line, and WP16 one for `GET /status/`, outside the `/api/` checks. `APP_ORIGIN` is the one permanent address the service accepts (WP-16 section 3).

**At start** the service asks `has_database_privilege('public', current_database(), 'temporary')` and refuses to run while the answer is yes (WP-16 section 4): a temporary type could run code as the owner of the database's functions.

**What the programs read.** `server/main.mjs`: `APP_ORIGIN`, `STATUS_FILE`, `APP_SOCKET`, the header key in `HEADER_KEY_FILE` (default `/run/secrets/header_key`), the database password in `DB_PASSWORD_FILE` (default `/run/secrets/db_app`) and `PGHOST`, `PGDATABASE`. `server/accounts.mjs create | reset <name> | unclaim <name>`: the same two `PG` variables, and the owner's password (default `/run/secrets/db_owner`). Without a header key the files are served and `/api/` answers 503.

**Answers.** 200 carries the result: for sign-in and everything that takes a password `{ result }` with `ok`, `wrong`, `confirmPhone`, `otherPhone`, `nothing` (`settle-wipe`: no unknown wipe left) or `wait` with `waitSeconds`. Anything else is `{ error }` with one code: 404 `unknown`, 403 `network`, `origin` or `denied`, 400 `request`, 413 `too_large`, 401 `signed_out`, 507 `full`, 503 `busy` or `unavailable`, 500 `server`.

**Free space and notices.** WP16 writes `status.json` on the server; the service reads it from `STATUS_FILE` (read-only, at most every 30 s): `{ at, freeBytes, notices: [{ code, since }] }`. Below 1 GiB `push` answers 507 before touching the database; pulling, signing in and deleting go on. PostgreSQL's own "disk full" (`53100`) gives 507 too. Only WP-16's eight codes are passed on, at most one card each. If the file is missing, unreadable, without a time or older than 15 minutes, nothing is blocked and the service reports **only** `statusOld`, never the others: it cannot know them, and a home without a USB stick must not be warned about one. `since` is the file's time, else the service's start. `/api/me` returns `{ name, personId, notices }`.

**Every `/api/` request, in this order:** method and path known, else 404 (`OPTIONS` too); exactly one `Tailscale-User-Login` (`headersDistinct`), else 403; for `POST` exactly one `Origin` equal to the configured one, `Sec-Fetch-Site` `same-origin` if sent, `application/json`; at most one cookie `__Host-caveshop`, which must match `^[A-Za-z0-9_-]{43}$`, and without one 401 for all but sign-in, before anything is asked of the database; a place among the requests at work (below); then `private.session_info()`, else 401; **only then the body is read**, a JSON object. No CORS header, `no-store`. Only route, status and SQL code are logged, never names, bodies, addresses or cookies.

| Topic | Exact rule |
|---|---|
| Password | NFKC, 12 to 200 characters. `scrypt` N=2^14, r=8, p=5, 32 bytes, 16-byte salt. The database stores SHA-256 of the result and compares it itself; it never hands it out |
| Hashing | One at a time, at most 4 waiting, and one place for each network account. The place is taken before the try is counted; without one the answer is 503 `busy` and nothing is counted. A try is one turn, from the count to the comparison, on one database connection: without a free one nothing is counted |
| Unknown name | Same path with an invented salt, same answer `wrong` |
| Order | `signin_start` **counts the try first**, then scrypt, then `signin_finish`. Each counted try allows one comparison, so parallel guesses gain nothing |
| Pause | 5 failures per SHA-256(name) and network account, then 15 minutes, right password included. Sign-in, password change, wipe and `settle-wipe` share the count. In the database, so a restart clears nothing. Success clears it; the other phone's count is separate |
| Session | 32 random bytes; the database holds only the SHA-256. 180 days, renewed once a day by use, at most 10 per person. A new number at every sign-in and password change; the number sent along is ended |
| Cookie | `Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=15552000` |
| Network account | HMAC-SHA256 with a server key. First correct sign-in answers `confirmPhone` and opens nothing until repeated with `confirm`. One network account belongs to one app account |
| Other person's account | Only after a *correct* password: `otherPhone`, "This account belongs to the other phone." |
| Password change | Ends all sessions of that person, gives this phone a new one |
| Live stream | One `LISTEN` connection for all. A stream sends an empty signal for the household, or for the owner alone where only unshared rows changed. It is asked who it is before each signal, also `sessions` (sign-out, password change, `reset <name>`), and every 25 s, and closes if its session is gone; each on its own, and one not answered within 0.8 s closes too. A wipe keeps the streams: accounts and sessions stay, and each phone pulls and learns of it. The listening connection is asked for a sign of life every 25 s and given up after 10 s of silence. Without a signal phones still sync every 60 s while visible. It counts neither among the requests at work nor the answers on their way and has no time limit: 4 streams for a network account, the oldest making way, and 8 in all, else 503 `busy` |

**A small server** (80 MB heap). A body is at most 16 KB; for `push`, which has a session by then, 2 MB and 150,000 commas and opening brackets, else 413. At most 4 requests at work for each network account and 32 in all, taken before the database is asked, and for large bodies 1 and 2, else 503 `busy`. At most 24 answers of each network account and 96 in all are on their way at once, files included, else 503 `busy`; who has not taken one within a minute is cut off. Files are sent piece by piece. At most 500 open connections; a further one is closed. `/api/live` gives its place back before it streams. Outside `/api/` a body is never read. What is still coming of a body after its answer is read and dropped, so that the answer arrives; a body over 2 MB or of no told length ends the connection instead. A request arrives within 30 seconds, its headers within 10. An answered connection is kept one second for a next one, so that a flood keeps others out no longer. A pool with no free connection is 503 `unavailable`, and so is a database that has said nothing for 35 seconds: that connection is dropped and the places are free. On `SIGTERM` the service closes the pool and ends.

**Accounts:** `server/accounts/main.ts`, run only by the owner through WP16's `caveshop accounts`: `create`, `reset <name>` (new password, ends sessions and binding), `unclaim <name>`.

**On the phone:** the app opens from the stored identity, so it works offline. A network error is never a sign-out. 401 gives `signInAgain`; data stays and only the same account may go on. Signing out erases the local store and `cave_shopping:barcode:*`, without waiting for another tab or for the network; where nothing can be stored, the whole database is deleted, and if that fails too, the screen says that entries are still on the phone. The app asks for persistent storage.

**Signing out without the server.** The store keeps one mark that a sign-out is still to be sent, without name or id; the browser keeps the cookie, which the app can neither read nor delete. The sign-out is sent when the app is opened, goes online or is seen again, until the server answers 200. The server asks for no more than the cookie, so the session ends also where the phone's network login has changed. Where not even the mark can be stored, it is sent as long as the app runs. A sign-in before that ends the old session itself. The answer to a sign-out sets no cookie, as it could arrive after that of the next sign-in: the phone keeps the dead one.

**Late cookies.** Signing in, changing the password and sending a sign-out take turns, also across tabs. A 401 is asked once more after them: the new cookie may only just be arriving. Nothing is sent, the first time or again, once the phone is for another account or person than at the tap, and signing in someone else ends the round under way.

**Offer job:** `offer_job_config()`, `begin_offer_run(household, chain)` and `replace_offers(household, chain, Run)` as in WP-7, "One run". `replace_offers` needs a started run, sets `source` itself, leaves unchanged offers alone, withdraws only in weeks of `withdrawIn`, and for a failed run writes only status and run log. It refuses a whole run with code `CS001` when it is over a limit of its own, whatever the job has checked: 5 MB, 3,000 offers, 100 coverage entries, 20 weeks, 50 hints of 40 characters, ids 100, titles, brands and pack texts 200, article numbers 40 characters; prices 1 to 100,000 cents, 1 to 100 packs, pack amounts up to 100,000; `at` from 2025 to 2099, every other date within 62 days of it, an offer at most 31 days long. Unknown keys never reach the run log.

## 7. Build steps
| # | Step | Needs |
|---|---|---|
| 1 | `stamp`, `merge`, `ids`, `tables`, `memory`. **WP6 to 15 can start on `openMemorySync`** | WP1 |
| 2 | Migrations: roles, helpers, `register_table`, `add_column`, tables, `pull`, `push`, sign-in, offers, wipe | – (parallel to 1) |
| 3 | Access tests with the broken versions | 2 |
| 4 | `server/app`, `server/accounts`, sign-in tests | 2 (parallel to 3) |
| 5 | `store`, `engine`, two-phone tests | 1, 2 |
| 6 | `session`, `map`, `offers`, `backup`, `slot`, live stream | 4, 5 |
| 7 | Run against `postgres:17-alpine`; then on WP16's virtual machine | 6, WP16 |

**Next: the screens on the real store.** Signing in and the account screens too run on the stand-in (the fake port over `openMemorySync`), and the release has no port. To do:
1. `createRealPort` (`src/ui/real`, WP-6) over the `Sync` of `openSync`, and its `PortProvider` in the release's slot. It passes the release of `config.json`, so that rows an older app had refused are tried again. `session.test.ts` runs the same steps against `openSync` and the stand-in; what only the real one does: it syncs, it knows the time of the last sync, and it answers `offline`, or rejects, where the server is not reached.
2. The states of WP-6 section 4 that no screen shows yet: `upgrade` (also signed out; "Update now" lets the waiting app in, as `UpdateBanner` does), `reset`, `wipeUnknown`, `full`, `noHousehold`, entries not saved or overruled, a wrong "I am …", server notices; and `storageFull`. A sign-out that throws means that entries are still on the phone: `SignOutScreen` now says that it is offline. Where `openSync` rejects with `NoStorage`, the app cannot start and has to say why.
3. Before the first real database: L1 of `lactose-free.md`, the columns that the fake port keeps beside the store.

Joining a typed and an automatic offer into one waits for WP15's `matchOffer`; until then both stay.

**Run time.** One prepared PGlite per test file, copied from a dump. Broken versions change one function in an open database instead of building a new one. On pull requests 50 histories, on `main` 500. The `db` job must stay under WP1's 8 minutes.

## 8. Tests
**Every refusal has a twin that passes, and each broken version in the last column must make the suite fail.**

| Done when | Test | Broken version |
|---|---|---|
| Signed-out visitor and foreign account read and write nothing | For **every** table in the catalogue, each with a sample row: read, insert, update, upsert, delete, truncate, as no session, invented session, other network account, foreign household, `caveshop_app` itself, offer job; content before and after is equal. Also: foreign ids in `push`, moving a row to another household, all functions, a user id set by hand, a reused connection | row-level security off; policy `true`; extra grant; network or expiry not checked |
| No table is forgotten | Catalogue: row-level security, grants, policies, functions open to `PUBLIC`, definer functions in `public`, groups equal to `tables.ts` | a table created without `register_table` |
| Weight stays private | Not read or overwritten by the other person; a guessed id reveals nothing; sharing on resends old rows, off stops; B cannot share for A; live signal reaches only the owner | weight with the household policy |
| Restore | After `after_restore()` no share is on and no session lives, before any pull. **Both people sign in again on a server with a new key.** A phone with newer entries ends equal to the server | shares left on; bindings left |
| Wrong claim | Server rows of that person gone, the other's stay; the wrong phone's copy and unsent rows gone. The right phone keeps its rows after a backup from before the claim, one from before the correction, and a wipe | rows kept; `revoked` not set; phone erases on any difference |
| Exports | The household file of a person who shares contains no weight table and no `kg`; `exportOwn` contains only one's own; WP0's check blocks both files, renamed too | weight tables not left out; written without indent |
| Ratings | Both read, only the owner writes | household policy for writing |
| Two offline phones lose no entry | Seeded histories with the real `engine` and SQL: wrong clocks, lost requests and replies, app killed between steps, edits during a push, compared with an independent record; both phones and the server end equal | later edit does not revive; careless overwrite on reply |
| Ranks | Cooked against recipe swap, automatic against person, in both orders and with wrong clocks; "not cooked" by someone who knows wins | no rank; rank not taken over |
| Repeated restores | Wipe once, restore copy A, then the older B, on the same and on a new machine: `restored`, every unsent entry arrives. New machine with a copy from before one or several wipes: asked first, nothing sent or taken before the answer; both answers give exactly the right rows; second phone not asked again; phone that missed the wipe. Random mix of wipes, copies and restores against an independent record | epochs not carried over; unknown epoch gives `reset`; new machine does not ask; only the last wipe settled |
| Snapshot | One sample row in every table arrives in its field, with no field left empty; deleted, dropped and withdrawn rows do not; `rowId` equals the id made by the other phone | a table without a field; withdrawn offers let through |
| List | Histories with the real `deriveList`: tick, untick, swap, need again, finish, late sync: nothing needed is missing, nothing is bought twice, no tick is lost | removal sets `deleted`; dropped rows hidden although ticked |
| Fixed cases | Both add "milk"; tick against edit; hand removal against recalculation; both finish shopping; both cook from different lots: subtracted once, undo of one leaves the other; both choose a plan; different allergies; WP-11 section 7 | `op` in the merge group; every `op` counts |
| One bad row | Among good ones: wrong value, malformed stamp, **NUL and half an emoji, which fail while parsing**, child before parent over two calls; the good rows arrive, the bad one is shown | body as one `jsonb`; no retry of `23503` |
| Overlapping transactions, **only on real PostgreSQL** | A row with a lower number is committed after a higher one, with a pull in between: no row skipped. Wipe against push, in both orders and with the push waiting: the household stays empty and the phone gets `reset`. Wipe against `replace_offers` | `seq` from a sequence; epoch read before the lock |
| Sign-in | All rows of section 6: missing, doubled, foreign or `null` origin; missing or doubled network header; two cookies; sixth try, also after a restart and at `/api/password` and `/api/wipe`; 12 parallel guesses give at most 5 comparisons; A cannot pause B; other person's account; `confirmPhone` opens no session; the database holds no usable session number; scrypt runs once for unknown names too | no origin check; any header; old session kept; count per name only; never paused; binding not checked; sessions survive a password change |
| Live stream | Ends within 1 s after sign-out, password change and `reset`; a second session goes on | session checked only at the start |
| Small server | Nothing read before the session; large and many-valued bodies, stalled and endless ones, also on `GET`; floods without and with invented sessions; a place in the hash queue before the try counts; one password at a time; pool without room, also between count and comparison; end on `SIGTERM` | body read first; no queue; hashes side by side; one network account takes every place |
| No temporary objects | A database that lets `PUBLIC` create them is refused at start: `/api/` answers 503 and the service ends; with the right taken away it serves | not asked |
| Delete | Wipe without or with a wrong password refused; no row left in any table; the other household untouched; an offline phone, also one with a lost epoch, cannot bring data back; barcode queue empty after wipe, `reset` and sign-out. A deleted weigh-in has no `kg` on the server | password not checked; no epoch; unknown epoch ignored; queue kept |
| Server full | `status.json` below the limit and `53100`: 507, nothing written, entry sent after room is made; a missing, an old and an unreadable file do not block and give exactly `statusOld`; unknown codes left out | space not read; error not mapped; every notice when the file is old |
| Offers | Job reaches no table; second start on one day refused; partial and failed runs withdraw nothing; only named weeks do; no result without a started run; typed offer wins | withdraws in every week; two starts a day; failed run replaces offers; granted to the app |
| Versions | After `add_column`: old app creates and edits rows, new app fills the column on an old row, old edits leave it alone; new app on an old schema loses nothing. Older app and newer store: nothing changed, entries still there after the update | missing stamp refused; missing old stamp never beaten; column added by hand; upgrade clears `rows` |

**For step 5:** before pushing, the engine runs `moveBack` on the unsent rows and stores them. **The stored undo records move with them:** their `after` stamps change in the same way and the same transaction, or undo takes the moved stamp for somebody else's change and refuses (`changedSince`). Tested with a phone whose clock is ahead: it sends and then undoes. Broken version: undo records left as they were.

All test data is invented, because online logs are public.

## 9. Risks and known limits
- Two edits of the same group: the later one wins. A clock changed while offline can order edits wrongly.
- Some thousands of connections held open from inside the private network can keep the other person out for a few seconds. Accepted.
- What the app service sees, a hijacked app service sees too. The session rule stops it only from inventing a user.
- While sharing is on, the other phone has a copy; it is erased at that phone's next sync. A jump in `seq` hints that something private changed, not what.
- Allergies and avoided foods can be read **and changed** by both people. Planning needs them on both phones, and either may set up the other; this is intended.
- A deleted weigh-in leaves its date. Backups keep deleted data until they expire.
- A backup from before "Delete all data" brings that data back if the owner agrees at the prompt, or on a new machine if a person chooses it. If on a new machine no phone knows of the wipe any more, nobody is asked.
- Phones sync only while the app is open and are protected by their own lock only.
- **Not tried:** overlapping transactions and `LISTEN` (PGlite has one connection); the live stream; everything in the browser store, including erasing, undo, halving a refused call and the barcode queue; the full table list of section 2 (the trial had 16 to 19 tables, some with older columns); `offer_job_config`; exports; real PostgreSQL, Tailscale and phones. The phones in the trials were models of these rules, not the real engine. One scrypt took 130 to 460 ms on a busy development machine, so response times are compared by counting scrypt runs, not by the clock.

## 10. Contract change requests
**Lactose-free versions:** `people.milk`, `batches.swaps`, `household_items.made_of`, in step L1: [lactose-free.md](lactose-free.md).

**Cook around the meat on offer:** in step A3 a new migration lets the checks of `avoids` allow kind `meat` and when `less`, and `map.ts` changes in three places, each with a test that fails without it:
1. `settings()` drops keys without a default: `meatDinners` gets `null`. Test: a stored range comes back.
2. Kind `meat` becomes `{ meat }`; today it would be read as an ingredient id. Test: with "never pork", `fitFor` refuses a dish with ham.
3. Rows with `less` go to `lessOften`, not to `avoids`. Test: `fitFor` still accepts the dish.

Details: [cook-around.md](cook-around.md).

1. **WP1:** `src/domain/types.ts` also gets `TripPrediction`, `Write` and `Decision`; `SyncData` and `Row` stay in `src/sync`.
2. **WP6:** `Snapshot extends SyncData`; the port sets `trip` for `finishShopping`; a plan's shops come from `planInfo`.

**Later:** loading an exported file back in. It needs its own upload in several steps with one final commit, and new stamps, since older ones lose against later deletions.

## 11. Questions for the owner
None block building. Default: either person may delete all data, with the own password.
