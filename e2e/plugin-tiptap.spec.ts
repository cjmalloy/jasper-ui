import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Tiptap Editor', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-plugin\\/tiptap');
  });

  test('toggles tiptap from the editor ribbon', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const tiptap = editor.locator('.text-wrapper > .tiptap-editor');
    const ribbon = editor.locator('.editor-toggle label[title="Tiptap Editor"]');
    await expect(textarea).toBeVisible();
    await expect(tiptap).toHaveCount(0);
    await textarea.fill('Hello **tiptap**');

    await ribbon.click();
    await expect(ribbon).toHaveClass(/on/);
    await expect(textarea).toHaveCount(0);
    await expect(tiptap.locator('.ProseMirror strong')).toHaveText('tiptap');
    await expect(tiptap.locator('.ProseMirror')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.type('Oh, ');

    await ribbon.click();
    await expect(ribbon).not.toHaveClass(/on/);
    await expect(tiptap).toHaveCount(0);
    await expect(textarea).toHaveValue('Oh, Hello **tiptap**');
  });

  test('writes a markdown comment with the toolbar', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="Tiptap Editor"]').click();
    const tiptap = editor.locator('.text-wrapper > .tiptap-editor');
    await page.locator('[name=title]').fill('Tiptap Comment');
    await tiptap.locator('.ProseMirror').click();
    await page.keyboard.type('Hello ');
    await tiptap.locator('.tiptap-bold').click();
    await expect(tiptap.locator('.tiptap-bold')).toHaveClass(/on/);
    await page.keyboard.type('bold');
    await tiptap.locator('.tiptap-bold').click();
    await page.keyboard.press('Enter');
    await tiptap.locator('.tiptap-bullet-list').click();
    await page.keyboard.type('item');
    await expect(tiptap.locator('.ProseMirror li')).toHaveText('item');

    const published = page.waitForResponse(res =>
      res.url().includes('/api/v1/ref') && ['POST', 'PUT'].includes(res.request().method()));
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const response = await published;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON().comment).toBe('Hello **bold**\n\n- item');
    expect(response.request().postDataJSON().tags).toContain('plugin/tiptap');
    await expect(page.locator('.full-page.ref .md strong')).toHaveText('bold');
  });

  test('edits a comment with tiptap', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('[name=title]').fill('Tiptap Edit');
    await page.locator('.fill-editor .editor .text-wrapper > textarea').fill('First **draft**');
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const top = page.locator('.full-page.ref');
    await expect(top.locator('.link a')).toHaveText('Tiptap Edit');

    await top.locator('.actions .fake-link', { hasText: 'edit' }).click();
    const editor = top.locator('.editor');
    await editor.locator('.editor-toggle label[title="Tiptap Editor"]').click();
    const tiptap = editor.locator('.text-wrapper > .tiptap-editor');
    await expect(tiptap.locator('.ProseMirror strong')).toHaveText('draft');
    await tiptap.locator('.ProseMirror strong').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' edited');

    const saved = page.waitForResponse(res =>
      res.url().includes('/api/v1/ref') && ['PUT', 'PATCH'].includes(res.request().method()));
    await top.locator('form.form button', { hasText: 'save' }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    await expect(top.locator('.md strong')).toHaveText('draft edited');
  });

  test('attaches a dropped file', async ({ page }) => {
    await mod(page, '#mod-plugin\\/tiptap', '#mod-plugin\\/code');
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="Tiptap Editor"]').click();
    const tiptap = editor.locator('.text-wrapper > .tiptap-editor');
    await tiptap.locator('.ProseMirror').click();
    await page.keyboard.type('Attached:');
    await tiptap.locator('.ProseMirror').evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await editor.locator('.editor-toggle label[title="Tiptap Editor"]').click();
    await expect(editor.locator('.text-wrapper > textarea')).toHaveValue(/^Attached:\s*!\[=]\(internal:/);
  });
});
