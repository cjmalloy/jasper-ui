import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Mod Config', () => {
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-blog', '[id="mod-plugin/thread"]', '#mod-navichat', '#mod-aigeneration');
  });

  test('only the AI admin form exposes tool identity', async ({ page }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.mod-row', { has: page.locator('#mod-aigeneration') }).locator('.mod-config-link').click();
    const panel = page.locator('.mod-config-panel');
    await expect(panel.locator('.mod-admin-form').getByText('Inherit user tag', { exact: true })).toBeVisible();
    await expect(panel.locator('.mod-admin-form').getByText("The AI can act on the user's behalf and do anything the user can do.")).toBeVisible();
    await expect(panel.locator('.mod-config-form').getByText('Inherit user tag', { exact: true })).toHaveCount(0);
    await expect(panel.locator('.mod-config-form option[value="_user"]')).toHaveCount(0);
  });

  test('installed mods with admin or defaults forms have a config link', async ({ page }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    const blog = page.locator('.mod-row', { has: page.locator('#mod-blog') });
    await expect(blog.locator('.mod-config-link')).toBeVisible();
    // Only has an admin form
    const thread = page.locator('.mod-row', { has: page.locator('[id="mod-plugin/thread"]') });
    await expect(thread.locator('.mod-config-link')).toBeVisible();
    const deleted = page.locator('.mod-row', { has: page.locator('[id="mod-plugin/delete"]') });
    await expect(deleted.locator('.mod-config-link')).toHaveCount(0);
  });

  test('save Navi overrides as admin config, not Ref defaults', async ({ page, request }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.mod-row', { has: page.locator('#mod-navichat') }).locator('.mod-config-link').click();
    const panel = page.locator('.mod-config-panel');
    const inherit = panel.getByRole('checkbox', { name: 'Inherit user tag', exact: true });
    const user = panel.locator('.stencil-field').filter({ has: page.locator('option[value="_user"]') });
    await inherit.check();
    await expect(user).toBeHidden();
    await inherit.uncheck();
    await user.locator('select.tag-choice').selectOption('_user');
    await user.locator('input.tag-input').fill('helper');
    await panel.getByRole('textbox', { name: 'Model:', exact: true }).fill('custom-model');
    await panel.locator('.mod-config-save').click();
    await expect(panel).toHaveCount(0);
    const res = await request.get(`${api}/plugin`, {
      headers: await headers(request),
      params: { tag: 'plugin/delta/ai/navi' + localOrigin() },
    });
    expect(res.ok()).toBeTruthy();
    const plugin = await res.json();
    expect(plugin.config.aiUserTag).toBe('_user/helper');
    expect(plugin.config.llm).toEqual({ model: 'custom-model' });
    expect(plugin.config.script).toBeTruthy();
    expect(plugin.defaults?.model).toBeUndefined();
    expect(plugin.schema?.optionalProperties?.model).toBeUndefined();
  });

  test('edit mod defaults from setup page', async ({ page, request }) => {
    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    const blog = page.locator('.mod-row', { has: page.locator('#mod-blog') });
    await blog.locator('.mod-config-link').click();

    const panel = page.locator('.mod-config-panel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.mod-config-form')).toHaveCount(1);
    const checkbox = panel.locator('.mod-config-form input[type="checkbox"]').first();
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await panel.locator('.mod-config-save').click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('.log div', { hasText: 'config.' }).first()).toBeAttached();

    const res = await request.get(`${api}/template`, {
      headers: await headers(request),
      params: { tag: 'blog' + localOrigin() },
    });
    expect(res.ok()).toBeTruthy();
    const template = await res.json();
    expect(template.defaults.filterTags).toBe(true);
    expect(template.defaults.noFloatingSidebar).toBe(true);
    expect(template.config.form).toBeTruthy();

    await page.goto('/settings/setup?debug=ADMIN', { waitUntil: 'networkidle' });
    await blog.locator('.mod-config-link').click();
    await expect(panel.locator('.mod-config-form input[type="checkbox"]').first()).toBeChecked();
    await panel.locator('.mod-config-cancel').click();
    await expect(panel).toHaveCount(0);
  });
});
