import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Monaco Editor', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-config\\/monaco', '#mod-plugin\\/code');
  });

  test('uses monaco to write a comment', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.setItem('showPreview', 'true'));
    await page.reload({ waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await expect(editor.locator('.text-wrapper > textarea')).toHaveCount(0);
    const monaco = editor.locator('.text-wrapper > .monaco .monaco-editor');
    await expect(monaco).toBeVisible();

    await page.locator('[name=title]').fill('Monaco Comment');
    await monaco.locator('.view-lines').click();
    await page.keyboard.type('Hello **monaco**');
    await expect(editor.locator('.md strong')).toHaveText('monaco');

    const published = page.waitForResponse(res =>
      res.url().includes('/api/v1/ref') && ['POST', 'PUT'].includes(res.request().method()));
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const response = await published;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON().comment).toBe('Hello **monaco**');
  });

  test('opens monaco fullscreen', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > .monaco .monaco-editor .view-lines').click();
    await page.keyboard.type('Fullscreen');
    await editor.getByTitle('Fullscreen editor', { exact: true }).click();
    const fullscreen = page.locator('.editor.fullscreen .text-wrapper > .monaco');
    await expect(fullscreen).toBeVisible();
    await expect.poll(async () => (await fullscreen.boundingBox())?.height || 0).toBeGreaterThan(300);
    await page.keyboard.type(' typing');
    await page.keyboard.press('Escape');
    await expect(page.locator('.editor.fullscreen')).toHaveCount(0);
    await expect(editor.locator('.monaco .view-lines')).toContainText('Fullscreen typing');
  });

  test('focuses monaco from the comment label', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const input = page.locator('.fill-editor .editor .monaco [role=textbox]');
    await expect(input).toHaveAttribute('aria-label', 'Comment');
    await page.locator('[name=title]').focus();
    await expect(input).not.toBeFocused();
    await page.locator('label.editor-label').click();
    await expect(input).toBeFocused();
  });

  test('attaches a dropped file', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const monaco = page.locator('.fill-editor .editor .monaco');
    await monaco.locator('.view-lines').click();
    await monaco.evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
      el.dispatchEvent(new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await expect(monaco).toHaveClass(/dropping/);
    await monaco.evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await expect(monaco.locator('.view-lines')).toContainText('![=](internal:');
  });
});
