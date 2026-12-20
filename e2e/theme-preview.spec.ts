import { expect, Locator, Page } from '@playwright/test';
import { mod, test } from './setup';

function previewFrame(page: Page) {
  return page.evaluate(() => {
    const frame = (window as any).documentPictureInPicture.window?.document.querySelector('iframe') as HTMLIFrameElement | undefined;
    const doc = frame?.contentDocument;
    return {
      path: doc?.location.pathname,
      ready: !!doc?.querySelector('body:not(.init-theme)'),
      css: doc?.getElementById('theme-preview-css')?.textContent,
      custom: !!doc?.getElementById('custom-css-css'),
    };
  });
}

async function setCss(field: Locator, css: string) {
  await expect(field.locator('.monaco-editor')).toHaveCount(1);
  await field.evaluate((el, css) => {
    const editors: any[] = (window as any).monaco.editor.getEditors();
    editors.find(e => el.contains(e.getContainerDomNode())).setValue(css);
  }, css);
}

test.describe.serial('Theme preview', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-root');
  });

  test('previews unsaved theme edits on the tag page', async ({ page }) => {
    await page.goto('/ext?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.getByPlaceholder('Extend Tag...').fill('themepreview');
    await page.getByRole('button', { name: 'Extend', exact: true }).click();
    const select = page.locator('.theme-field select');
    await expect(select).toBeVisible();

    await page.locator('.themes-field summary').click();
    const name = page.locator('.themes-field input[placeholder="New theme name..."]');
    await name.fill('preview');
    await name.press('Enter');
    const themes = page.locator('.themes-field');
    await setCss(themes, 'body { --preview-test: red; }');
    await select.selectOption('preview');

    await page.locator('.theme-field .theme-preview').click();
    await expect.poll(() => previewFrame(page), { timeout: 30_000 }).toEqual({
      path: '/tag/themepreview',
      ready: true,
      css: 'body { --preview-test: red; }',
      custom: false,
    });
    await expect(page.locator('.theme-field .theme-preview')).toHaveClass(/toggled/);

    await setCss(themes, 'body { --preview-test: blue; }');
    await expect.poll(async () => (await previewFrame(page)).css).toBe('body { --preview-test: blue; }');

    await select.selectOption({ label: 'default' });
    await expect.poll(async () => (await previewFrame(page)).css).toBe('');

    await page.locator('.theme-field .theme-preview').click();
    await expect(page.locator('.theme-field .theme-preview')).not.toHaveClass(/toggled/);
  });
});
