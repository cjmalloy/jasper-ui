import { type APIRequestContext, expect } from '@playwright/test';
import { debugJwt, test } from './setup';

test.describe.serial('Ref seals', () => {
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const url = `comment:ref-seal-${Date.now().toString(36)}`;
  const refPage = `/ref/e/${encodeURIComponent(url)}`;

  async function headers(request: APIRequestContext, jwt: string) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test('admin seals a ref', async ({ request, origin }) => {
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request, debugJwt()),
      data: { url, origin, title: 'Seal Test', tags: ['public', '+seal', '+user/alice', 'science'] },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test('shows the seal and editor instead of raw tags', async ({ page }) => {
    await page.goto(`${refPage}?debug=ADMIN`, { waitUntil: 'networkidle' });
    const info = page.locator('.full-page.ref .info').first();
    await expect(info.locator('.icon.sealed')).toBeVisible();
    await expect(info.locator('.seal-editors')).toContainText('edited by debug');
    await expect(info).toContainText('science');
    await expect(info).not.toContainText('seal');
  });

  test('user edit breaks the seal', async ({ request, origin }) => {
    const res = await request.patch(`${api}/tags`, {
      headers: await headers(request, debugJwt('alice', 'ROLE_USER')),
      params: { url, origin, tags: ['funny'] },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test('shows the user editor', async ({ page }) => {
    await page.goto(`${refPage}?debug=ADMIN`, { waitUntil: 'networkidle' });
    const info = page.locator('.full-page.ref .info').first();
    await expect(info.locator('.seal-editors')).toContainText('edited by alice');
    await expect(info.locator('.seal-editors')).not.toContainText('debug');
    await expect(info.locator('.icon.sealed')).toHaveCount(0);
  });
});
