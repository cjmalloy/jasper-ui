import { expect, type Page } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Contacts Template', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page.close();
  });

  test('turn on contacts', async () => {
    await mod(page, '#mod-experiments', '#mod-mailbox', '#mod-contacts');
  });

  test('adds a contact', async () => {
    await page.goto('/tag/contacts?debug=USER', { waitUntil: 'networkidle' });
    await page.locator('.contacts-lens .contact-user').fill('Alice');
    await page.locator('.contacts-lens .contact-title').fill('Alice Smith');
    const create = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
    await page.locator('.contacts-lens .contact-add button').click();
    expect((await create).ok()).toBe(true);
    const contact = page.locator('.contacts-lens .contact-list .ref', { hasText: 'Alice Smith' });
    await expect(contact.locator('.link a').first()).toHaveAttribute('href', '/ref/tag:/user/debug?url=tag:/user/alice');
    await expect(page.locator('.contacts-lens .contact-user')).toHaveValue('');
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
    await expect(page.locator('.contacts-lens .contact-list .ref .link a', { hasText: 'Alice Smith' })).toBeVisible();
  });

  test('shows contact details', async () => {
    await page.locator('.contacts-lens .contact-list .ref .link a', { hasText: 'Alice Smith' }).click();
    await expect(page.locator('.full-page.ref .link a').first()).toHaveText('Alice Smith');
    await expect(page.locator('.contact-card .contact-person')).toContainText('+user/alice');
  });

  test('messages a contact', async () => {
    await page.locator('.full-page.ref .actions a.message').click();
    await expect(page).toHaveURL(/\/submit\/dm\?to=%2Buser\/alice$/);
    await expect(page.locator('#to')).toHaveValue('+user/alice');
  });
});
