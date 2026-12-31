# Development

Contracts: [ARCHITECTURE.md](ARCHITECTURE.md). Commits and merging: [PRIVACY.md](PRIVACY.md).

## Setup

Node 22 (at least 22.22.2; `.nvmrc`).

```sh
npm ci
npm run setup                       # the privacy hooks, see PRIVACY.md
npx playwright install chromium webkit
```

Dependencies run no code at install time (`.npmrc`). WebKit needs system libraries that Playwright names when they are missing; on a system it does not support, WebKit runs only on GitHub.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | App on `127.0.0.1` with hot reload; no service worker |
| `npm run check` | Everything below except the browser tests |
| `npm run format`, `format:check`, `lint`, `typecheck` | |
| `npm test` | Unit and interface tests (`*.test.ts` in node, `src/**/*.test.tsx` in jsdom) |
| `npm run test:db` | `server/tests` |
| `npm run test:privacy` | The privacy check's own tests |
| `npm run build`, `build:e2e`, `build:server` | `dist`, `dist-e2e`, `dist-server` |
| `npm run test:build` | `tools/build/*.dist.test.ts`; needs `build` and `build:server` |
| `npm run test:e2e` | Browser tests; needs `build` and `build:e2e` first |
| `npm run ci:times` | Job durations of the last runs (`gh`, read-only) |

`node tools/build/serve.mjs dist` serves a build with the real headers on `127.0.0.1`. `node tools/build/check-server.mjs <url>` or `--socket <path>` checks a server. `node tools/build/icons.mjs` draws the icons again.

## `.env.config.json`

In `npm run dev`, `/config.json` comes from this ignored file in the project folder:

```json
{ "format": 1, "release": "dev" }
```

The app has no build variables and no server address: the API is at `location.origin`.

## Slots

Each interface package has a folder with `slot.tsx` (default export: an `AppSlot`, types in `src/app/slot-types.ts`) and `messages.ts` (default export: a flat object without imports, keys prefixed with the slot id). Only the owner edits them. The registry is `src/app/slots.ts`; its order is the order of panels and of Providers, `sync` outermost.

- Routes are relative (`week`, or `stock/*` for sub-paths). A tab or "More" entry is a `nav` entry with an absolute `to`.
- Panels: `panels: { WeekCard: [{ Component, useHasContent? }] }`. A screen renders `<SlotPanels place="WeekCard" props={{ weekStart }} />`, or calls `usePanels('WeekCard', { weekStart })` to get the panels with content.
- Translations go in `src/i18n/<lang>/<slot id>.ts`, `export default { … }`.

## WP6 screens

Each step of [WP-6](plans/WP-6.md) owns folders under `src/ui`. A folder has `messages.ts` (keys `ui.<folder>.*`), `messages.de.ts` (German), `routes.tsx` (every element inside `<PortGate>`, which sends to the first start while signed out or "I am…" is open; none in `status` and `eating-out`), and `index.ts` for what other folders may import. All are wired already: nobody edits `slot.tsx` or `messages.ts` one level up.

| Step | Folders | Other shared files it owns | Gives other folders (`index.ts`) |
|---|---|---|---|
| 2a | `start`, `settings` | – | – |
| 2b | `week` | `model/swapCandidates.ts`, `model/mainAction.ts` | `weekInput`, `problemText`, route `week/swap` (`swapPath`) |
| 2c | `recipe`, `weigh` | – | `MarkCooked` |
| 2d | `list` | `model/deriveList.ts` | – |
| 2e | `status` | `model/undo.ts` | `StatusArea` (top of week and list) |
| 2f | `eating-out` | – | `EatOutButton({date, dayId, onMeal})` for a day header, `EatOutMealActions({planId, mealKey, onDone})` for the meal sheet, `EatOutHost` (in `PortGate`) for the bar's "Change" |
| 2g | `foods` | `model/foodFit.ts`, `model/foodChoice.ts` | `DontWant`, `FoodSelector({personId})`, `RulesPicker({personId})`, `ThisWeekSheet({open, onClose})` |

What another step gives is already there as a stand-in with its final signature: use it, and let its owner fill it in. Panels of other packages (`MealExtras` and the rest) come from WP1's slot components.

A screen, as in the example in each folder:

```tsx
export function XScreen() {
  const port = usePort(); // ../port.ts
  const pots = useSnapshot((s) => s.pots); // the selector may build new arrays
  const remove = async (id: Id) => {
    const opId = newId(); // one opId = one undo step
    await port.dispatch({ opId, kind: 'deletePot', id });
    showBar({ message: t('ui.x.removed'), undo: opId });
  };
  return (
    <Screen title={t('ui.x.title')} back="/settings" actions={/* one main button */}>
      …
    </Screen>
  );
}
```

