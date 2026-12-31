// `node src/data/recipes/tools/new-recipe.ts <id>` writes a recipe file from its
// row in the table and never overwrites one. Goes after step 5 of WP-3.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expected } from '../test/expected.ts';
import { renderRecipe } from './render.ts';

const id = process.argv[2] ?? '';
const row = Object.hasOwn(expected, id) ? expected[id] : undefined;
if (!row) {
  console.error(`No row "${id}" in test/expected.ts`);
  process.exit(1);
}
const file = fileURLToPath(new URL(`../${row.folder}/${id}.ts`, import.meta.url));
writeFileSync(file, renderRecipe(id, row), { flag: 'wx' });
console.log(file);
