// The `e2e` build: the shell that later packages put their screens in.
import { expect, test } from './fixtures.ts';

test('opens on the week and moves between the tabs', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html[data-app-ready]')).toBeAttached();
  await expect(page).toHaveURL(/#\/week$/);
  const bar = page.getByRole('navigation', { name: 'Main' });
  for (const [name, route] of [
    ['List', 'list'],
    ['Stock', 'stock'],
    ['Offers', 'offers'],
    ['More', 'more'],
    ['Week', 'week'],
  ] as const) {
    await bar.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`#/${route}$`));
  }
});

test('reaches the settings through "More"', async ({ page }) => {
  await page.goto('/#/more');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
});
