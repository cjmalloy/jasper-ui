import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('LLM Config Plugin', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-root', '#mod-aigeneration');
  });

  test('picks the API key secret tag', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN&tag=plugin/llm', { waitUntil: 'networkidle' });
    const advanced = page.locator('details.advanced.plugin_llm');
    await advanced.locator('summary').click();
    const inheritance = advanced.getByRole('combobox', { name: 'Inherit user permissions', exact: true });
    await expect(inheritance.locator('option')).toHaveText(['Default', 'Disabled']);
    await inheritance.selectOption({ label: 'Disabled' });
    await advanced.getByRole('combobox', { name: 'Role:', exact: true }).selectOption({ label: 'ROLE_VIEWER' });
    const field = advanced.locator('.stencil-field').first();
    const name = field.locator('input.tag-input');
    await expect(name).toHaveAttribute('placeholder', 'Name');
    await field.locator('select.tag-choice').selectOption('_plugin/secret');
    await name.fill('openai');
    const imageField = advanced.locator('.stencil-field').nth(1);
    await imageField.locator('select.tag-choice').selectOption('_plugin/secret');
    await imageField.locator('input.tag-input').fill('gemini');
    await page.locator('#title').fill('LLM config');

    const created = page.waitForRequest(req => req.url().includes('/api/v1/ref') && req.method() === 'POST');
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    const ref = (await created).postDataJSON();
    expect(ref.plugins['plugin/llm'].inheritUser).toBe(false);
    expect(ref.plugins['plugin/llm'].role).toBe('ROLE_VIEWER');
    expect(ref.plugins['plugin/llm'].apiKeyTag).toBe('_plugin/secret/openai');
    expect(ref.plugins['plugin/llm'].imageProvider).toBe('gemini');
    expect(ref.plugins['plugin/llm'].imageApiKeyTag).toBe('_plugin/secret/gemini');
  });
});