- **Base** (`base/index.ts`): `Screen`, `Button`, `LinkButton`, `Sheet`, `Rows`, `Row`, `CheckRow`, `Field`, `NumberField`, `SelectField`, `Stepper`, `Segments`, `Card`, `Badge`, `StateView`, `SyncLabel`, `DishName`, `ProductName`, `showBar`. `#/kit` in the e2e build shows them. Colours and sizes are the variables of `base/tokens.css`; own styles go in a CSS module in your folder, with logical properties.
- **Planning logic** comes only from `model/logic.ts` (re-exports of `src/logic`; the lactose-free fields are added there for now; `eatOut` runs in the planner's worker, `planner/client.ts`) and `model/inventory.ts` (stand-ins with WP11's signatures until it is merged). **Types of unmerged packages** come from `port.ts`. **Today** is `useToday()`. Links: `paths.ts`; read a query with `new URLSearchParams(useLocation().search)` (`useSearchParams` fails the release check).
- **Tests** (`*.test.tsx` beside the screen) render inside `<PortProvider port={createFakePort('offline')} today={FAKE_TODAY}>`, with a router if there are links. `port.changes` records dispatches, `port.remote(change)` is the other phone, `port.replies` sets sign-in and `build` answers. Only tests may import `fake/`.
- **In a browser:** `npm run build:e2e && node tools/build/serve.mjs dist-e2e 4174`, then `/?scenario=twoPlans&today=2027-01-06#/week` (names in `fake/scenarios.ts`). Add your routes to `SCREENS` in `tests/e2e/wp6-base.spec.ts`, or check them with the same helpers in your own spec. `SHOTS=<folder>` writes screenshots.
- "Add to this trip" is `dispatch({ kind: 'addToTrip', itemId })`: it adds a manual row to this week's list, as `list` of a row cannot change. The list leaves out a stock-up row whose ingredient has such a row.
- The list follows every change through `setListWriter((tx, s, today) => writeList(tx, deriveAll(s, …)))`, which step 2d calls in `list/routes.tsx`; both ports run it after each change and undo (`writeFollowing` in `changes.ts`).
- The fake port runs WP5's `openMemorySync` through `changes.ts`, so it refuses what the store refuses. It derives no list. If you need more in a shared file, ask; do not work around it.

## Tests

- Browser tests: `tests/e2e/wp<n>-*.spec.ts`. They run on the `e2e` build: no server, `src/ui/fake` instead of the real port. Import `test` and `expect` from `./fixtures.ts`, which fails a run on any violation of the content policy. Wait for `html[data-app-ready]`. `tests/e2e/release` is for the build that ships.
- Long tests read `SIM_SIZE`: `small` on pull requests, else `full`.
- On GitHub the `db` job also has PostgreSQL 17, reached through `PGHOST`, `PGPORT`, `PGUSER` and `PGDATABASE`, without a password.

## Release

1. Raise `version` in `package.json` (`npm version <version> --no-git-tag-version`) through a pull request.
2. On `main`: Actions → `release` → "Run workflow". It runs the privacy check and all of `ci.yml`, packs, attests and creates the release `v<version>`. An existing tag is refused.
3. The home server fetches it and verifies the attestation.

To look at a release locally: `npm run build && npm run build:server && node tools/build/release.mjs`, which writes `release/`.

A new `http(s)` host in the built app fails `test:build`. Look where it comes from, then add it to `HOSTS` in `tools/build/release-scan.ts`.

## Job times and the browser cache

The jobs have no browser cache. It is to be added only if it measures faster: run the `e2e` job once as it is and once with an `actions/cache` step for `~/.cache/ms-playwright`, keyed by the Playwright version, keep the faster one and record both times here.

Nothing is measured on GitHub yet. On a development machine, 31 December 2026, from a fresh clone, with a warm npm cache and the browsers present:

| Job | Steps | Seconds |
|---|---|---|
| `quick` | `npm ci`, `format:check`, `lint`, `typecheck` | 7 |
| `unit` | `npm ci`, `test`, `test:privacy` (59 of the seconds) | 63 |
| `build` | `npm ci`, three builds, `test:build` | 13 |
| `e2e` | `npm ci`, two builds, the Chromium projects (16 tests) | 11 |
| `db` | `npm ci`, `test:db` (no tests yet, no PostgreSQL) | 3 |
| `package` | `npm ci`, two builds, `release.mjs` | 4 |

GitHub adds the start of the runner, the checkout and, for `e2e`, the browser install with its system packages (the download alone, with WebKit, took 26 s here). `e2e-webkit` and `screens` were not measured: WebKit does not start on the development machine, and there are no screenshot tests yet.
