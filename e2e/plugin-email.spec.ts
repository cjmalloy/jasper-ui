import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, mod, test } from './setup';

test.describe.serial('Email Plugin', () => {
  const api = process.env.MAIN_API || 'http://localhost:8081';
  const secret = 'e2e-smtp-secret-' + Date.now().toString(36);
  const subject = 'E2E webhook email ' + Date.now().toString(36);

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/api/v1/template/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  function email(request: APIRequestContext, origin: string, token: string) {
    return request.post(`${api}/pub/api/v1/webhook/smtp`, {
      params: { origin },
      headers: { Authorization: 'Bearer ' + token },
      data: {
        date: '2024-01-02 03:04:05 +0000 UTC',
        subject,
        body: { text: 'Hello from the SMTP webhook' },
      },
    });
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-email');
  });

  test('webhook is denied without a secret', async ({ request, origin }) => {
    const res = await email(request, origin, secret);
    expect(res.status()).toBe(403);
  });

  test('configure smtp webhook secret', async ({ page, request, origin }) => {
    await page.goto('/settings/template?debug=ADMIN&search=webhook', { waitUntil: 'networkidle' });
    const item = page.locator('.template.list-item', { hasText: 'SMTP Webhook' });
    await expect(item).toHaveCount(1);
    await item.locator('.actions .fake-link', { hasText: 'edit' }).click();

    await expect(item.locator('.admin-form select[name=auth]')).toHaveValue(/token/);
    await expect(item.locator('.admin-form input[name=algorithm]')).toHaveCount(0);
    await item.locator('.admin-form input[name=secret]').fill(secret);
    const savePromise = page.waitForResponse(resp => (
      resp.url().includes('/api/v1/template') && resp.request().method() === 'PUT' && resp.ok()
    ));
    await item.locator('button[type=submit]').click();
    await savePromise;

    const res = await request.get(`${api}/api/v1/template`, {
      headers: await headers(request),
      params: { tag: '_webhook/smtp' + origin },
    });
    expect(res.ok()).toBeTruthy();
    expect((await res.json()).config.secret).toBe(secret);
  });

  test('webhook is denied with the wrong token', async ({ request, origin }) => {
    const res = await email(request, origin, 'wrong');
    expect(res.status()).toBe(403);
  });

  test('webhook ingests email', async ({ page, request, origin }) => {
    const res = await email(request, origin, secret);
    expect(res.status()).toBe(204);

    await page.goto('/tag/plugin/email?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.ref .link', { hasText: subject })).toBeVisible();
  });
});
