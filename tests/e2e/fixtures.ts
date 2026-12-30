// Import `test` from here: every run fails on a violation of the content policy.
import { test as base, expect, type BrowserContext } from '@playwright/test';

/** Collects the violations of every page of the context into the returned list. */
export async function watchPolicy(context: BrowserContext): Promise<string[]> {
  const violations: string[] = [];
  await context.exposeBinding('reportViolation', (_source, violation: string) => {
    violations.push(violation);
  });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { reportViolation(violation: string): void }).reportViolation;
      report(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return violations;
}

export const test = base.extend<{ policy: string[] }>({
  policy: [
    async ({ context }, use) => {
      const violations = await watchPolicy(context);
      await use(violations);
      expect(violations, 'content policy violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
