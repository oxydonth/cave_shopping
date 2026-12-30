import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect } from '../fixtures.ts';

export const dist = fileURLToPath(new URL('../../../dist/', import.meta.url));

const temporary = () => mkdtempSync(path.join(tmpdir(), 'caveshop-e2e-'));

/** A copy of a build that a test may change. */
export function copyOfBuild(source = dist): string {
  const folder = temporary();
  cpSync(source, folder, { recursive: true });
  return folder;
}

/** Another release of the app, see build-variant.mjs. */
export function variant(name: string): string {
  const folder = temporary();
  const script = fileURLToPath(new URL('./build-variant.mjs', import.meta.url));
  execFileSync(process.execPath, [script, folder, name], {
    env: { ...process.env, NODE_ENV: 'production' },
  });
  return folder;
}

/** What the server does when it switches to another release: the old files are gone. */
export function deploy(release: string, served: string): void {
  rmSync(served, { recursive: true, force: true });
  cpSync(release, served, { recursive: true });
}

export const ready = (page: Page) => expect(page.locator('html[data-app-ready]')).toBeAttached();

/** Opens the app and waits until the service worker controls the page. */
export async function installed(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await ready(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

export const running = (page: Page) =>
  page.evaluate(() => (window as unknown as { build?: string }).build ?? 'first');

export const banner = (page: Page) => page.getByText('Update available');

/** What the app does when it returns to the foreground, until the banner is there. */
export async function offered(page: Page): Promise<void> {
  await expect(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(banner(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Asks for an update and says how the new worker ended: `installed` or `redundant`. */
export function attempt(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const registration = (await navigator.serviceWorker.getRegistration())!;
    return new Promise<string>((resolve) => {
      registration.addEventListener(
        'updatefound',
        () => {
          const worker = registration.installing!;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' || worker.state === 'redundant') resolve(worker.state);
          });
        },
        { once: true },
      );
      void registration.update();
    });
  });
}
