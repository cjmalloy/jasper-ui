import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Ref Regen', () => {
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
    await mod(page, '#mod-root');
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

  test('regen is hidden from users', async ({ page }) => {
    await page.goto(`/tag/${tag}?debug=USER`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref', { hasText: 'Regen Test' });
    await expect(ref.locator('.link a', { hasText: 'Regen Test' })).toBeVisible();
    const more = ref.locator('.actions .show-more');
    if (await more.count()) {
      await more.click();
      await expect(page.locator('.advanced-actions .fake-link', { hasText: /^regen$/ })).toHaveCount(0);
    }
  });

  test('regen marks the ref', async ({ page }) => {
    await page.goto(`/tag/${tag}?debug=MOD`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref', { hasText: 'Regen Test' });
    await ref.locator('.actions .show-more').click();
    const regen = page.locator('.advanced-actions .hotkey-action');
    await expect(regen).toBeVisible();
    const mark = page.waitForResponse(resp => (
      resp.url().includes('/api/v1/backup/mark') && resp.request().method() === 'POST'
    ));
    await regen.locator('.fake-link', { hasText: /^regen$/ }).click();
    const res = await mark;
    expect(res.status()).toBe(204);
    expect(new URL(res.url()).searchParams.get('url')).toBe(url);
  });

  test('holding the hotkey regens the ref now', async ({ page }) => {
    await page.goto(`/tag/${tag}?debug=MOD`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref', { hasText: 'Regen Test' });
    await ref.locator('.actions .show-more').click();
    const link = page.locator('.advanced-actions .hotkey-action .fake-link', { hasText: /^regen$/ });
    await link.hover();
    const color = await link.evaluate(el => getComputedStyle(el).color);
    await page.keyboard.down('Control');
    await expect(page.locator('body')).toHaveClass(/\bhotkey\b/);
    await expect(link).not.toHaveCSS('color', color);
    const regen = page.waitForResponse(resp => (
      resp.url().includes('/api/v1/backup/regen') && resp.request().method() === 'POST'
    ));
    await link.click();
    const res = await regen;
    await page.keyboard.up('Control');
    expect(res.status()).toBe(204);
    expect(new URL(res.url()).searchParams.get('url')).toBe(url);
  });
});
