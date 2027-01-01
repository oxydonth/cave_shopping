# WP1: Project base and release

Goal: an empty, installable app that opens without a connection, a release the home server can run, fast and safe checks, and a prepared place for every later package. WP1 is done when its automated and local browser tests pass; the phones follow in WP16 step 3. See WP1 in [PLAN.md](../PLAN.md).

## 1. Decisions
| Decision | Reason |
|---|---|
| Base `/`, hash routes (`/#/week`, `createHashRouter`) | The server needs no rewrite rule and answers 404 to what it does not know |
| PWA via `vite-plugin-pwa` with its generated service worker (`generateSW`) | Precaching, the fallback page and asked-for updates are all the app needs; there is no worker code to own |
| Updates are offered, never forced (`registerType: 'prompt'`) | A reload must not interrupt shopping or cooking |
| No build variables; `/config.json` is read at start | No address and no key in a build |
| Releases are started by hand and attested; the server fetches them | GitHub never connects to the server |
| Two builds: release, and `e2e` with the fake port | Later packages test screens without editing WP1's files, and fake data never ships |
| TypeScript `~6.0.3`, not 7.1 | `typescript-eslint` 8.79 requires `typescript <6.1.0` |
| No `eslint-plugin-jsx-a11y`, no i18n library | The first does not accept ESLint 10; the contract only needs `t(key)` |
| No git hook tools and no `prepare` script | They could change `core.hooksPath`, which WP0 owns |

## 2. Versions (npm registry, 30 December 2026)
Caret ranges plus a committed `package-lock.json`; `engines.node >=22.22.2`, `.nvmrc` `22`.

| Runtime dependency | Version | For |
|---|---|---|
| `react`, `react-dom` | 19.3.1 | UI |
| `react-router` | 8.5.5 | Routes (`RouterProvider` from `react-router/dom`) |
| `idb` | 8.0.4 | Local copy and outbox (WP5) |
| `zod` | 4.6.7 | Checking config, server replies, offers and receipts |
| `pg` | 8.23.1 | Server code (WP5, WP7) |

Development: `vite` 8.4.6, `@vitejs/plugin-react` 6.4.0, `typescript` 6.0.3, `vitest` 5.1.2, `jsdom` 31.3.0, `@testing-library/react` 16.3.3, `/dom` 10.4.2, `/user-event` 14.6.15, `/jest-dom` 8.0.0, `eslint` 10.17.0, `@eslint/js` 10.0.1, `typescript-eslint` 8.79.0, `eslint-plugin-react-hooks` 7.1.1, `eslint-config-prettier` 10.2.0, `globals` 17.15.1, `prettier` 3.10.3, `vite-plugin-pwa` 2.0.0, `workbox-build` and `-window` 7.4.1, `@playwright/test` 1.66.1, `@types/node` 22.20.8, `@types/react` 19.3.4, `@types/react-dom` 19.3.0, `@types/pg` 8.23.1, `fast-check` 5.0.1, `fake-indexeddb` 6.2.9, `@electric-sql/pglite` 0.4.6, `yaml` 2.9.1 (tests that parse the workflows). `overrides`: `workbox-build` uses `glob` ^15, because the lock file entry of glob 11 carries a deprecation notice with an email address, which the privacy check refuses. Anything else is added by the package that needs it.

