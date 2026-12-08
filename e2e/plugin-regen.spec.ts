import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Regen Plugin', () => {
  const tag = 'regentest' + Date.now();
  const url = `https://www.jasper.example/${tag}`;
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-regen');
  });

  test('creates a ref', async ({ request }) => {
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: {
        url,
        title: 'Regen Test',
        tags: ['public', tag],
        origin: localOrigin(),
      },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test('regen is hidden from users who cannot add the protected tag', async ({ page }) => {
    await page.goto(`/tag/${tag}?debug=USER`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref', { hasText: 'Regen Test' });
    await ref.locator('.actions .show-more').click();
    const menu = page.locator('.advanced-actions');
    await expect(menu).toBeVisible();
    await expect(menu.locator('.fake-link', { hasText: /^regen$/ })).toHaveCount(0);
  });

  test('flags the ref metadata for regen', async ({ page, request }) => {
    await page.goto(`/tag/${tag}?debug=ADMIN`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref', { hasText: 'Regen Test' });
    await ref.locator('.actions .show-more').click();
    const menu = page.locator('.advanced-actions');
    await menu.locator('.fake-link', { hasText: /^regen$/ }).click();
    const tagged = page.waitForResponse(resp => (
      new URL(resp.url()).pathname === '/api/v1/tags' && resp.request().method() === 'POST' && resp.ok()
    ));
    await menu.locator('.fake-link', { hasText: /^yes$/ }).click();
    await tagged;

    // The server removes the tag once the metadata has been flagged
    const h = await headers(request);
    await expect.poll(async () => {
      const res = await request.get(`${api}/ref`, { headers: h, params: { url, origin: localOrigin() } });
      return (await res.json()).tags;
    }, { timeout: 30_000 }).not.toContain('+plugin/delta/regen');
  });
});
