import { describe, expect, it } from 'vitest';
import { summarise } from './ci-times.mjs';

const time = (seconds: number) => new Date(Date.UTC(2027, 0, 1) + seconds * 1000).toJSON();
const job = (name: string, seconds: number, from = 0, conclusion = 'success') => ({
  name,
  conclusion,
  startedAt: time(from),
  completedAt: time(from + seconds),
});
const run = (sha: string, jobs: ReturnType<typeof job>[], event = 'pull_request') => ({ event, sha, jobs });

describe('summarise', () => {
  it('gives median and slowest, and passes at the limits', () => {
    const runs = [
      run('a', [job('quick', 180), job('e2e', 480)]),
      run('b', [job('quick', 60), job('e2e', 0, 0, 'skipped')]),
      run('c', [job('quick', 181)]),
    ];
    const { rows, problems } = summarise(runs);
    expect(rows.find((row) => row.name === 'quick')).toEqual({
      name: 'quick',
      runs: 3,
      median: 180,
      slowest: 181,
    });
    expect(rows.find((row) => row.name === 'e2e')!.runs).toBe(1);
    expect(problems).toEqual([]);
  });

  it.each(['quick', 'unit', 'privacy'])('fails when %s passed 3 minutes twice', (name) => {
    expect(summarise([run('a', [job(name, 181)]), run('b', [job(name, 200)])]).problems).toHaveLength(1);
  });

  it('counts pull requests only, and watched jobs only', () => {
    const runs = [
      run('a', [job('quick', 900), job('e2e', 400)], 'push'),
      run('b', [job('quick', 900)], 'push'),
      run('c', [job('e2e', 400)]),
      run('d', [job('e2e', 400)]),
    ];
    expect(summarise(runs).problems).toEqual([]);
  });

  it('joins the workflows of one push, and fails for two slow pull requests', () => {
    const slow = (sha: string) => [run(sha, [job('e2e', 400)]), run(sha, [job('privacy', 30, 460)])];
    expect(summarise(slow('a')).problems).toEqual([]);
    expect(summarise([...slow('a'), ...slow('b')]).problems).toEqual([
      'a whole pull request passed 8 minutes 2 times',
    ]);
  });
});
