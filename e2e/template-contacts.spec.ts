import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Contacts Template', () => {
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  let page: Page;

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page.close();
  });

  test('turn on contacts', async () => {
    await mod(page, '#mod-experiments', '#mod-mailbox', '#mod-contacts');
  });

  test('alice has a name in her Ext', async ({ request }) => {
    const res = await request.post(`${api}/ext`, {
      headers: await headers(request),
      data: { tag: '+user/alice', name: 'Alice Smith', origin: localOrigin() },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test('adds a contact named from their Ext', async () => {
    await page.goto('/tag/contacts?debug=USER', { waitUntil: 'networkidle' });
    await page.locator('.contacts-lens .contact-user').fill('Alice');
    const create = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
    await page.locator('.contacts-lens .contact-add button').click();
    expect((await create).ok()).toBe(true);
    const contact = page.locator('.contacts-lens .contact-list .ref', { hasText: 'Alice Smith' });
    await expect(contact.locator('.link a').first()).toHaveAttribute('href', '/ref/tag:/user/debug?url=tag:/user/alice');
    await expect(contact.locator('.link .host')).toHaveText('(+user/alice)');
    await expect(page.locator('.contacts-lens .contact-user')).toHaveValue('');
  });

  test('adds a contact without an Ext', async () => {
    await page.locator('.contacts-lens .contact-user').fill('+user/carol');
    await page.locator('.contacts-lens .contact-add button').click();
    await expect(page.locator('.contacts-lens .contact-list .ref .link a', { hasText: /^carol$/ })).toBeVisible();
  });

  test('rejects duplicate and invalid contacts', async () => {
    await page.locator('.contacts-lens .contact-user').fill('+user/alice');
    await page.locator('.contacts-lens .contact-add button').click();
    await expect(page.locator('.contacts-lens .contact-error')).toHaveText('Already a contact');
    await page.locator('.contacts-lens .contact-user').fill('not a user!');
    await page.locator('.contacts-lens .contact-add button').click();
    await expect(page.locator('.contacts-lens .contact-error')).toHaveText('Enter a user tag, such as +user/alice');
  });

  test('lists contacts', async () => {
    await page.goto('/tag/contacts?debug=USER', { waitUntil: 'networkidle' });
    const links = page.locator('.contacts-lens .contact-list .ref .link a');
    await expect(links).toHaveText(['Alice Smith', 'carol']);
  });

  test('messages a contact', async () => {
    await page.locator('.contacts-lens .contact-list .ref', { hasText: 'Alice Smith' }).locator('.actions a.message').click();
    await expect(page).toHaveURL(/\/submit\/dm\?to=%2Buser\/alice$/);
    await expect(page.locator('#to')).toHaveValue('+user/alice');
  });
});
