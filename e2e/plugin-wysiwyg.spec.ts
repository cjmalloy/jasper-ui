import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('WYSIWYG Editor', () => {

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-plugin\\/wysiwyg', '#mod-plugin\\/code', '#mod-cache', '#mod-filecache', '#mod-images');
  });

  test('toggles wysiwyg from the editor ribbon', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container [contenteditable]');
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await expect(textarea).toBeVisible();
    await expect(wysiwyg).toHaveCount(0);
    await textarea.fill('Switch **rich** editors');

    await ribbon.click();
    await expect(ribbon).toHaveClass(/on/);
    await expect(textarea).toHaveCount(0);
    await expect(wysiwyg.locator('strong')).toHaveText('rich');
    await expect(wysiwyg).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' now');
    await expect(wysiwyg).toContainText('Switch rich editors now');

    await ribbon.click();
    await expect(ribbon).not.toHaveClass(/on/);
    await expect(wysiwyg).toHaveCount(0);
    await expect(textarea).toHaveValue('Switch **rich** editors now');
    await expect(textarea).toBeFocused();
  });

  test('uses wysiwyg to write a comment', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container [contenteditable]');
    await expect(wysiwyg).toBeVisible();

    await page.locator('[name=title]').fill('WYSIWYG Comment');
    await wysiwyg.click();
    await page.keyboard.type('Hello ');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type('wysiwyg');

    const published = page.waitForResponse(res =>
      res.url().includes('/api/v1/ref') && ['POST', 'PUT'].includes(res.request().method()));
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const response = await published;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON().comment).toBe('Hello **wysiwyg**');
    expect(response.request().postDataJSON().tags).toContain('plugin/wysiwyg');
  });

  test('opens wysiwyg fullscreen', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container [contenteditable]').click();
    await page.keyboard.type('Fullscreen');
    await editor.getByTitle('Fullscreen editor', { exact: true }).click();
    const fullscreen = page.locator('.editor.fullscreen .text-wrapper > app-wysiwyg');
    await expect(fullscreen).toBeVisible();
    await expect.poll(async () => (await fullscreen.boundingBox())?.height || 0).toBeGreaterThan(300);
    await page.keyboard.type(' typing');
    await page.keyboard.press('Escape');
    await expect(page.locator('.editor.fullscreen')).toHaveCount(0);
    await expect(editor.locator('app-wysiwyg .toastui-editor-ww-container')).toContainText('Fullscreen typing');
  });

  test('attaches a dropped file', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    await wysiwyg.locator('.toastui-editor-ww-container [contenteditable]').click();
    await wysiwyg.evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
      el.dispatchEvent(new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await expect(wysiwyg).toHaveClass(/dropping/);
    await wysiwyg.locator('.toastui-editor-ww-container [contenteditable]').evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await expect(wysiwyg).not.toHaveClass(/dropping/);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(editor.locator('.text-wrapper > textarea')).toHaveValue(/!\[=\]\(internal:/);
  });

  test('uploads a toolbar image', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const content = wysiwyg.locator('.toastui-editor-ww-container [contenteditable]');
    await content.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    const image = wysiwyg.locator('.toastui-editor-toolbar-icons.image');
    // Narrow toolbars move overflow buttons into the "more" dropdown
    if (!await image.isVisible()) await wysiwyg.locator('.toastui-editor-toolbar-icons.more').click();
    await image.click();
    await wysiwyg.locator('#toastuiImageFileInput').setInputFiles({
      name: 'toolbar.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await wysiwyg.locator('.toastui-editor-ok-button').click();
    // cache: URLs are displayed through the proxy
    await expect(content.locator('img[src]')).toHaveAttribute('src', /\/api\/v1\/proxy.*url=cache%3A/);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const textarea = editor.locator('.text-wrapper > textarea');
    await expect(textarea).toHaveValue(/\]\(cache:/);
    await expect(textarea).not.toHaveValue(/data:image/);
  });

  test('appends uploads after text Toast UI normalizes', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    // Toast UI normalizes the setext heading to the shorter "# Title"
    await textarea.fill('Title\n=====\n\nBody text');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    await expect(wysiwyg.locator('.toastui-editor-ww-container h1')).toHaveText('Title');
    await wysiwyg.locator('.toastui-editor-ww-container [contenteditable]').evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(textarea).toHaveValue(/^Title\n=====\n\nBody text!\[=\]\(internal:[^)]+\)\n/);
  });

  test('restores the textarea caret after text Toast UI normalizes', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await textarea.fill('Title\n=====\n\nBody text');
    await ribbon.click();
    await expect(editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container h1')).toHaveText('Title');
    await ribbon.click();
    await expect(textarea).toHaveValue('Title\n=====\n\nBody text');
    expect(await textarea.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([22, 22]);
  });

  test('proxies external images', async ({ page }) => {
    const direct: string[] = [];
    await page.route('https://example.com/**', route => {
      direct.push(route.request().url());
      return route.abort();
    });
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > textarea').fill('![external](https://example.com/external.png)');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    await expect(wysiwyg.locator('.toastui-editor-ww-container img[src]'))
      .toHaveAttribute('src', /\/api\/v1\/proxy.*url=https%3A%2F%2Fexample\.com%2Fexternal\.png/);
    // The hidden markdown preview must not load the original URL either
    await expect(wysiwyg.locator('.toastui-editor-md-preview img[src]'))
      .toHaveAttribute('src', /\/api\/v1\/proxy.*url=https%3A%2F%2Fexample\.com%2Fexternal\.png/);
    await page.waitForLoadState('networkidle');
    expect(direct).toEqual([]);
  });
});
