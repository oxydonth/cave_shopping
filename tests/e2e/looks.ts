// Opening a page, a picture of it, and what is wrong with it on a small phone.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures.ts';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');

export type Lang = 'en' | 'de';

/** A click by somebody who has read what is new on the page: see src/ui/base/tapGuard.ts. */
export const click = async (target: Locator) => {
  // First there, then calm: a week that took long to build is guarded from when it shows.
  await target.waitFor();
  await target.page().waitForTimeout(550);
  await target.click();
};

export async function open(
  page: Page,
  route: string,
  o: { text?: number; scenario?: string; lang?: Lang } = {},
) {
  if (o.lang) await page.addInitScript((lang) => localStorage.setItem('cave_shopping:lang', lang), o.lang);
  await page.goto(`/?today=2027-01-06&scenario=${o.scenario ?? 'week'}#/${route}`);
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), o.text ?? 100);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The window as it is, and with `-full` the whole page: the shell scrolls inside <main>. */
export async function shot(page: Page, name: string) {
  const folder = process.env['SHOTS'];
  if (!folder) return;
  await page.screenshot({ path: `${folder}/${name}.png` });
  const more = await page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
  if (more <= 0) return;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height + more });
  await page.screenshot({ path: `${folder}/${name}-full.png` });
  await page.setViewportSize(size);
}

/** What is wrong with sizes and with axe, as readable lines. */
export async function faults(page: Page): Promise<string[]> {
  const sizes = await page.evaluate(() => {
    const wrong: string[] = [];
    const main = document.querySelector('main')!;
    if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > innerWidth) {
      wrong.push('sideways scrolling');
    }
    const scope = document.querySelector('dialog[open]') ?? document;
    const targets = scope.querySelectorAll<HTMLElement>(
      'button, a[href], select, input:not([type=radio], [type=checkbox]), label:has(input)',
    );
    const labels = [...document.querySelectorAll('nav.bar a span')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    });
    labels.forEach((box, n) => {
      if (n > 0 && box.left < labels[n - 1]!.right) wrong.push(`tab ${n + 1} over the one before`);
      if (box.right > innerWidth || box.left < 0) wrong.push(`tab ${n + 1} outside`);
    });
    for (const target of targets) {
      const box = target.getBoundingClientRect();
      const name = target.getAttribute('aria-label') ?? target.textContent?.trim().slice(0, 30);
      if (box.width === 0) continue;
      if (box.width < 47.5 || box.height < 47.5) {
        wrong.push(`${name}: ${Math.round(box.width)} × ${Math.round(box.height)}`);
      }
      if (box.right > innerWidth + 0.5 || box.left < -0.5) wrong.push(`${name}: outside`);
    }
    return wrong;
  });
  await page.evaluate(axe);
  const access = await page.evaluate(async () => {
    interface Violation {
      id: string;
      nodes: { target: string[] }[];
    }
    const run = (window as unknown as { axe: { run(): Promise<{ violations: Violation[] }> } }).axe;
    const { violations } = await run.run();
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  return [...sizes, ...access];
}