## 3. Files and interfaces
| Path | Content |
|---|---|
| `index.html` | `viewport-fit=cover`, theme colour, `apple-touch-icon`; no inline script or style |
| `vite.config.ts` | `base: '/'`, `build.assetsInlineLimit: 0`, no source maps, an `envPrefix` nothing uses, `__APP_VERSION__`; alias `#slots` (also in `tsconfig` paths); in `dev`, serves `/config.json` from the ignored `.env.config.json` |
| `vite.server.config.ts` | `build:server`: each `server/<name>/main.ts` becomes one file with its dependencies: `server/app` gives `dist-server/main.mjs`, others `<name>.mjs`. Banner defines `require` through `createRequire`; `pg-native` stays external |
| `tsconfig.json` with `.app`, `.node` | `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `erasableSyntaxOnly`, `verbatimModuleSyntax`; `.node` covers `server`, `tools`, `deploy` |
| `vitest.config.ts` | Projects `logic` (node: `{src,tools,server,deploy}/**/*.test.ts`), `ui` (jsdom: `src/**/*.test.tsx`), `db` (`server/tests`, may be empty), `build` (`tools/build/**/*.dist.test.ts`, needs built output). The first two exclude the others, `tools/privacy` and `tests/e2e` |
| `eslint.config.js`, `.prettierrc.json`, `.prettierignore` | Prettier ignores `docs`, `tools/privacy`, `.githooks`, `.claude`, `privacy.yml` |
| `src/domain/dates.ts` | `addDays(d, n)`, `diffDays(a, b)`, `weekStartOf(d, shoppingWeekday)` (the latest day after a shopping weekday that is not after `d`), `weekday(d): 1..7` (Monday 1); arithmetic with `Date.UTC`, formatted with `getUTC*` |
| `src/domain/random.ts` | `rng(seed: number): () => number`, mulberry32 |
| `src/data/{ingredients,recipes}/index.ts` | Stubs: empty maps, `AISLES = []`, `FAMILIES = []`, an empty `VINEGAR` and `attribution` with their contract types, `type Aisle = string`, for WP2 and WP3 |
| `src/sync/store-version.ts` | `export const STORE_VERSION = 0` and `SERVES_API = false`, no imports; WP5 takes it over and sets `true` only in the pull request that completes the API |
| `src/ui/fake/index.tsx` | Stub `FakeProvider` that renders its children; WP6 takes it over |
| `src/app/` | `main.tsx`, `App.tsx`, `zod-setup.ts`, `slots.ts`, `slots.e2e.ts`, `slot-types.ts`, `Shell.tsx`, `More.tsx`, `SlotPanels.tsx`, `UpdateBanner.tsx`, `config.ts`, `today.ts`, `base.css` (logical properties only, system fonts) |
| `server/app/main.ts` | The first server, section "Server and headers" |
| `public/icons/` | 192, 512, 512 maskable, 180 px PNGs from `tools/build/icons.mjs` (only IHDR, IDAT, IEND chunks, so WP0's image rule passes) |
| `tools/build/` | `static.ts`, `headers.json`, `serve.mjs`, `check-server.mjs`, `release.mjs`, `changed.mjs`, `ci-times.mjs` |
| `tests/e2e/` | Each package adds its own `wp<n>-*.spec.ts`; `release/` holds the specs for the release build |
| `docs/DEVELOPMENT.md` | Commands, slots, `.env.config.json` shape, release steps, cache measurement |

`todayBerlin(now = new Date()): DateStr` (`today.ts`, `Intl`, zone `Europe/Berlin`) is the only clock of the UI.

`zod-setup.ts` is `import { z } from 'zod'; z.config({ jitless: true })`. It is the **first import** of `main.tsx` and every `worker.ts`: zod tries `new Function` when a schema is defined, so a later call is too late.

### Shared types (`src/domain/types.ts`)
Holds the "Types" block of ARCHITECTURE unchanged (`Shop` included), and, except `SyncData` and `Row` (WP5 defines them in `src/sync`), every type that one package exports and another reads, copied from the plan that describes it, with anything those types refer to. `Aisle` comes from the ingredients stub.

| From | Types |
|---|---|
| WP-10 | `TripPrediction` |
| WP-11 | `Lot`, `Move`, `StockAction`, `AddPrefill`, `Write` |
| WP-15 | `IngredientDraft` (with `traces`), `ScanPanel` (`onStock` and `onHousehold` return `Promise<void>`), `OffProduct`, `LookupReply` |
| WP-2 | `Finding` |
| WP-8 | `ProductText`, `MatchContext`, `Decision`, `LexiconEntry`, `MatchResult`, `PricePoint`, `PriceBook`, `Receipt`, `ReceiptLine` |
| WP-9 | `OptimiseInput`, `PlannedLine`, `MealReason`, `ShopOption`, `OptimiseResult` |

Code interfaces (`AppPort`, `Sync`) stay in their owner's folder.

### i18n (`src/i18n/index.ts`)
- `t(key: MessageKey, params?)`, `tn(base, count, params?)` with `Intl.PluralRules(getLang())` and `.one`/`.other` keys; `{name}` placeholders.
- Every text parameter goes through `isolate()`, in every language. Every numeric one goes through `formatNumber`; `tn` picks the plural from the raw count. Years and ids are passed as text.
- English is each slot's `messages.ts` plus `app.ts`. Other dictionaries come from an eager `import.meta.glob` on `./{de,fa}/{app,ui,sync,offerEntry,receipts,offers,stock,ownRecipes,progress,barcode}.ts` (slot ids; other files there are not dictionaries). A missing key shows English, never the key.
- Stand-ins until WP14's early pull request: `lang.ts` (`getLang` = `'en'`, `isolate` wraps in U+2068…U+2069, `useLang`, `setLang`) and `format.ts` with only `formatNumber`. `App` uses `key={useLang()}` and sets `<html lang dir>`.

### Slots
Each slot folder gets `slot.tsx` and `messages.ts` (flat object, no imports, keys prefixed with the slot id). WP1 creates them; then only the owner edits them. Registry order is this table.

| Folder | Id; routes | Owner |
|---|---|---|
| `src/sync` | `sync`; `account` | WP5 |
| `src/ui` | `ui`; `week`, `list`, `settings` (placeholders, tabs `week` 10, `list` 20) | WP6 |
| `src/ui/offer-entry` | `offerEntry`; `offer-entry` | WP7 |
| `src/ui/receipts` | `receipts`; `receipts` | WP8 |
| `src/ui/offers` | `offers`; `offers` and sub-paths (tab 40) | WP10 |
| `src/ui/stock` | `stock`; `stock` and sub-paths (placeholder, tab 30) | WP11 |
| `src/ui/own-recipes` | `ownRecipes`; `own-recipes` | WP12 |
| `src/ui/progress` | `progress`; `progress/weight`, `progress/ratings`, `progress/budget` | WP13 |
| `src/ui/barcode` | `barcode`; no route, panels only | WP15 |

```ts
type PanelPlaces = {
  WeekCard: { weekStart: DateStr }; MealExtras: { recipeId: Id; date: DateStr };
  ListHeader: { weekStart: DateStr }; ListItemExtras: { itemId: Id }; SettingsSection: object;
  RecipeActions: { recipeId: Id }; ListItemMenu: { item: ListItem };
  StockAdd: ScanPanel; IngredientPrefill: ScanPanel;
  StockUnknownItem: { text: string; packGrams?: number; draft?: IngredientDraft; onCreated(ingredientId: Id): void } };
