// Median and slowest duration per CI job over the last 10 runs, from GitHub
// (read-only, through `gh`). Fails if a pull request got slow twice.
//   npm run ci:times
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RUNS = 10;
const JOB_LIMIT = 180; // seconds, for the jobs below on a pull request
const WATCHED = ['quick', 'unit', 'privacy'];
const PR_LIMIT = 480; // seconds, for a whole pull request

const median = (sorted) => {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const at = (time) => Date.parse(time) / 1000;

/** `runs`: { event, sha, jobs: [{ name, conclusion, startedAt, completedAt }] }, newest first. */
export function summarise(runs) {
  const jobs = new Map();
  const pulls = new Map();
  for (const run of runs) {
    for (const job of run.jobs) {
      if (job.conclusion === 'skipped' || !job.startedAt || !job.completedAt) continue;
      const times = jobs.get(job.name) ?? [];
      if (times.length < RUNS) {
        times.push({ seconds: at(job.completedAt) - at(job.startedAt), event: run.event });
        jobs.set(job.name, times);
      }
      if (run.event !== 'pull_request') continue;
      // The workflows of one push belong together.
      const pull = pulls.get(run.sha) ?? { from: Infinity, to: -Infinity };
      pull.from = Math.min(pull.from, at(job.startedAt));
      pull.to = Math.max(pull.to, at(job.completedAt));
      pulls.set(run.sha, pull);
    }
  }

  const rows = [];
  const problems = [];
  for (const [name, times] of jobs) {
    const sorted = times.map((t) => t.seconds).sort((a, b) => a - b);
    rows.push({ name, runs: sorted.length, median: median(sorted), slowest: sorted.at(-1) });
    const slow = times.filter((t) => t.event === 'pull_request' && t.seconds > JOB_LIMIT);
    if (WATCHED.includes(name) && slow.length >= 2) {
      problems.push(`${name} passed ${JOB_LIMIT / 60} minutes ${slow.length} times on pull requests`);
    }
  }
  const whole = [...pulls.values()].slice(0, RUNS).filter(({ from, to }) => to - from > PR_LIMIT);
  if (whole.length >= 2) {
    problems.push(`a whole pull request passed ${PR_LIMIT / 60} minutes ${whole.length} times`);
  }
  return { rows, problems };
}

function fetchRuns() {
  const gh = (...args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
  return ['ci.yml', 'privacy.yml'].flatMap((workflow) =>
    // More than 10, so that there are enough pull-request runs among them.
    gh(
      'run',
      'list',
      '--workflow',
      workflow,
      '--status',
      'completed',
      '--limit',
      '30',
      '--json',
      'databaseId,event,headSha,conclusion',
    )
      .filter((run) => run.conclusion !== 'cancelled')
      .map((run) => ({
        event: run.event,
        sha: run.headSha,
        jobs: gh('run', 'view', String(run.databaseId), '--json', 'jobs').jobs,
      })),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rows, problems } = summarise(fetchRuns());
  console.table(rows);
  for (const problem of problems) console.error(problem);
  process.exit(problems.length ? 1 : 0);
}
