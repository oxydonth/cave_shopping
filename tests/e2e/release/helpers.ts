import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect } from '../fixtures.ts';

export const dist = fileURLToPath(new URL('../../../dist/', import.meta.url));

/** A copy of the release build that a test may change. */
export function copyOfBuild(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'caveshop-e2e-'));
  cpSync(dist, folder, { recursive: true });
  return folder;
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