interface Panel<P> { Component: ComponentType<P>; useHasContent?(props: P): boolean }   // absent: always has content
interface NavEntry { to: string; labelKey: MessageKey; icon: ReactNode; order: number; place: 'tab' | 'more' }
interface AppSlot { id: SlotId; routes: RouteObject[]; nav: NavEntry[];
  panels?: { [K in keyof PanelPlaces]?: Panel<PanelPlaces[K]>[] }; Provider?: ComponentType<{ children: ReactNode }> }
function usePanels<K extends keyof PanelPlaces>(place: K, props: PanelPlaces[K]): ReactElement[];
```

- `usePanels` calls every `useHasContent` of the place in registry order (a fixed list, so the hook order is stable) and returns only panels with content. `<SlotPanels place=…>` renders all of them; WP6 uses the hook to show two `WeekCard`s and put the rest behind "More".
- Both read the slots from a React context, so slot code never imports the registry.
- WP6 renders `WeekCard`, `MealExtras`, `ListHeader`, `ListItemExtras`, `ListItemMenu`, `SettingsSection` and `RecipeActions`; WP11 renders `StockAdd` and `StockUnknownItem`; WP12 renders `IngredientPrefill`.
- **All Providers nest around all routes** in registry order: `sync` outermost, then `ui` (so WP6's port wraps stock, own recipes, offers and progress), then the rest.
- Shell: bottom bar with the `tab` entries plus "More"; `#/more` lists the `more` entries. Unknown route redirects to `week`; every route has an error page.

