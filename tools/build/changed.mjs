// Says whether a CI job has to run, from the files of the merge commit:
//   node tools/build/changed.mjs <e2e | db | screens>
// It skips only if every file is harmless for the job. Anything unclear means run.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const prose = [/^docs\//, /\.md$/, /^LICENSE$/];
const harmless = {
  e2e: prose,
  db: prose,
  screens: [...prose, /^server\//, /^deploy\//, /^tools\/nutrition\//, /^tools\/privacy\//],
};

export function needed(job, files) {
  const list = harmless[job];
  if (!list || files.length === 0) return true;
  return !files.every((file) => list.some((pattern) => pattern.test(file)));
}

export function decide(job, env, diff) {
  // `main` and releases always run everything.
  if (env.GITHUB_EVENT_NAME !== 'pull_request' || env.FULL === 'true') return true;
  try {
    return needed(job, diff().split('\0').filter(Boolean));
  } catch {
    return true;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const job = process.argv[2];
  const diff = () =>
    execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', 'HEAD^1', 'HEAD'], {
      encoding: 'utf8',
    });
  const run = decide(job, process.env, diff);
  console.log(`${job}: ${run ? 'run' : 'skip'}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${run}\n`);
}
