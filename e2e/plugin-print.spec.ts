import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Print Plugin', () => {
  const runId = Date.now().toString(36);
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const url = `comment:print-${runId}`;

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '[id="mod-plugin/print"]');
  });

  test('create ref', async ({ request }) => {
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: { url, title: `Print Me ${runId}`, tags: ['public'], comment: 'Printable viewer text', origin: localOrigin() },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test('prints only the viewer with the ref title', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).printed = [];
      window.print = () => (window as any).printed.push(document.title);
    });
    await page.goto(`/ref/e/${encodeURIComponent(url)}?debug=USER`, { waitUntil: 'networkidle' });
    const ref = page.locator('.full-page.ref');
    const viewer = ref.locator('.md', { hasText: 'Printable viewer text' }).first();
    // The summary page expands the viewer on load
    await expect(viewer).toBeVisible();
    await ref.locator('.toggle').first().click();
    await expect(viewer).toHaveCount(0);
    const title = await page.title();

    await ref.locator('.actions .show-more').click();
    await page.locator('.advanced-actions .fake-link', { hasText: 'print' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).printed)).toEqual([`Print Me ${runId}`]);
    await expect(page.locator('.advanced-actions')).toHaveCount(0);

    await page.emulateMedia({ media: 'print' });
    await expect(viewer).toBeVisible();
    await expect(page.locator('.print-target')).toHaveCount(1);
    await expect(page.locator('.tabs').first()).toBeHidden();
    await expect(ref.locator('.link').first()).toBeHidden();

    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({ media: 'screen' });
    await expect(page.locator('.print-target, .print-ancestor')).toHaveCount(0);
    await expect(viewer).toHaveCount(0);
    expect(await page.title()).toBe(title);
  });
});
