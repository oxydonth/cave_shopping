import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// The rules that enforce the shared contracts. A later block replaces the options of
// an earlier one, so every block lists everything that holds for its files.

const noToISOString = [
  {
    selector: "MemberExpression[property.name='toISOString']",
    message: 'Dates are Europe/Berlin days. Use src/domain/dates.ts or todayBerlin().',
  },
  {
    selector: "MemberExpression[property.value='toISOString']",
    message: 'Dates are Europe/Berlin days. Use src/domain/dates.ts or todayBerlin().',
  },
];
const noClock = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'Logic is pure: the caller passes in today.',
  },
  { selector: "CallExpression[callee.name='Date']", message: 'Logic is pure: the caller passes in today.' },
];

const network = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'];
const storage = ['localStorage', 'sessionStorage', 'indexedDB'];
const holders = ['window', 'self', 'globalThis'];

const bannedGlobals = (names, message) => ['error', ...names.map((name) => ({ name, message }))];
const members = (names, message) =>
  holders.flatMap((object) => names.map((property) => ({ object, property, message })));

const networkMessage = 'Only src/sync and src/app/config.ts use the network.';
const pureMessage = 'Logic is pure: no network, clock, randomness or storage.';
const random = { object: 'Math', property: 'random', message: 'Use rng(seed) from src/domain/random.ts.' };
const now = { object: 'Date', property: 'now', message: pureMessage };

const pure = ['domain', 'logic', 'prices', 'optimiser', 'inventory', 'own-recipes', 'progress'].map(
  (folder) => `src/${folder}/**/*.{ts,tsx}`,
);

export default tseslint.config(
  {
    ignores: [
      'dist*/**',
      'release/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'tools/privacy/**',
      '.githooks/**',
      '.claude/**',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['**/*.{ts,tsx}'], ...reactHooks.configs.flat.recommended },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-syntax': ['error', ...noToISOString],
      'no-restricted-globals': bannedGlobals(network, networkMessage),
      'no-restricted-properties': ['error', ...members(network, networkMessage)],
    },
  },
  {
    files: ['src/sync/**/*.{ts,tsx}', 'src/app/config.ts'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off' },
  },
  {
    files: pure,
    rules: {
      'no-restricted-syntax': ['error', ...noToISOString, ...noClock],
      'no-restricted-globals': bannedGlobals([...network, ...storage], pureMessage),
      'no-restricted-properties': ['error', ...members([...network, ...storage], pureMessage), random, now],
    },
  },
  {
    files: ['src/optimiser/worker.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...noToISOString],
      'no-restricted-properties': ['error', ...members([...network, ...storage], pureMessage), random],
    },
  },
  { files: ['public/**/*.js'], languageOptions: { globals: globals.serviceworker } },
  {
    files: [
      'tools/**/*.{js,mjs}',
      'tests/**/*.mjs',
      '*.js',
      'server/**',
      'tools/**',
      'tests/**',
      'deploy/**',
      '*.config.ts',
    ],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
