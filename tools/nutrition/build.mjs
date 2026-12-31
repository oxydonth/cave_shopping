// Seeds, matches and the extract to src/data/ingredients/{ingredients,sources}.json.
// `--check` compares without writing. See docs/plans/WP-2.md.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { INGREDIENT_IDS, IDS_BY_AISLE } from '../../src/data/ingredients/ids.ts';
import { FAMILIES, VINEGAR } from '../../src/data/ingredients/lists.ts';
import { audit } from './lib/audit.mjs';
import { ARCHIVE_SHA256 } from './lib/bls.mjs';
import { fromBls, fromOther } from './lib/energy.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const aisleOf = (id) => Object.keys(IDS_BY_AISLE).find((aisle) => IDS_BY_AISLE[aisle].includes(id));

function entryOf(seed, matches, extract, aisle) {
  const match = matches[seed.id];
  const food = match && extract.foods[match.code];
  const given = seed.sources ?? {};
  let nutrition;
  let source = { kind: 'other', ref: '' };
  let nutritionSource;
  if (match) {
    nutrition = food ? fromBls(food.values) : undefined;
    source = { kind: 'bls', ref: match.code };
    nutritionSource = food && {
      key: `bls:${match.code}`,
      quality: match.analogue ? 'analogue' : 'published',
      ...(match.note ? { note: match.note } : {}),
    };
  } else if (seed.other) {
    nutrition = fromOther(seed.other);
    source = { kind: seed.other.kind, ref: seed.other.ref };
    nutritionSource = given.nutrition;
  }
  const per100g = nutrition?.per100g;

  const ingredient = {
    id: seed.id,
    name: { de: seed.name.de, en: seed.name.en },
    source,
    per100g,
    edibleShare: seed.edibleShare,
    gramsPerPiece: seed.gramsPerPiece,
    pieceStep: seed.pieceStep,
    gramsPerMl: seed.gramsPerMl,
    cookedFactor: seed.cookedFactor,
    packs: seed.packs,
    keepsDays: seed.keepsDays,
    aisle,
    stockUp: aisle === 'speciality',
    labels: seed.labels,
    retired: seed.retired,
    rawAnimal: seed.rawAnimal,
    family: seed.family,
  };
  for (const [key, value] of Object.entries(ingredient)) if (value === undefined) delete ingredient[key];

  const sources = {
    ...(per100g && nutritionSource ? { nutrition: nutritionSource } : {}),
    edibleShare: given.edibleShare,
    packs: given.packs,
    keepsDays: given.keepsDays,
    cookedFactor: given.cookedFactor,
    gramsPerPiece: given.gramsPerPiece,
    gramsPerMl: given.gramsPerMl,
    otherKcal: nutrition?.otherKcal ?? 0,
  };
  const cooked = match?.cookedCode ? extract.foods[match.cookedCode] : undefined;
  return { seed, ingredient, sources, match, food, cooked };
}

/** Pure: everything it needs is passed in. `failed` holds what stops the build. */
export function build({
  seeds,
  matches,
  extract,
  ranges,
  lock,
  aliases,
  accepted,
  ids = INGREDIENT_IDS,
  families = FAMILIES,
  vinegar = VINEGAR,
}) {
  const at = (id) => (ids.indexOf(id) + 1 || ids.length + 1) - 1;
  const entries = seeds
    .map((seed) => entryOf(seed, matches, extract, aisleOf(seed.id)))
    .sort((a, b) => at(a.seed.id) - at(b.seed.id));
  const findings = audit(entries, { ids, aisleOf, families, vinegar, ranges, lock, aliases, accepted });
  // Rows from another archive than the reviewed one must not reach the app.
  if (
    (extract.sha256 !== undefined || Object.keys(extract.foods).length > 0) &&
    extract.sha256 !== ARCHIVE_SHA256
  )
    findings.push({ id: 'bls-extract', rule: 'sources', level: 'error', values: { field: 'sha256' } });
  const failed = findings.filter((f) => f.level === 'error' || !matches[f.id]?.note);
  const unused = entries.flatMap((e) => (e.food ? [[e.seed.id, fromBls(e.food.values)]] : []));
  return {
    ingredients: entries.map((e) => e.ingredient),
    sources: Object.fromEntries(entries.map((e) => [e.seed.id, e.sources])),
    findings,
    failed,
    report: {
      assumedZero: unused.filter(([, n]) => n.assumedZero?.length).map(([id, n]) => [id, n.assumedZero]),
      blocked: unused.filter(([, n]) => n.missing).map(([id, n]) => [id, n.missing]),
    },
  };
}

const json = (path, fallback) =>
  existsSync(path) || fallback === undefined ? JSON.parse(readFileSync(path, 'utf8')) : fallback;

export async function formatJson(value, path) {
  const options = await resolveConfig(join(ROOT, 'package.json'));
  return format(JSON.stringify(value), { ...options, filepath: path });
}

export async function readInput(dir) {
  const seeds = readdirSync(join(dir, 'seed'))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => json(join(dir, 'seed', name)));
  return {
    seeds,
    matches: json(join(dir, 'matches.json'), {}),
    extract: json(join(dir, 'bls-extract.json'), { foods: {} }),
    ranges: json(join(dir, 'ranges.json'), {}),
    lock: json(join(dir, 'ranges.lock.json'), null),
    accepted: json(join(dir, 'shared-aliases.json'), {}),
  };
}

/** Writes the two files, or with `check` compares them. Returns what is wrong. */
export async function run(input, outDir, { check = false } = {}) {
  const result = build(input);
  const stale = [];
  if (result.failed.length === 0) {
    for (const [name, value] of [
      ['ingredients.json', result.ingredients],
      ['sources.json', result.sources],
    ]) {
      const path = join(outDir, name);
      const text = await formatJson(value, path);
      if (!check) writeFileSync(path, text);
      else if (!existsSync(path) || readFileSync(path, 'utf8') !== text) stale.push(name);
    }
  }
  return { ...result, stale };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { aliases } = await import('../../src/data/ingredients/aliases.ts');
  const input = { ...(await readInput(join(ROOT, 'tools/nutrition'))), aliases };
  const result = await run(input, join(ROOT, 'src/data/ingredients'), {
    check: process.argv.includes('--check'),
  });
  for (const f of result.failed) console.log(`${f.level} ${f.rule} ${f.id} ${JSON.stringify(f.values)}`);
  for (const [id, names] of result.report.assumedZero) console.log(`counted as 0: ${id} ${names.join(' ')}`);
  for (const name of result.stale) console.log(`out of date: ${name}`);
  console.log(
    `${result.ingredients.length} ingredients, ${result.failed.length} findings that stop the build`,
  );
  process.exitCode = result.failed.length > 0 || result.stale.length > 0 ? 1 : 0;
}
