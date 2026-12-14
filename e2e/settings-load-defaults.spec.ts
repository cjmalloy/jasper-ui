import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Settings Load Defaults', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-root', '#mod-scrape', '#mod-aigeneration', '#mod-summarize');
  });

  test('loads the default scrape config from its function', async ({ page }) => {
    await page.goto('/settings/ref/+plugin/scrape?debug=ADMIN', { waitUntil: 'networkidle' });
    const title = page.locator('.ref-list .ref .link a', { hasText: 'Default Web Scrape Config' });
    page.once('dialog', dialog => dialog.accept());
    const response = page.waitForResponse(res => res.url().includes('/api/v1/fn/scrape/defaults'));
    await page.locator('button.load-defaults').click();
    expect((await response).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(title).toBeVisible();
  });

  test('loads the default system prompts from the prompts template tab', async ({ page }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.tabs a', { hasText: 'prompts' }).click();
    await expect(page).toHaveURL(/\/settings\/ref\/system\/prompt/);
    const title = page.locator('.ref-list .ref .link a', { hasText: 'Summarize Prompt' });
    page.once('dialog', dialog => dialog.accept());
    const response = page.waitForResponse(res => res.url().includes('/api/v1/fn/summary/defaults'));
    await page.locator('button.load-defaults').click();
    expect((await response).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(title).toBeVisible();
  });
});
