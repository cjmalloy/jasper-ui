import { expect } from '@playwright/test';
import { dragSecondSortFirst, mod, test } from './setup';

test.describe.serial('Ext defaults', () => {
  test('enable Ext default mods', async ({ page }) => {
    await mod(page, '#mod-root', '#mod-config\\/home', '[id="mod-plugin/duration"]');
    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    const deleteButton = page.getByRole('button', { name: 'Delete', exact: true });
    if (await deleteButton.isVisible()) {
      page.once('dialog', dialog => dialog.accept());
      await deleteButton.click();
    }
  });

  test('renders the resizable sidebar editor through Formly', async ({ page }) => {
    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    const extend = page.getByRole('button', { name: 'Extend', exact: true });
    const sidebar = page.locator('.sidebar-editor .editor-field');
    await expect(extend.or(sidebar)).toBeVisible();
    if (await extend.isVisible()) await extend.click();

    await expect(sidebar).toBeVisible();
    const editor = sidebar.locator('textarea');
    await expect(editor).toBeVisible();
    await expect.poll(async () => {
      const { editorWidth, containerWidth } = await editor.evaluate(element => ({
        editorWidth: element.getBoundingClientRect().width,
        containerWidth: element.closest('.fill-editor')!.getBoundingClientRect().width,
      }));
      return Math.abs(editorWidth - containerWidth);
    }).toBeLessThan(40);
  });

  test('configures and loads multiple default sorts and date filters', async ({ page }) => {
    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    const extend = page.getByRole('button', { name: 'Extend', exact: true });
    const sortCreate = page.locator('.default-sort-create');
    await expect(extend.or(sortCreate)).toBeVisible();
    if (await extend.isVisible()) await extend.click();
    await expect(sortCreate).toBeVisible();

    await expect(page.locator('.default-sort-row')).toHaveCount(1);
    await expect(page.locator('.default-sort-row select')).toHaveValue('published');
    await sortCreate.selectOption('modified');
    await expect(page.locator('.default-sort-row')).toHaveCount(2);
    const defaultSort = page.locator('.default-sort');
    await defaultSort.locator('.default-sort-row').first().getByTitle('Descending').click();
    await dragSecondSortFirst(defaultSort);
    await expect(defaultSort.locator('.default-sort-row select').first()).toHaveValue('modified');
    await expect(defaultSort.locator('.default-sort-row').nth(1).getByTitle('Ascending')).toBeVisible();

    const filterCreate = page.locator('.default-filter-create');
    await filterCreate.selectOption({ label: '📅️ published before' });
    await filterCreate.selectOption({ label: '✨️ created after' });
    await filterCreate.selectOption('query/public');
    await expect(page.locator('.default-filter-row')).toHaveCount(3);
    const dateFilter = page.locator('.default-filter-row').first();
    const date = dateFilter.locator('input[type="datetime-local"]');
    await date.fill('2026-07-09T12:30');
    await date.blur();
    await page.keyboard.down('Control');
    const range = dateFilter.locator('input[type="range"]');
    await expect(range).toBeVisible();
    await range.fill('2');
    await page.keyboard.up('Control');
    await expect(range).toBeVisible();
    await expect(dateFilter.locator('.default-filter-date-range output')).toHaveText('15 minutes ago');
    await expect(page.locator('.default-filter-row').nth(1).locator('input[type="datetime-local"]')).toBeVisible();
    const queryFilter = page.locator('.default-filter-row').last();
    const queryFilterOption = queryFilter.locator('option:checked');
    const queryFilterLabel = await queryFilterOption.textContent();
    const negate = queryFilter.locator('.default-filter-negate');
    const negateSymbol = await negate.textContent();
    await negate.click();
    await expect(queryFilter.locator('select')).toHaveValue('query/!(public)');
    await expect(queryFilterOption).toHaveText(negateSymbol! + queryFilterLabel!);
    await queryFilter.locator('select').selectOption('query/public');
    await expect(queryFilter.locator('select')).toHaveValue('query/public');
    await negate.click();
    await expect(queryFilter.locator('select')).toHaveValue('query/!(public)');

    const save = page.waitForResponse(response => (
      response.url().includes('/api/v1/ext') &&
      ['POST', 'PUT'].includes(response.request().method()) &&
      response.ok()
    ));
    await page.locator('button', { hasText: 'Save' }).click();
    const saveResponse = await save;
    expect(saveResponse.request().postDataJSON().config.defaultSort).toEqual(['modified,DESC', 'published,ASC']);
    expect(saveResponse.request().postDataJSON().config.defaultFilter).toContain('query/!(public)');

    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.default-sort-row select').first()).toHaveValue('modified');
    await expect(page.locator('.default-sort-row select').nth(1)).toHaveValue('published');
    await expect(page.locator('.default-filter-row select').first()).toHaveValue(/^published\/before\//);
    await expect(page.locator('.default-filter-row select').nth(1)).toHaveValue(/^created\/after\//);
    await expect(page.locator('.default-filter-row select').nth(2)).toHaveValue('query/!(public)');

    await page.goto('/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.sort .controls')).toHaveCount(2);
    await expect(page.locator('.filter .controls')).toHaveCount(3);
  });

  test('changes page sort priority without changing the saved defaults', async ({ page }) => {
    await page.goto('/home?debug=ADMIN&pageNumber=1', { waitUntil: 'networkidle' });
    const sort = page.locator('.sort');
    const columns = sort.locator('.sort-row select');
    await expect(columns.first()).toHaveValue('modified');
    await dragSecondSortFirst(sort);
    await expect.poll(() => new URL(page.url()).searchParams.getAll('sort')).toEqual(['published,ASC', 'modified,DESC']);
    expect(new URL(page.url()).searchParams.has('pageNumber')).toBe(false);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(columns.first()).toHaveValue('published');
    await expect(columns.nth(1)).toHaveValue('modified');
    await page.goto('/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(columns.first()).toHaveValue('modified');
  });

  test('configures and loads a default value filter', async ({ page }) => {
    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.default-filter-create').selectOption({ label: '⏱️ shorter than' });
    const row = page.locator('.default-filter-row').last();
    await expect(row.locator('.filter-range-label')).toHaveText('5 min');
    await row.locator('.filter-range').press('ArrowRight');
    await expect(row.locator('.filter-range-label')).not.toHaveText('5 min');
    const label = await row.locator('.filter-range-label').textContent();
    await row.locator('select').selectOption({ label: '⏱️ longer than' });
    await expect(row.locator('select')).toHaveValue(/^tags->plugin\/duration:dur\/after\//);
    await expect(row.locator('.filter-range-label')).toHaveText(label!);

    const save = page.waitForResponse(response => (
      response.url().includes('/api/v1/ext') &&
      ['POST', 'PUT'].includes(response.request().method()) &&
      response.ok()
    ));
    await page.locator('button', { hasText: 'Save' }).click();
    const saveResponse = await save;
    const saved: string[] = saveResponse.request().postDataJSON().config.defaultFilter;
    const value = saved.find(f => f.startsWith('tags->plugin/duration:dur/after/'))!.replace('tags->plugin/duration:dur/after/', '');
    expect(value).toMatch(/^pt/);
    expect(value).not.toBe('pt5m');

    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.default-filter-row select').last()).toHaveValue(/^tags->plugin\/duration:dur\/after\//);
    await expect(page.locator('.default-filter-row .filter-range-label').last()).toHaveText(label!);

    const request = page.waitForRequest(req => req.url().includes('/api/v1/ref/page') && req.url().includes('filter='));
    await page.goto('/home?debug=ADMIN');
    expect(new URL((await request).url()).searchParams.getAll('filter')).toEqual([
      expect.stringMatching(/^published\/before\//),
      expect.stringMatching(/^created\/after\//),
      'tags->plugin/duration:dur/after/' + value,
    ]);
  });

  test('configures and renders a Markdown header', async ({ page }) => {
    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '+ Add header' }).click();
    await page.locator('.header-editor textarea').fill('# Home header');

    const save = page.waitForResponse(response => (
      response.url().includes('/api/v1/ext') &&
      ['POST', 'PUT'].includes(response.request().method()) &&
      response.ok()
    ));
    await page.getByRole('button', { name: 'Save' }).click();
    await save;

    await page.goto('/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.lens-header h1')).toHaveText('Home header');
  });

  test('asks to discard the draft after editing a default date filter', async ({ page }) => {
    await page.goto('/ext/config/home?debug=ADMIN', { waitUntil: 'networkidle' });
    const range = page.locator('.default-filter-row .relative-date-range').first();
    await expect(range).toBeVisible();
    await range.press('End');
    await expect(page.locator('.default-filter-date-range output').first()).toHaveText('100 years ago');

    const dialogs: string[] = [];
    page.once('dialog', dialog => {
      dialogs.push(dialog.message());
      return dialog.dismiss();
    });
    await page.locator('a.logo').click();
    await expect.poll(() => dialogs).toEqual(['Discard draft?']);
    await expect(page).toHaveURL(/\/ext\/config\/home/);
  });

  test('shows the tag page fields in the setup config', async ({ page }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.mod-row').filter({ has: page.locator('#mod-root') }).locator('.mod-config-link').click();
    const panel = page.locator('.mod-config-panel');
    await expect(panel.locator('.default-sort-create')).toBeVisible();
    await expect(panel.locator('.default-filter-create')).toBeVisible();
    await expect(panel.locator('.theme-field select')).toBeVisible();
    await expect(panel.locator('.themes-field details')).toBeVisible();
  });

  test('saves reordered sorts and cleared filters from home without changing other settings', async ({ page }) => {
    await page.goto('/home?debug=ADMIN', { waitUntil: 'networkidle' });
    const save = page.getByRole('button', { name: 'Save as defaults' });
    await expect(save).toBeHidden();

    await dragSecondSortFirst(page.locator('.sort'));
    await expect(save).toBeVisible();
    const filters = page.locator('.filter .controls');
    for (let count = await filters.count(); count > 0; count--) {
      await filters.first().getByRole('button', { name: '–' }).click();
      await expect(filters).toHaveCount(count - 1);
    }

    const saved = page.waitForResponse(res => res.request().method() === 'PATCH' && res.url().includes('/api/v1/ext'));
    await save.click();
    const response = await saved;
    expect(response.ok(), await response.text()).toBeTruthy();
    expect(response.request().postDataJSON()).toEqual({ config: { defaultSort: ['published,ASC', 'modified,DESC'], defaultFilter: [] } });
    await expect(save).toBeHidden();
    await page.goto('/home?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.sort-row select').first()).toHaveValue('published');
    await expect(filters).toHaveCount(0);
    await expect(page.locator('.lens-header h1')).toHaveText('Home header');
  });

  test('saves tag page defaults only when the current user can edit the Ext', async ({ page }) => {
    await page.goto('/ext/sortdefaults?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Extend', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();

    await page.goto('/tag/sortdefaults?debug=VIEWER&sort=title&filter=obsolete', { waitUntil: 'networkidle' });
    const save = page.getByRole('button', { name: 'Save as defaults' });
    await expect(page.locator('.sort-row select')).toHaveValue('title');
    await expect(save).toHaveCount(0);

    await page.goto('/tag/sortdefaults?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(save).toBeHidden();
    await page.locator('.filter select.big').selectOption('obsolete');
    await expect(save).toBeVisible();
    const saved = page.waitForResponse(res => res.request().method() === 'PATCH' && res.url().includes('/api/v1/ext'));
    await save.click();
    const response = await saved;
    expect(response.ok(), await response.text()).toBeTruthy();
    expect(response.request().postDataJSON()).toEqual({ config: { defaultFilter: ['obsolete'] } });
    await expect(save).toBeHidden();
    await page.goto('/tag/sortdefaults?debug=ADMIN', { waitUntil: 'networkidle' });
    await expect(page.locator('.filter .controls select')).toHaveValue('obsolete');
  });
});
