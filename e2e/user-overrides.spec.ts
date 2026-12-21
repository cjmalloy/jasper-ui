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

  function values(inputs: Locator) {
    return inputs.evaluateAll(els => els.map(el => (el as HTMLInputElement).value));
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

  test('adds all the missing server items', async ({ page }) => {
    await openUserExt(page);

    for (const key of ['filters', 'sorts', 'actions']) {
      const field = page.locator(`.${key}-override`);
      await expect(field.locator('.configs-empty')).toBeVisible();
      await expect(field.locator('.configs-add-all')).toBeEnabled();
    }

    const sorts = page.locator('.sorts-override');
    await sorts.locator('.configs-add-all').click();
    await expect.poll(() => values(sorts.locator('.configs-sort'))).toContain('modified');
    await expect(sorts.locator('.configs-add-all')).toBeDisabled();
    await sorts.locator('.configs-row').first().locator('.configs-remove').click();
    await expect(sorts.locator('.configs-add-all')).toBeEnabled();
    await sorts.locator('.configs-add-all').click();
    await expect(sorts.locator('.configs-add-all')).toBeDisabled();

    // Only the drag handle follows the pointer, like the tag lists
    const handle = sorts.locator('.configs-row').first().locator('.drag-handle');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 10, { steps: 5 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 40, { steps: 5 });
    const preview = page.locator('.configs-row.cdk-drag-preview');
    await expect(preview.locator('.drag-handle')).toBeVisible();
    await expect(preview.locator('.configs-sort')).toBeHidden();
    await expect(preview.locator('.configs-remove')).toBeHidden();
    await page.mouse.up();
    await expect(preview).toHaveCount(0);

    const actions = page.locator('.actions-override');
    await actions.locator('.configs-add-all').click();
    await expect.poll(() => values(actions.locator('.configs-value'))).toContain('copy');
    // Built-in links and advanced actions can be overridden too
    await expect.poll(() => values(actions.locator('.configs-value'))).toContain('permalink');
    await expect(actions.locator('.configs-advanced input:checked').first()).toBeAttached();

    await page.locator('.filters-override .configs-add-all').click();
    const filterKinds = page.locator('.filters-override .configs-kind');
    await expect.poll(() => values(filterKinds)).toEqual(expect.arrayContaining(['date', 'obsolete', 'origins']));
    await expect(page.locator('.filters-override .configs-add-all')).toBeDisabled();
    // The advanced section clips at its max height
    const advanced = page.locator('details.advanced:not(.mini)').first();
    await expect.poll(() => advanced.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  });

  test('saves and uses the overrides', async ({ page }) => {
    await openUserExt(page);
    const filters = page.locator('.filters-override');
    await filters.locator('.configs-add').click();
    await filters.locator('.configs-value').fill(tag);
    await filters.locator('.configs-label').fill('only overrides');
    const sorts = page.locator('.sorts-override');
    await sorts.locator('.configs-add').click();
    await sorts.locator('.configs-sort').fill('title');
    await sorts.locator('.configs-label').fill('only title');
    const actions = page.locator('.actions-override');
    await actions.locator('.configs-add').click();
    await actions.locator('.configs-value').fill('custom');
    await actions.locator('.configs-label').fill('custom');
    await actions.locator('.configs-global input').check();
    await actions.locator('.configs-add').click();
    await actions.locator('.configs-kind').nth(1).selectOption('builtin');
    await actions.locator('select.configs-value').selectOption('permalink');

    const save = page.waitForResponse(response => (
      response.url().includes('/api/v1/ext') &&
      ['POST', 'PUT'].includes(response.request().method()) &&
      response.ok()
    ));
    await page.locator('button', { hasText: 'Save' }).click();
    const config = (await save).request().postDataJSON().config;
    expect(config.filters).toEqual([{ query: tag, label: 'only overrides' }]);
    expect(config.sorts).toEqual([{ sort: 'title', label: 'only title' }]);
    expect(config.actions).toEqual({ '': [{ event: 'custom', label: 'custom', global: true }, { builtin: 'permalink' }] });

    await page.goto(`/tag/${tag}?${debug}`, { waitUntil: 'networkidle' });
    const ref = page.locator('.ref-list-item.ref');
    await expect(ref.locator('.link a')).toHaveText('Override me');
    await expect(ref.locator('.actions .fake-link', { hasText: 'custom' })).toBeVisible();
    await expect(ref.locator('.actions .fake-link', { hasText: 'delete' })).toHaveCount(0);
    await expect(ref.locator('.actions a', { hasText: 'permalink' })).toBeVisible();
    for (const builtin of ['reply', 'edit', 'source']) {
      await expect(ref.locator('.actions a', { hasText: new RegExp(`^${builtin}$`) })).toHaveCount(0);
    }
    await expect(ref.locator('.actions app-inline-tag')).toHaveCount(0);
    await expect(ref.locator('.actions .show-more')).toHaveCount(0);
    await openSidebar(page);
    await expect(page.locator('.sort select.big')).toContainText('only title');
    await expect(page.locator('.sort select.big')).not.toContainText('modified');
    await expect(page.locator('.filter select.big')).toContainText('only overrides');
    await expect(page.locator('.filter select.big')).not.toContainText('https:');
    await expect(page.locator('.filter select.big')).not.toContainText('modified before');
    await expect(page.locator('.filter select.big')).not.toContainText('obsolete');
    await expect(page.locator('.filter select.big')).not.toContainText('local');
  });

  test('emptying an override restores the server defaults', async ({ page }) => {
    await openUserExt(page);
    const sorts = page.locator('.sorts-override');
    await expect(sorts.locator('.configs-label')).toHaveValue('only title');
    await sorts.locator('.configs-remove').click();
    await expect(sorts.locator('.configs-empty')).toBeVisible();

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