### The `e2e` build
`vite build --mode e2e --outDir dist-e2e` resolves `#slots` to `slots.e2e.ts`: the normal slots, without `sync`'s Provider, and with `ui`'s Provider replaced by `FakeProvider`. A plugin fails the **release** build if any module under `src/ui/fake/` or `slots.e2e.ts` is in its graph. Both builds are served with the same headers. Playwright projects: `release-chromium` (`tests/e2e/release`), `app-chromium` and `app-webkit` (the other specs, on the `e2e` build).

### Start and configuration
```ts
interface AppConfig { format: 1; release: string }                                  // GET /config.json
loadConfig(): Promise<AppConfig | null>
```
A stored copy (`localStorage` `cave_shopping:config`) is returned at once and refreshed in the background. Without one, fetch with `cache: 'no-store'` and a 3 s limit. Failure or a wrong shape gives `null`; a bad reply never replaces a good copy. The app renders in every case. The API address is `location.origin`.

### PWA
- Manifest: name `Cave Shopping`, short name `Meals`; `id`, `start_url`, `scope` = `/`; `display: standalone`; three icons.
- Worker options in `vite.config.ts`: `registerType: 'prompt'`, so it waits and takes over only on `SKIP_WAITING`; `workbox`: `globPatterns` `**/*.{js,css,html,png,svg,woff2,json,webmanifest,wasm}`, `globIgnores` `config.json`, `maximumFileSizeToCacheInBytes` 3 MiB, `navigateFallback` `/index.html`, `navigateFallbackDenylist` `^/api/`, `^/status/`, `^/config\.json`, `cleanupOutdatedCaches`, `inlineWorkboxRuntime: true` (one `sw.js`). Every precache entry has `integrity`, so a server that switches releases during an install cannot mix them, and the revision of `index.html` also covers `headers.json`, so changed headers reach installed phones (`tools/build/precache.ts`). No `runtimeCaching`, `skipWaiting` or `clientsClaim` option.
- `UpdateBanner` registers `/sw.js` itself, not with `useRegisterSW`, which reloads every open tab, misses releases after one failed update and cannot reload on a first visit. It calls `registration.update()` on return to the foreground and hourly (offline errors ignored) and shows "Update available" with "Reload" and "Later" whenever a newer worker waits or has installed. "Reload" reloads only that tab; "Later" lasts until a still newer release.
- `public/sw-keep.js`, imported by the worker (`importScripts`), copies the running build's `/assets/*` aside before an update and serves them to tabs that still run it (at most 60 files). It copies only after the new build is stored, and gives kept files up when space is short. On the first install only it claims the open page. If the stored page is gone and the worker's fetch fails its integrity check, the server's page is shown.

### Server and headers
`server/app/main.ts` (WP1 until WP5 takes it over) listens only on the Unix socket `APP_SOCKET` (default `/run/caveshop/app.sock`, mode 0660, set by `chmod` after listening; the group comes from the folder, which WP16 prepares and only the two containers share), removes a stale socket, stops on `SIGTERM`. `APP_ROOT` defaults to the parent of its folder. It serves the files of `app/` (list read at start), headers from `headers.json`, and `/config.json` `{ format: 1, release: <version from release.json> }`; everything else is 404.

`tools/build/static.ts` holds the request handler, used by `main.ts` and `serve.mjs`, and WP5 keeps using it. `headers.json` is `{ "rules": [{ "match", "headers" }] }`. `match` is an exact path, or a prefix ending in `*`. **All** matching rules apply in file order; a later one overrides the same header.

