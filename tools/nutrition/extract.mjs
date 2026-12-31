// Reads the BLS archive named by CAVE_BLS_FILE, which stays outside the repository.
//   node tools/nutrition/extract.mjs              writes the matched rows to bls-extract.json
//   node tools/nutrition/extract.mjs candidates   prints candidates for the seeds, without energy values
import { realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attribution } from '../../src/data/ingredients/attribution.ts';
import { formatJson, readInput } from './build.mjs';
import { BLS_VERSION, readFoods } from './lib/bls.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export function archivePath(path, root = ROOT) {
  if (!path) throw new Error('set CAVE_BLS_FILE to the archive, outside the repository');
  const real = realpathSync(path);
  const inside = relative(realpathSync(root), real);
  if (!inside.startsWith('..') && !isAbsolute(inside))
    throw new Error('the archive must not lie inside the repository');
  return real;
}

/** Only the rows the matches need, so that the build runs without the archive. */
export function makeExtract(matches, { sha256, foods }) {
  const codes = [...new Set(Object.values(matches).flatMap((m) => [m.code, m.cookedCode ?? []].flat()))];
  return {
    attribution,
    sha256,
    version: BLS_VERSION,
    foods: Object.fromEntries(
      codes.sort().map((code) => {
        const food = foods.get(code);
        if (!food) throw new Error(`no food with code ${code}`);
        return [code, { de: food.de, en: food.en, values: food.values }];
      }),
    ),
  };
}

const COOKED =
  /gekocht|gegart|gebraten|gegrillt|gedünstet|gedämpft|geschmort|gebacken|frittiert|pochiert|gargezogen|getoastet|geröstet/i;
const EXTRAS = ['paniert', 'backteig', 'mariniert', 'gesüßt', ' in öl', 'saft', 'pulver'];

const norm = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9äöüß%,]+/g, ' ')
    .trim();
const trigrams = (text) => {
  const padded = `  ${norm(text)} `;
  return new Set(Array.from({ length: padded.length - 2 }, (_, i) => padded.slice(i, i + 3)));
};
const overlap = (a, b) => (2 * [...a].filter((x) => b.has(x)).length) / (a.size + b.size);

export function score(seed, food) {
  const name = norm(food.de);
  const words = new Set(name.split(' '));
  const query = norm(seed.search.de).split(' ');
  let result =
    query.reduce((sum, w) => sum + (words.has(w) ? 1 : w.length > 4 && name.includes(w) ? 0.6 : 0), 0) /
    query.length;
  result += overlap(trigrams(seed.search.de), trigrams(food.de));
  result += 0.5 * overlap(trigrams(seed.search.en), trigrams(food.en));
  if (seed.state !== 'ready' && COOKED.test(food.de)) result -= 1;
  if (seed.state !== 'drained' && /konserve|abgetropft/.test(name)) result -= 0.7;
  if (seed.state === 'drained' && !name.includes('abgetropft')) result -= 0.7;
  for (const extra of EXTRAS)
    if (` ${name}`.includes(extra) && !` ${norm(seed.search.de)}`.includes(extra)) result -= 0.7;
  return result;
}

/** The best entries for a seed: codes and names only, so that no value sways the choice. */
export function candidates(seed, foods, count = 20) {
  return (
    [...foods.values()]
      // X and Y are finished dishes.
      .filter((food) => !/^[XY]/.test(food.code))
      .map((food) => ({ food, score: score(seed, food) }))
      .sort((a, b) => b.score - a.score || a.food.code.localeCompare(b.food.code))
      .slice(0, count)
      .map(({ food }) => ({ code: food.code, de: food.de, en: food.en }))
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = archivePath(process.env.CAVE_BLS_FILE);
  const dir = join(ROOT, 'tools/nutrition');
  const input = await readInput(dir);
  const bls = await readFoods(path);
  console.error(`SHA-256 ${bls.sha256}, ${bls.foods.size} foods`);
  if (process.argv[2] === 'candidates') {
    const wanted = process.argv.slice(3);
    for (const seed of input.seeds)
      if (!seed.infusion && (wanted.length === 0 || wanted.includes(seed.id)))
        console.log(
          JSON.stringify({
            id: seed.id,
            name: seed.name,
            state: seed.state,
            candidates: candidates(seed, bls.foods),
          }),
        );
  } else {
    const out = join(dir, 'bls-extract.json');
    writeFileSync(out, await formatJson(makeExtract(input.matches, bls), out));
  }
}
