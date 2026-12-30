import { describe, expect, it } from 'vitest';
import { decide, needed } from './changed.mjs';

describe('needed', () => {
  const prose = ['docs/PLAN.md', 'README.md', 'src/data/README.md', 'LICENSE', 'docs/x.json'];
  const server = [
    'server/app/main.ts',
    'deploy/compose.yml',
    'tools/nutrition/a.mjs',
    'tools/privacy/rules.mjs',
  ];

  it.each(['e2e', 'db', 'screens'])('skips %s for prose only', (job) => {
    expect(needed(job, prose)).toBe(false);
  });

  it('skips screens, but not e2e or db, for server files', () => {
    expect(needed('screens', [...server, 'docs/a.md'])).toBe(false);
    expect(needed('e2e', server)).toBe(true);
    expect(needed('db', server)).toBe(true);
  });

  it.each([
    [['docs/a.md', 'package-lock.json']],
    [['.github/workflows/ci.yml']],
    [['vite.config.ts']],
    [['src/app/App.tsx', 'docs/a.md']],
    [['LICENSE.ts']],
    [[]],
  ])('runs for %j', (files) => {
    for (const job of ['e2e', 'db', 'screens']) expect(needed(job, files)).toBe(true);
  });

  it('runs a job it does not know', () => {
    expect(needed('other', prose)).toBe(true);
  });
});

describe('decide', () => {
  const pull = { GITHUB_EVENT_NAME: 'pull_request', FULL: '' };
  const docs = () => 'docs/a.md\0';

  it('skips on a pull request with prose only', () => {
    expect(decide('e2e', pull, docs)).toBe(false);
  });

  it('runs on main, for a release, and on an error', () => {
    expect(decide('e2e', { GITHUB_EVENT_NAME: 'push' }, docs)).toBe(true);
    expect(decide('e2e', { ...pull, FULL: 'true' }, docs)).toBe(true);
    expect(
      decide('e2e', pull, () => {
        throw new Error('no parent');
      }),
    ).toBe(true);
    expect(decide('e2e', pull, () => '')).toBe(true);
  });
});