- `/*`: policy `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer`; `Permissions-Policy: camera=(self)`.
- `Cache-Control`: `/`, `/index.html`, `/sw.js`, manifest `no-cache`; `/assets/*` `public, max-age=31536000, immutable`; `/config.json` `no-store`.
- Content types, `application/wasm` and `application/manifest+json` included, are in `static.ts`.

`serve.mjs` serves a build folder on a local TCP port with an invented config and 401 on `/api/me`. `check-server.mjs <url | --socket path>` checks any server's headers, types, config shape and 404s.

### Release package
`release.mjs` writes `release-<version>.tar.gz` (GNU tar, sorted names, owner 0, time of the commit, `gzip -n`):

| Inside | Content |
|---|---|
| `release.json` | `{ format: 1, version, commit, storeVersion, api }`; `api` is `SERVES_API`, and the update refuses a file without it; `storeVersion` is `STORE_VERSION`, read at build time. The server refuses a release with a lower one |
| `headers.json` | As above |
| `app/`, `server/` | `dist`, `dist-server` (`main.mjs` from the first release on) |
| `migrations/` | `server/migrations`, empty until WP5 |
| `deploy/` | Copy of `deploy`, if present (WP16) |

Assets: the archive, `.sha256` and `release-<version>.sigstore.json`, verified by the server for identity `…/.github/workflows/release.yml@refs/heads/main` (WP16).

### Lint rules that enforce the contracts
- All of `src`: no `toISOString`.
- `src/domain`, `logic`, `prices`, `optimiser`, `inventory`, `own-recipes`, `progress`: no `fetch`, `localStorage`, `sessionStorage`, `indexedDB`, `Math.random`, `Date.now`, `new Date()` without arguments. `src/optimiser/worker.ts` may read the clock.
- `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` only in `src/sync`, `src/app/config.ts`.

## 4. Scripts and workflows
Scripts: `dev`, `build`, `build:e2e`, `build:server`, `typecheck`, `lint`, `format`, `format:check`, `test` (`vitest run --project logic --project ui`), `test:db`, `test:build`, `test:privacy` (`node --test "tools/privacy/test/*.test.mjs"`), `test:e2e`, `check` (all of these except `test:e2e`, locally), `ci:times`. `package.json` is created by WP0: every script name that hooks, `privacy.yml`, the Claude rule or `setup.mjs` call keeps its meaning; if WP0 used `test` for its own suite, that becomes `test:privacy`. WP14 may add scripts.

### `ci.yml`
Triggers: `pull_request`, `push` to `main`, `workflow_call` with input `full` (releases). Jobs run side by side. Times are estimates, nothing measured; the limit is `timeout-minutes`. A branch without a pull request gets only `privacy`.

