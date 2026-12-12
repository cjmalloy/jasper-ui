import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, debugJwt, mod, test } from './setup';

test.describe.serial('Email Plugin', () => {
  const api = process.env.MAIN_API || 'http://localhost:8081';
  const subject = 'E2E webhook email ' + Date.now().toString(36);

  function email(request: APIRequestContext, origin: string, jwt: string) {
    return request.post(`${api}/pub/api/v1/webhook/smtp`, {
      params: { origin },
      headers: { Authorization: 'Bearer ' + jwt },
      data: {
        date: '2024-01-02 03:04:05 +0000 UTC',
        subject,
        body: { text: 'Hello from the SMTP webhook' },
      },
    });
  }

  test('webhook is not found without the template', async ({ request, origin }) => {
    const res = await email(request, origin, adminHeaders.jwt);
    expect(res.status()).toBe(404);
  });

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-email');
  });

  test('webhook is denied without admin', async ({ request, origin }) => {
    const res = await email(request, origin, debugJwt('debug', 'ROLE_USER'));
    expect(res.status()).toBe(403);
  });

  test('webhook ingests email', async ({ page, request, origin }) => {
    const res = await email(request, origin, adminHeaders.jwt);
    expect(res.status()).toBe(204);

    await page.goto('/tag/plugin/email?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.ref .link', { hasText: subject })).toBeVisible();
  });
});
