// Matching ids to BLS codes: the candidates in batches for the picker, and the
// check of what comes back. Neither holds an energy or nutrient value.
//   node tools/nutrition/match.mjs batches <dir>   needs CAVE_BLS_FILE
//   node tools/nutrition/match.mjs check <dir>     checks <dir>/batch-NN.answers.json
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INGREDIENT_IDS } from '../../src/data/ingredients/ids.ts';
import { readInput } from './build.mjs';
import { archivePath, candidates } from './extract.mjs';
import { readFoods } from './lib/bls.mjs';

export const BATCH_SIZE = 20;
const COOKED = /gekocht|gegart/i;

/**
 * One entry per seed that needs a BLS row, in the order of the id list. A dry
 * food with a cooked factor also gets cooked entries, for the cross-check.
 */
export function makeBatches(seeds, foods, ids = INGREDIENT_IDS, size = BATCH_SIZE) {
  const cooked = new Map([...foods].filter(([, food]) => COOKED.test(food.de)));
  const entries = seeds
    // A version takes the row of its ordinary food.
    .filter((seed) => !seed.infusion && !seed.versionOf)
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    .map((seed) => {
      const entry = {
        id: seed.id,
        name: seed.name,
        state: seed.state,
        candidates: candidates(seed, foods),
      };
      if (seed.state === 'dry' && seed.cookedFactor) {
        const search = { de: `${seed.search.de} gekocht`, en: `${seed.search.en} boiled` };
        entry.cookedCandidates = candidates({ state: 'ready', search }, cooked, 10);
      }
      return entry;
    });
  return Array.from({ length: Math.ceil(entries.length / size) }, (_, i) =>
    entries.slice(i * size, (i + 1) * size),
  );
}

const KEYS = ['id', 'codes', 'cookedCode', 'reason', 'unsure'];

/** What is wrong with the answers to one batch; empty when they can be used. */
export function checkAnswers(batch, answers) {
  if (!Array.isArray(answers)) return ['the answers are not a list'];
  const wrong = [];
  const asked = new Map(batch.map((entry) => [entry.id, entry]));
  const seen = new Set();
  for (const answer of answers) {
    const { id, codes, cookedCode, reason, unsure } = answer ?? {};
    const entry = asked.get(id);
    if (!entry) {
      wrong.push(`${id}: not asked`);
      continue;
    }
    if (seen.has(id)) wrong.push(`${id}: answered twice`);
    seen.add(id);
    for (const key of Object.keys(answer)) if (!KEYS.includes(key)) wrong.push(`${id}: unknown field ${key}`);
    if (unsure !== undefined && typeof unsure !== 'boolean') wrong.push(`${id}: unsure is not true or false`);
    if (typeof reason !== 'string' || reason.trim() === '') wrong.push(`${id}: no reason`);
    if (!Array.isArray(codes) || codes.length > 3 || new Set(codes).size !== codes.length) {
      wrong.push(`${id}: codes must be up to three different codes`);
      continue;
    }
    if (codes.length === 0 && unsure !== true) wrong.push(`${id}: no code and not unsure`);
    const offered = (list, code) => list?.some((c) => c.code === code);
    for (const code of codes)
      if (!offered(entry.candidates, code)) wrong.push(`${id}: ${code} was not offered`);
    if (cookedCode !== undefined && !offered(entry.cookedCandidates, cookedCode))
      wrong.push(`${id}: ${cookedCode} was not offered as cooked`);
  }
  for (const id of asked.keys()) if (!seen.has(id)) wrong.push(`${id}: no answer`);
  return wrong;
}

export const README = `# Matching batches

For every entry of \`batch-NN.json\` pick the BLS entry that is the food as it is
bought, in the \`state\` given: \`raw\`, \`dry\`, \`drained\` or \`ready\`. The name says
which version is meant: fat level, with or without bone, plain or sweetened.
There are no energy or nutrient values, on purpose: choose by name alone, and do
not look any up.

Write \`batch-NN.answers.json\` next to the batch, a list with one object per id:

    [
      { "id": "carrot", "codes": ["G000000"], "reason": "raw carrot" },
      { "id": "example", "codes": [], "reason": "no entry is this food", "unsure": true }
    ]

- \`codes\`: up to three codes from \`candidates\`, best first. Never another code.
- \`reason\`: one short sentence.
- \`unsure\`: \`true\` where needed, and always where \`codes\` is empty. Better
  unsure than a near miss.
- \`cookedCode\`: only where the entry has \`cookedCandidates\`: the same food boiled
  in water. Leave it out if none is.

Hint: for pork shoulder we mean the meat without fat and rind.

Then check, from the repository: \`node tools/nutrition/match.mjs check <this folder>\`
`;

const batchFiles = (dir) => readdirSync(dir).filter((name) => /^batch-\d+\.json$/.test(name));

/** All findings of a folder of batches and answers. */
export function checkFolder(dir) {
  const names = batchFiles(dir).sort();
  if (names.length === 0) return ['no batches in the folder'];
  const json = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  return names.flatMap((name) => {
    const answers = name.replace('.json', '.answers.json');
    if (!existsSync(join(dir, answers))) return [`${answers}: missing`];
    return checkAnswers(json(name), json(answers)).map((line) => `${answers}: ${line}`);
  });
}

export function writeBatches(dir, batches) {
  mkdirSync(dir, { recursive: true });
  batches.forEach((batch, i) => {
    const name = `batch-${String(i + 1).padStart(2, '0')}.json`;
    writeFileSync(join(dir, name), `${JSON.stringify(batch, null, 1)}\n`);
  });
  writeFileSync(join(dir, 'README.md'), README);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, dir] = process.argv.slice(2);
  if (!['batches', 'check'].includes(mode) || !dir) throw new Error('usage: match.mjs batches|check <dir>');
  if (mode === 'batches') {
    const input = await readInput(fileURLToPath(new URL('.', import.meta.url)));
    const bls = await readFoods(archivePath(process.env.CAVE_BLS_FILE));
    const batches = makeBatches(input.seeds, bls.foods);
    writeBatches(dir, batches);
    console.log(`SHA-256 ${bls.sha256}: ${batches.flat().length} ids in ${batches.length} batches`);
  } else {
    const wrong = checkFolder(dir);
    for (const line of wrong) console.log(line);
    console.log(`${wrong.length} findings`);
    process.exitCode = wrong.length > 0 ? 1 : 0;
  }
}