| Job | Content | Estimate | Limit |
|---|---|---|---|
| `privacy` (WP0's `privacy.yml`) | Every push, no `npm ci`, no path filter | 1 min | 5 |
| `quick` | `format:check`, `lint`, `typecheck` | 2 | 5 |
| `unit` | `test`, `test:privacy`; see long tests below | 2–3, full 5–10 | 5 on pull requests, else 15 |
| `build` | Both builds, server build, `test:build` | 2 | 5 |
| `e2e` | Two halves; each builds itself; Chromium projects | 3–5 | 8 |
| `e2e-webkit` | Two halves; `main` and release only | 4–5 | 12 |
| `screens` | Matrix `en`, `de`, `fa` (`SCREEN_LANG`), `test:screens --if-present` (WP14), interface changes only | 3–5 | 8 |
| `db` | `test:db` with PGlite and PostgreSQL 17 | 2–3, full 7–9 | 8 on pull requests, else 15 |

A pull request is expected to take about 6 minutes.

- **Long tests:** the workflow sets `SIM_SIZE` for all jobs: `small` on `pull_request`, else `full` (`main`, release). Every package's long tests read it, `unit` and `db` alike.
- **Safe skipping.** `e2e`, `screens` and `db` always start, check out the merge commit with `fetch-depth: 2`, run `changed.mjs <job>` on `git diff --name-only HEAD^1 HEAD` and guard later steps with `if`. Skip only if *every* file is on the job's harmless list: `e2e` and `db`: `docs/**`, `**/*.md`, `LICENSE`; `screens` also `server/**`, `deploy/**`, `tools/nutrition/**`, `tools/privacy/**`. Lock file, workflow, configuration, an empty list or an error means run. On `main` and with `full`, always run.
- PostgreSQL starts in a guarded `docker run` step (`services:` cannot be skipped), trust authentication on `127.0.0.1`, so no password in the file.
- **Cancelling:** group `ci-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}`, `cancel-in-progress: true`: a new push replaces only the same pull request's run; parallel pull requests and runs on `main` never cancel or queue behind each other. **`privacy` is never cancelled.**
- No collecting job: skipped counts as passed. The owner lists each pull-request job as a required check.
- **Caches:** npm through `setup-node`. Browsers by Playwright version, one per job, **only if it measures faster**: time both ways once in step 4, keep the faster, record it. The release `package` job uses no cache.
- **Watching:** each job adds its duration to the run summary. `npm run ci:times` (`gh`, read-only) prints median and slowest per job over the last 10 runs and fails if `quick`, `unit` or `privacy` on a pull request passed 3 minutes, or a whole pull request 8, twice. Run at every code review; first remedy: split `e2e`.
- `test-results` is uploaded (invented data only).

### `release.yml`
`workflow_dispatch`, any ref but `main` refused.
1. `privacy`: `uses: ./.github/workflows/privacy.yml`, `secrets: inherit`. `check`: `uses: ./.github/workflows/ci.yml`, `full: true`.
2. `package` (needs both, read-only): refuses an existing tag `v<version>`, builds, runs `release.mjs`, uploads the files.
3. `publish` (needs `package`; `contents`, `id-token`, `attestations`, `artifact-metadata: write`): downloads, attests with `actions/attest`, runs `gh release create v<version> --target <sha>`. It runs no repository or dependency code.

Default permission `contents: read`. Actions pinned: `checkout` v7.0.1 `3d3c42e5aac5ba805825da76410c181273ba90b1`, `setup-node` v7.2.0 `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`, `upload-artifact` v7.0.2 `cf430e030ddbb5b0abf93d22962f4752f3646cd9`, `download-artifact` v8.0.2 `9000827ccba6bdab643e8b6fd33ac0654aef8333`, `attest` v4.2.2 `1e69f48acb82d1966a394da916b4c1698aa569d6`.

## 5. Build steps
Needs WP0 merged (`package.json`, `.gitignore` with `.env*`, `privacy.yml`, hooks). Commit and push after each step whose checks pass (PLAN section 6). Two pull requests: steps 1–2, then 3–4.

1. Packages, TypeScript, Vite, Vitest, ESLint, Prettier, scripts; `ci.yml` with `quick`, `unit`, `build`. Scan the staged lock file with WP0 at once.
2. In parallel: (a) types, dates, random, stubs, lint rules; (b) i18n, slots, shell, panels, `e2e` build; (c) icons, manifest, service worker, update banner, config; (d) `static.ts`, headers, server, `release.mjs`.
3. End-to-end tests, remaining `ci.yml` jobs, `changed.mjs`, `ci-times.mjs`, `release.yml`, `DEVELOPMENT.md`.
4. Measure the job times and the browser cache.
5. First release by hand. WP14's early pull request follows; WP16 step 3 installs the release.

## 6. Tests
| "Done when" or rule | Test that can fail |
|---|---|
| Opens without a connection | `release-chromium`: wait for `serviceWorker.ready`, **stop the server**, reload `/` and `/#/list`: the root element carries `data-app-ready`, which `App` sets (no page text, so later screens do not break it) |
| Installable | Built manifest fields and icon pixel sizes; in a persistent context with full Chromium (`channel: 'chromium'`, not the headless shell or an incognito context) `Page.getInstallabilityErrors` is empty |
| Server paths stay with the server | With the worker active, opening `/api/me`, `/status/` and `/config.json` shows the server's answer, not the app; after stopping the server they fail; Cache Storage holds no entry for them. Removing a denylist line makes it fail |
| Every file is offline | Each file in `dist` except `sw.js` is in the precache list, a `.wasm` created by the test included |
| Updates | Real builds A, B, C: banner appears, page still runs A; after "Reload" it runs B; "Later"; a release after a failed update; two tabs, where only the one that asked reloads and the other can still load A's files; a first visit |
| Content policy | All end-to-end runs fail on any `securitypolicyviolation`; a planted inline script is blocked; `zod-setup` is the first import of `main.tsx` and every `worker.ts` |
| Config | No file, slow server, wrong shape, `format: 2`: app renders; a stored copy survives a bad reply and a stopped server |
| First server | Build `main.mjs`, lay out an unpacked release, start it on a temporary socket: `check-server.mjs` passes; a removed header makes it fail; a path outside `app/` gives 404 |
| `pg` in one file | A fixture entry that imports `pg`, built by `vite.server.config.ts`, runs and answers a request |
| Header rules | Exact, prefix, two matching rules with the same header, no match |
| No address, key or path in a release | Build with a canary variable set, unpack: no canary, no `config.json`, no private or `100.64/10` address, no `.ts.net` name, no private key, no database address with a password, no home-folder path, and every `http(s)` host is on a reviewed list. Planted values, created at runtime, each fail it |
| Release package | Layout, `release.json` with `storeVersion` and `api`, checksum; two runs on one commit give identical bytes |
| Fake port never ships | A release build with a planted import from `src/ui/fake/` fails; the `e2e` build renders a test fake |
| Workflows | Parsed: every job has `timeout-minutes`; `privacy.yml` has no path filter or cancelling; the `ci.yml` group is per pull request, else per run; `SIM_SIZE` is `small` only on pull requests; `package` needs `privacy` and `check`; `publish` needs `package` and runs no `npm` or repository script; no `continue-on-error`, no job-level `always()` |
| Safe skipping and times | `changed.mjs` with sample path lists, empty list and mixed lists; `ci-times.mjs` on invented run data passes and fails at the limits |
| Slots and panels | A fake slot's route, tab, "More" entry and panels render; `usePanels` omits a panel without content; Providers nest `sync`, `ui`, rest; message keys carry their prefix and do not collide |
| i18n | Fake dictionary with `getLang` `fa`: translation, English fallback, `isolate` on text in every language, numbers through `formatNumber`, plural from the raw count |
| Dates | Month and year ends, leap day, both clock changes; `todayBerlin` just after Berlin midnight in summer and winter; with Saturday shopping, a Sunday is its own week start and the Saturday after belongs to it; all seven shopping weekdays |
| Lint rules | ESLint API `lintText` reports each banned use per guarded folder; the exempt files pass |
| WP0 hooks still work | The WP0 scan of all files passes; `git config core.hooksPath` is unchanged after `npm ci` |

## 7. Risks and known limits
- Not tried, because nothing was installed: these versions together; `pg` bundled into one file; the offline, update and installability tests, also under WebKit; the order of the `zod` setup after bundling; the workflows and every time estimate; verifying the bundle without a GitHub account; the lock file against WP0's rules (then a reviewed exception, never `--no-verify`).
- Desktop Chromium and WebKit are not the phones. A fault found in WP16 step 3 comes back to WP1.
- Copied types are only as complete as the plans; an owner that needs a change edits `types.ts` through a contract change request.
- A waiting update applies only after "Reload" or a full close. The app's data belongs to its address.

## 8. Contract change requests
None.

## 9. Questions for the owner
None block building. Default to confirm at the first install: app name `Cave Shopping`, label `Meals`.
