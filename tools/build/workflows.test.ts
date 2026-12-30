import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
}
interface Job {
  steps?: Step[];
  uses?: string;
  needs?: string | string[];
  if?: string;
  'timeout-minutes'?: number | string;
}
interface Workflow {
  jobs: Record<string, Job>;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
  env?: Record<string, string>;
  permissions?: Record<string, string>;
}

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../.github/workflows/${name}`, import.meta.url)), 'utf8');
const load = (name: string) => parse(read(name)) as Workflow;

const files = ['ci.yml', 'privacy.yml'];

describe('every workflow', () => {
  it.each(files)('%s: time limits, pinned actions, no way to pass a failure', (file) => {
    for (const job of Object.values(load(file).jobs)) {
      if (job.uses) continue; // a called workflow sets its own limits
      expect(job['timeout-minutes']).toBeDefined();
      expect(job.if ?? '').not.toContain('always()');
      for (const step of job.steps ?? []) {
        if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
      }
    }
    expect(read(file)).not.toContain('continue-on-error');
  });

  it('privacy.yml is never skipped or cancelled', () => {
    expect(read('privacy.yml')).not.toMatch(/paths(-ignore)?:|cancel-in-progress|concurrency:/);
  });
});

describe('ci.yml', () => {
  const ci = load('ci.yml');

  it('cancels per pull request only', () => {
    expect(ci.concurrency).toEqual({
      group: "ci-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
      'cancel-in-progress': true,
    });
  });

  it('runs the small long tests on pull requests only', () => {
    expect(ci.env?.SIM_SIZE).toBe("${{ github.event_name == 'pull_request' && 'small' || 'full' }}");
  });
});
