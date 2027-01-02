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
  strategy?: { matrix: Record<string, unknown[]> };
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

const files = ['ci.yml', 'privacy.yml', 'release.yml'];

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

describe('ci.yml jobs', () => {
  const ci = load('ci.yml');
  const limits = Object.fromEntries(
    Object.entries(ci.jobs).map(([name, job]) => [name, job['timeout-minutes']]),
  );

  it('has the jobs and limits of the plan', () => {
    expect(limits).toEqual({
      quick: 5,
      unit: "${{ github.event_name == 'pull_request' && 5 || 15 }}",
      build: 5,
      e2e: 8,
      'e2e-webkit': 12,
      screens: 8,
      db: "${{ github.event_name == 'pull_request' && 12 || 15 }}",
    });
    expect(ci.jobs['e2e-webkit']!.if).toBe("github.event_name != 'pull_request'");
  });

  it.each([
    ['unit', 'npm test'],
    ['e2e', 'test:e2e'],
    ['e2e-webkit', 'test:e2e'],
  ])('runs every part of %s, each once', (name, command) => {
    const { strategy, steps } = ci.jobs[name]!;
    const parts = strategy!.matrix['shard'] as number[];
    expect(parts).toEqual(parts.map((_, n) => n + 1));
    const tests = steps!.filter((step) => step.run?.includes(command));
    expect(tests).toHaveLength(1);
    expect(tests[0]!.run).toMatch(new RegExp(` --shard=\\$\\{\\{ matrix\\.shard \\}\\}/${parts.length}$`));
  });

  it.each(['e2e', 'screens', 'db'])('always starts %s and guards its later steps', (name) => {
    const job = ci.jobs[name]!;
    expect(job.if).toBeUndefined();
    const steps = job.steps!;
    expect(steps.find((step) => step.uses?.startsWith('actions/checkout'))!.with!['fetch-depth']).toBe(2);
    const at = steps.findIndex((step) => step.run === `node tools/build/changed.mjs ${name}`);
    expect(at).toBeGreaterThan(0);
    // The last step only notes the duration.
    for (const step of steps.slice(at + 1, -1)) {
      expect(step.if).toContain("steps.changed.outputs.run == 'true'");
    }
  });
});

describe('release.yml', () => {
  const release = load('release.yml');
  const { privacy, check, publish } = release.jobs;

  it('starts by hand and reads only', () => {
    expect(read('release.yml')).toMatch(/\non:\n {2}workflow_dispatch:\n\n/);
    expect(release.permissions).toEqual({ contents: 'read' });
  });

  it('checks everything before it packages', () => {
    expect(privacy!.uses).toBe('./.github/workflows/privacy.yml');
    expect(check!.uses).toBe('./.github/workflows/ci.yml');
    expect(release.jobs.package!.needs).toEqual(['privacy', 'check']);
    expect(publish!.needs).toBe('package');
  });

  it('runs no repository or dependency code where it may write', () => {
    for (const step of publish!.steps!) {
      expect(step.uses ?? '').not.toContain('checkout');
      // No command is a runtime or a script of the repository; file names may hold "tar".
      expect(step.run ?? '').not.toMatch(/(^|[;&|(]\s*)(npm|npx|node|sh|bash|source|\.)\s|(^|\s)\.\//m);
    }
  });
});
