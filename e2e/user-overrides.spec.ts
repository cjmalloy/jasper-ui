import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test';
import { adminHeaders, localOrigin, mod, openSidebar, test } from './setup';

test.describe.serial('User overrides', () => {
  const tag = 'useroverrides' + Date.now();
  const user = 'overrides' + Date.now();
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const debug = `debug=ADMIN&tag=${user}`;

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  async function replaceJson(page: Page, field: Locator, json: any) {
    await field.locator('.monaco-editor .view-lines').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(JSON.stringify(json));
  }

  async function openUserExt(page: Page) {
    await page.goto(`/ext/+user/${user}?${debug}`, { waitUntil: 'networkidle' });
    const extend = page.getByRole('button', { name: 'Extend', exact: true });
    const advanced = page.locator('details.advanced:not(.mini) > summary');
    await expect(extend.or(advanced)).toBeVisible();
    if (await extend.isVisible()) await extend.click();
    await advanced.click();
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-root', '#mod-user');
  });

  test('create a ref', async ({ request }) => {
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: { url: `comment:${tag}`, title: 'Override me', tags: ['public', tag], origin: localOrigin() },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test('loads the server defaults into blank overrides', async ({ page }) => {
    await openUserExt(page);

    for (const key of ['filters', 'sorts', 'actions']) {
      const field = page.locator(`.${key}-override`);
      await expect(field.locator('.monaco-editor')).toBeVisible();
      await expect(field.locator('.view-lines')).toHaveText('');
      await expect(field.locator('.json-defaults')).toBeEnabled();
    }

    const sorts = page.locator('.sorts-override');
    await sorts.locator('.json-defaults').click();
    await expect(sorts.locator('.view-lines')).toContainText('"modified"');
    await expect(sorts.locator('.json-defaults')).toBeDisabled();
    const actions = page.locator('.actions-override');
    await actions.locator('.json-defaults').click();
    await expect(actions.locator('.view-lines')).toContainText('"copy"');
  });

  test('saves and uses the overrides', async ({ page }) => {
    await openUserExt(page);
    await replaceJson(page, page.locator('.filters-override'), [{ query: tag, label: 'only overrides' }]);
    await replaceJson(page, page.locator('.sorts-override'), [{ sort: 'title', label: 'only title' }]);
    await replaceJson(page, page.locator('.actions-override'), { '': [{ event: 'custom', label: 'custom', global: true }] });

    const save = page.waitForResponse(response => (
      response.url().includes('/api/v1/ext') &&
      ['POST', 'PUT'].includes(response.request().method()) &&
      response.ok()
    ));
    await page.locator('button', { hasText: 'Save' }).click();
    const config = (await save).request().postDataJSON().config;
    expect(config.filters).toEqual([{ query: tag, label: 'only overrides' }]);
    expect(config.sorts).toEqual([{ sort: 'title', label: 'only title' }]);
    expect(config.actions).toEqual({ '': [{ event: 'custom', label: 'custom', global: true }] });

    await page.goto(`/tag/${tag}?${debug}`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref');
    await expect(ref.locator('.link a')).toHaveText('Override me');
    await expect(ref.locator('.actions .fake-link', { hasText: 'custom' })).toBeVisible();
    await expect(ref.locator('.actions .fake-link', { hasText: 'delete' })).toHaveCount(0);
    await openSidebar(page);
    await expect(page.locator('.sort select.big')).toContainText('only title');
    await expect(page.locator('.sort select.big')).not.toContainText('modified');
    await expect(page.locator('.filter select.big')).toContainText('only overrides');
    await expect(page.locator('.filter select.big')).not.toContainText('https:');
  });

  test('clearing an override restores the server defaults', async ({ page }) => {
    await openUserExt(page);
    const sorts = page.locator('.sorts-override');
    await expect(sorts.locator('.view-lines')).toContainText('only title');
    await sorts.locator('.monaco-editor .view-lines').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await expect(sorts.locator('.json-defaults')).toBeEnabled();

    const save = page.waitForResponse(response => (
      response.url().includes('/api/v1/ext') &&
      ['POST', 'PUT'].includes(response.request().method()) &&
      response.ok()
    ));
    await page.locator('button', { hasText: 'Save' }).click();
    expect((await save).request().postDataJSON().config.sorts).toBeUndefined();

    await page.goto(`/tag/${tag}?${debug}`, { waitUntil: 'networkidle' });
    await openSidebar(page);
    await expect(page.locator('.sort select.big')).toContainText('modified');
  });
});
