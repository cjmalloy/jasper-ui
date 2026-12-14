import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Settings Load Defaults', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-root', '#mod-scrape', '#mod-summarize');
  });

  test('loads the default scrape config', async ({ page }) => {
    await page.goto('/settings/ref/+plugin/scrape?debug=ADMIN', { waitUntil: 'networkidle' });
    const title = page.locator('.ref-list .ref .link a', { hasText: 'Default Web Scrape Config' });
    await expect(title).toHaveCount(0);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('button.load-defaults').click();
    await expect(title).toBeVisible();
  });

  test('loads the default system prompts', async ({ page }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.tabs a', { hasText: 'prompts' }).click();
    await expect(page).toHaveURL(/\/settings\/prompt/);
    const title = page.locator('.ref-list .ref .link a', { hasText: 'Summarize Prompt' });
    await expect(title).toHaveCount(0);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('button.load-defaults').click();
    await expect(title).toBeVisible();
  });
});
