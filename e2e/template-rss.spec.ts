import { expect } from '@playwright/test';
import { mod, openSidebar, test } from './setup';

test.describe.serial('RSS Template', () => {

  test('enable rss mod', async ({ page }) => {
    await mod(page, '#mod-rss');
  });

  test('create a public post', async ({ page }) => {
    await page.goto('/submit/text?tag=public&tag=rssfeed&debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('[name=title]').fill('RSS Feed Test');
    await page.locator('.fill-editor .editor .text-wrapper textarea').fill('RSS body.');
    await page.locator('button', { hasText: 'Submit' }).click();
    await page.waitForURL(/\/ref\//);
  });

  test('sidebar links to the RSS feed of the query', async ({ page, origin }) => {
    await page.goto('/tag/rssfeed?debug=ADMIN', { waitUntil: 'networkidle' });
    await openSidebar(page);
    const link = page.locator('.sidebar .rss');
    await expect(link).toHaveText('rss');
    const href = await link.getAttribute('href');
    const url = new URL(href!);
    expect(url.pathname).toBe('/api/v1/fn/rss');
    expect(url.searchParams.get('query')).toBe('rssfeed');
    expect(url.searchParams.get('origin')).toBe(origin);

    const res = await page.request.get(href!);
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/rss+xml');
    expect(await res.text()).toContain('<title>RSS Feed Test</title>');
  });

  test('no RSS link on the ref page', async ({ page }) => {
    await page.goto('/tag/rssfeed?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.ref .link a', { hasText: 'RSS Feed Test' }).click();
    await page.waitForURL(/\/ref\//);
    await openSidebar(page);
    await expect(page.locator('.sidebar .rss')).toHaveCount(0);
  });
});
