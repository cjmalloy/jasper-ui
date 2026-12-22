import { expect, Locator } from '@playwright/test';
import { mod, test } from './setup';

/** Toast UI moves toolbar buttons into the "more" dropdown when the toolbar is narrow, and re-lays it out on resize. */
async function toolbarButton(wysiwyg: Locator, name: string) {
  const button = wysiwyg.locator('.toastui-editor-toolbar-icons.' + name);
  const more = wysiwyg.locator('.toastui-editor-toolbar-icons.more');
  await expect(async () => {
    if (!await button.isVisible()) await more.click({ timeout: 1000 });
    await expect(button).toBeVisible({ timeout: 1000 });
  }).toPass();
  return button;
}

function dropFile(el: Locator, clientX = 0, clientY = 0) {
  return el.evaluate((el, [clientX, clientY]) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['dropped text'], 'dropped.txt', { type: 'text/plain' }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true, clientX, clientY }));
  }, [clientX, clientY]);
}

test.describe.serial('WYSIWYG Editor', () => {

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-plugin\\/wysiwyg', '#mod-plugin\\/code', '#mod-plugin\\/latex', '#mod-cache', '#mod-filecache', '#mod-images', '#mod-todolist');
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
    // WYSIWYG is already a preview, and fullscreen can't be resized
    await expect(page.locator('.editor.fullscreen > .preview')).toHaveCount(0);
    await expect(page.locator('.editor.fullscreen').getByTitle('Show preview')).toHaveCount(0);
    await expect(fullscreen).not.toHaveClass(/resize-handle/);
    // Only Toast UI's content scrolls
    expect(await fullscreen.evaluate(el => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth])).toEqual([0, 0]);
    await page.keyboard.type(' typing');
    // Escape closes the link popup without leaving fullscreen
    const link = fullscreen.locator('.toastui-editor-toolbar-icons.link');
    await toolbarButton(fullscreen, 'link');
    await link.click();
    const popup = fullscreen.locator('.wysiwyg-link-popup');
    await expect(popup.locator('.wysiwyg-link-target input:not(.preview)')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    await expect(fullscreen).toBeVisible();
    await fullscreen.locator('.toastui-editor-ww-container [contenteditable]').click();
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
    await dropFile(wysiwyg.locator('.toastui-editor-ww-container [contenteditable]'));
    await expect(wysiwyg).not.toHaveClass(/dropping/);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(editor.locator('.text-wrapper > textarea')).toHaveValue(/!\[=\]\(internal:/);
  });

  test('uploads a toolbar image', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const content = wysiwyg.locator('.toastui-editor-ww-container .ProseMirror');
    await content.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    const image = wysiwyg.locator('.toastui-editor-toolbar-icons.image');
    // Narrow toolbars move overflow buttons into the "more" dropdown
    await toolbarButton(wysiwyg, 'image');
    await image.click();
    await wysiwyg.locator('#toastuiImageFileInput').setInputFiles({
      name: 'toolbar.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await wysiwyg.locator('.toastui-editor-popup .toastui-editor-ok-button').click();
    // Images are embedded like the viewer, and cache: URLs are displayed through the proxy
    await expect(content.locator('.wysiwyg-embed .image-expand')).toHaveAttribute('style', /\/api\/v1\/proxy.*url=cache%3A/);
    await expect(wysiwyg.locator('.toastui-editor-popup')).toBeHidden();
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
    // Without a caret placed by the user, uploads go on a new line at the end
    await dropFile(wysiwyg.locator('.toastui-editor-ww-container [contenteditable]'));
    await expect(wysiwyg.locator('.wysiwyg-embed')).toHaveCount(1);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(textarea).toHaveValue(/^Title\n=====\n\nBody text\n!\[=\]\(internal:[^)]+\)\n?$/);
  });

  test('inserts uploads at the caret', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    await textarea.fill('First line\n\nSecond line');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const first = wysiwyg.locator('.toastui-editor-ww-container p', { hasText: 'First' });
    await first.click({ position: { x: 1, y: 5 } });
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    // Focus moving elsewhere keeps the caret position
    await page.locator('label', { hasText: 'Title:' }).click();
    await dropFile(wysiwyg.locator('.toastui-editor-ww-container [contenteditable]'));
    await expect(wysiwyg.locator('.wysiwyg-embed')).toHaveCount(1);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(textarea).toHaveValue(/^First!\[=\]\(internal:[^)]+\) line\n+Second line$/);
  });

  test('inserts dropped uploads at the drop point', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    await textarea.fill('First line\n\nSecond line');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const second = await wysiwyg.locator('.toastui-editor-ww-container p', { hasText: 'Second' }).boundingBox();
    await dropFile(wysiwyg.locator('.toastui-editor-ww-container [contenteditable]'), second!.x + 1, second!.y + second!.height / 2);
    await expect(wysiwyg.locator('.wysiwyg-embed')).toHaveCount(1);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(textarea).toHaveValue(/^First line\n+!\[=\]\(internal:[^)]+\)Second line$/);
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
      return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') });
    });
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > textarea').fill([
      '![external](https://example.com/external.png)',
      'inline <img src="https://example.com/inline.png"> html',
      '<img src="https://example.com/block.png">',
      '<div><img src="https://example.com/div.png" srcset="https://example.com/div2.png 2x"></div>',
      '<picture><source srcset="https://example.com/source.png"><img src="https://example.com/picture.png"></picture>',
      '<pre><img src="https://example.com/pre.png"></pre>',
    ].join('\n\n'));
    const proxied = page.waitForRequest(/\/api\/v1\/proxy.*url=https%3A%2F%2Fexample\.com%2Fexternal\.png/);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    // Images are embedded like the viewer, which loads them through the proxy
    await expect(wysiwyg.locator('.toastui-editor-ww-container .wysiwyg-embed .image-expand').first()).toBeVisible();
    await proxied;
    // The hidden markdown preview is not rendered
    await expect(wysiwyg.locator('.toastui-editor-md-preview .toastui-editor-contents')).toBeEmpty();
    await page.waitForLoadState('networkidle');
    expect(direct).toEqual([]);
  });

  test('edits the code block language next to the code block', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > textarea').fill('Code\n\n```js\nconst a = 1;\n```');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const codeBlock = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container .toastui-editor-ww-code-block');
    // The language badge is a pseudo element, Toast UI handles clicks on the code block
    await codeBlock.dispatchEvent('click');
    const language = page.locator('.toastui-editor-ww-code-block-language');
    await expect(language).toBeVisible();
    const block = (await codeBlock.boundingBox())!;
    const input = (await language.boundingBox())!;
    expect(input.y).toBeGreaterThanOrEqual(block.y);
    expect(input.y + input.height).toBeLessThanOrEqual(block.y + block.height);
    expect(input.x + input.width).toBeLessThanOrEqual(block.x + block.width);
    expect(input.x).toBeGreaterThanOrEqual(block.x);
    await language.locator('input').fill('ts');
    await page.keyboard.press('Enter');
    await expect(codeBlock).toHaveAttribute('data-language', 'ts');
  });

  test('renders LaTeX live and keeps the source', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const markdown = 'Inline $x_1 * y_2$ math\n\n$$\n\\frac{a_1}{b} \\\\ c\n$$';
    await textarea.fill(markdown);
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await ribbon.click();
    const ww = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container');
    await expect(ww).toContainText('Inline');
    // Turning LaTeX on reloads the source, so escapes CommonMark would drop are kept
    await editor.locator('.editor-toggle label[title="LaTeX"]').click();
    await expect(ww.locator('.wysiwyg-math:not(.wysiwyg-math-block) .katex')).toHaveCount(1);
    await expect(ww.locator('.wysiwyg-math-block .katex-display')).toHaveCount(1);
    await expect(ww.locator('.wysiwyg-hidden').first()).toBeHidden();

    // Clicking the rendered math shows the source with a preview
    await ww.locator('.wysiwyg-math:not(.wysiwyg-math-block)').click();
    await expect(ww.locator('.wysiwyg-math-editing')).toHaveText('$x_1 * y_2$');
    await expect(ww.locator('.wysiwyg-math-preview .katex')).toHaveCount(1);
    await page.keyboard.press('End');
    await page.keyboard.type('!');

    await ribbon.click();
    await expect(textarea).toHaveValue(markdown.replace(' math', ' math!'));
  });

  test('keeps escaped dollars as text with LaTeX', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const markdown = 'Price \\$5 and \\$6 [link](https://example.com/$id) [escaped](https://example.com/\\$id)';
    await textarea.fill(markdown);
    await editor.locator('.editor-toggle label[title="LaTeX"]').click();
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await ribbon.click();
    const ww = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container');
    await expect(ww).toContainText('Price $5 and $6');
    await expect(ww.locator('a[href="https://example.com/$id"]')).toHaveCount(2);
    await expect(ww.locator('.wysiwyg-math')).toHaveCount(0);

    await ribbon.click();
    // Loading does not normalize the markdown
    await expect(textarea).toHaveValue(markdown);
  });

  test('renders mermaid diagrams live', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const markdown = 'Diagram\n\n```mermaid\ngraph TD\n  A --> B\n```';
    await textarea.fill(markdown);
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await ribbon.click();
    const ww = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container');
    await expect(ww.locator('.wysiwyg-mermaid svg')).toBeVisible();
    await expect(ww.locator('.toastui-editor-ww-code-block')).toBeHidden();

    await ww.locator('.wysiwyg-mermaid').click();
    await expect(ww.locator('.toastui-editor-ww-code-block')).toBeVisible();
    await expect(ww.locator('.wysiwyg-mermaid-preview svg')).toBeVisible();

    await ribbon.click();
    await expect(textarea).toHaveValue(markdown);
  });

  test('keeps the resize handle above scrolling content', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > textarea').fill(Array.from({ length: 40 }, (_, i) => 'Line ' + i).join('\n\n'));
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    await expect(wysiwyg.locator('.toastui-editor-ww-container')).toContainText('Line 39');
    const box = (await wysiwyg.boundingBox())!;
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [box.x + box.width - 6, box.y + box.height - 6]))
      .toBe('APP-WYSIWYG');
  });

  test('opens the link popup from a linked image', async ({ page }) => {
    await page.route('https://example.com/**', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > textarea').fill('[![alt](https://example.com/linked.png)](https://example.com/page)');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const link = editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container .image-link');
    await expect(link.locator('.image-expand')).toBeVisible();
    await link.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await link.hover({ position: { x: 5, y: 5 } });
    const box = (await link.boundingBox())!;
    // Click the link badge Toast UI draws in the top right corner
    await page.mouse.click(box.x + box.width - 15, box.y + 15);
    const popup = editor.locator('.toastui-editor-popup-add-link');
    await expect(popup).toBeVisible();
    await expect(popup.locator('#toastuiLinkUrlInput')).toHaveValue('https://example.com/page');
  });

  test('keeps the plugin ui preview', async ({ page }) => {
    await page.goto('/?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.setItem('showPreview', 'true'));
    await page.goto('/submit/text?tag=plugin/todo&debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.text-wrapper > textarea').fill('- [ ] buy milk');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(editor.locator('.text-wrapper > app-wysiwyg .toastui-editor-ww-container')).toContainText('buy milk');
    await expect(editor.getByTitle('Show preview')).toBeVisible();
    const preview = editor.locator('> .preview');
    await expect(preview.locator('.todo-list')).toContainText('buy milk');
    // Blurring without edits must not write Toast UI normalized markdown
    await editor.locator('.text-wrapper > app-wysiwyg li').click();
    await page.locator('label', { hasText: 'Title:' }).click();
    await page.waitForTimeout(500);
    await expect(preview.locator('.todo-list input[type=checkbox]')).toHaveCount(1);
    await preview.locator('.todo-list input[type=checkbox]').check();
    await expect(editor.locator('.text-wrapper > app-wysiwyg li.checked')).toContainText('buy milk');
    // Not normalized to Toast UI's * bullets, which the todo list can't read
    await expect(preview.locator('.todo-list input[type=checkbox]')).toHaveCount(1);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(editor.locator('.text-wrapper > textarea')).toHaveValue('- [X] buy milk');
  });

  test('inserts special link types from the link popup', async ({ page }) => {
    await page.route('https://example.com/**', route => route.fulfill({ status: 404 }));
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await ribbon.click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const content = wysiwyg.locator('.toastui-editor-ww-container .ProseMirror');
    const popup = wysiwyg.locator('.wysiwyg-link-popup');
    const insert = async (tab: string, value: string, opts: { text?: string, embed?: string } = {}) => {
      await content.click();
      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.press('Enter');
      const link = wysiwyg.locator('.toastui-editor-toolbar-icons.link');
      await toolbarButton(wysiwyg, 'link');
      await link.click();
      await expect(popup).toBeVisible();
      // Wiki links need the wiki mod
      await expect(popup.getByRole('tab', { name: 'Wiki' })).toHaveCount(0);
      // Each open starts fresh
      await expect(popup.getByRole('tab', { name: 'URL' })).toHaveClass(/active/);
      await expect(popup.getByLabel('Embed', { exact: true })).not.toBeChecked();
      await popup.getByRole('tab', { name: tab }).click();
      // Wait for the tab to render before filling its input
      await expect(popup.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      // The tab focuses its input after rendering
      await expect(popup.locator('.wysiwyg-link-target input:not(.preview)')).toBeFocused();
      await popup.locator('.wysiwyg-link-target input:not(.preview)').fill(value);
      if (opts.text) await popup.getByLabel('Link text').fill(opts.text);
      if (opts.embed) {
        await popup.getByLabel('Embed', { exact: true }).check();
        await expect(popup.getByLabel('Link text')).toHaveCount(0);
        await popup.getByLabel(opts.embed, { exact: true }).check();
      }
      await popup.locator('.toastui-editor-ok-button').click();
      await expect(popup).toBeHidden();
    };
    await insert('URL', 'https://example.com/link', { text: 'plain' });
    await insert('URL', 'https://example.com/video.mp4', { embed: 'Inline' });
    await insert('URL', 'https://example.com/ref', { embed: 'Card' });
    await insert('URL', 'https://example.com/toggle', { embed: 'Toggle' });
    await insert('Query', 'science|news', { text: 'Science' });
    await insert('Query', 'science', { embed: 'Inline' });
    await insert('Query', 'news', { embed: 'Toggle' });
    await insert('Query', 'science', { embed: 'Card' });
    // Relative URLs and queries written as tag URLs
    await insert('URL', '/tag/history', { text: 'History' });
    await insert('Query', 'tag:/art', { text: 'Art' });
    // Special embeds are rendered like the viewer, not loaded as images
    await expect(content.locator('.wysiwyg-embed[title="https://example.com/ref"]')).toContainText('not found');
    await expect(content.locator('.wysiwyg-embed[title="https://example.com/toggle"] .toggle-embed')).toBeVisible();
    await expect(content.locator('.wysiwyg-embed[title="/tag/science"]').getByRole('link', { name: '#science' })).toBeVisible();

    await ribbon.click();
    const markdown = await editor.locator('.text-wrapper > textarea').inputValue();
    expect(markdown).toContain('[plain](https://example.com/link)');
    expect(markdown).toContain('![](https://example.com/video.mp4)');
    expect(markdown).toContain('![=](https://example.com/ref)');
    expect(markdown).toContain('![+](https://example.com/toggle)');
    expect(markdown).toContain('[Science](/tag/science|news)');
    expect(markdown).toContain('![](/tag/science)');
    expect(markdown).toContain('![+](/tag/news)');
    expect(markdown).toContain('![=](/tag/science)');
    expect(markdown).toContain('[History](/tag/history)');
    expect(markdown).toContain('[Art](/tag/art)');
  });

  test('saves embed toggles opened in the editor', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    const embed = editor.locator('.text-wrapper > .wysiwyg .wysiwyg-embed[title="/tag/news"]');
    const toggle = embed.locator('.toggle-embed').first();
    // The toggle ignores clicks until the expanded content is inserted
    const expanded = embed.locator('.toggle-embed + *');
    await textarea.fill('![+](/tag/news)');

    await ribbon.click();
    await expect(toggle.locator('.toggle-plus')).toBeVisible();
    await toggle.click();
    await expect(toggle.locator('.toggle-x')).toBeVisible();
    await expect(expanded).toBeAttached();
    await ribbon.click();
    await expect(textarea).toHaveValue('![-](/tag/news)');

    await ribbon.click();
    await expect(toggle.locator('.toggle-x')).toBeVisible();
    await expect(expanded).toBeAttached();
    await toggle.click();
    await expect(expanded).not.toBeAttached();
    await expect(toggle.locator('.toggle-plus')).toBeVisible();
    await ribbon.click();
    await expect(textarea).toHaveValue('![+](/tag/news)');
  });

  test('requires a link target', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const popup = wysiwyg.locator('.wysiwyg-link-popup');
    const link = wysiwyg.locator('.toastui-editor-toolbar-icons.link');
    await toolbarButton(wysiwyg, 'link');
    await link.click();
    for (const tab of ['URL', 'Query']) {
      await popup.getByRole('tab', { name: tab }).click();
      const input = popup.locator('.wysiwyg-link-target input:not(.preview)');
      await expect(input).toBeFocused();
      // Leaving the empty field is fine
      await popup.getByLabel('Link text').click();
      expect(await input.evaluate((e: HTMLInputElement) => e.validationMessage)).toBe('');
      await popup.locator('.toastui-editor-ok-button').click();
      await expect(popup).toBeVisible();
      await expect(input).toBeFocused();
      expect(await input.evaluate((e: HTMLInputElement) => e.validationMessage)).not.toBe('');
      await input.pressSequentially('a');
      expect(await input.evaluate((e: HTMLInputElement) => e.validity.customError)).toBe(false);
    }
    await popup.locator('.toastui-editor-close-button').click();
    await expect(popup).toBeHidden();
  });

  test('renders embeds like the viewer', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const markdown = 'Card ![=](/tag/science)\n\nToggle ![+](/tag/science)\n\n![](/tag/science?view=list)\n\nend';
    await textarea.fill(markdown);
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const contents = editor.locator('app-wysiwyg .ProseMirror.toastui-editor-contents');
    await expect(contents.locator('.wysiwyg-embed').getByRole('link', { name: '#science' })).toBeVisible();
    // Toast content styles must not leak into embeds
    await expect(contents.locator('.wysiwyg-embed a').first()).not.toHaveCSS('text-decoration-line', 'underline');
    await expect(contents.locator('.wysiwyg-embed .toggle-embed')).toBeVisible();
    await expect(contents.locator('.wysiwyg-embed app-lens')).toBeVisible();
    // Lenses size to the editor, not to their content
    expect((await contents.locator('.wysiwyg-embed:has(app-lens)').boundingBox())!.width).toBeGreaterThan(300);
    await contents.getByText('end').click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    await expect(textarea).toHaveValue(markdown + '!');
  });

  test('sets the lens view from the link popup', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="WYSIWYG Editor"]').click();
    const wysiwyg = editor.locator('app-wysiwyg');
    const popup = wysiwyg.locator('.wysiwyg-link-popup');
    const link = wysiwyg.locator('.toastui-editor-toolbar-icons.link');
    await toolbarButton(wysiwyg, 'link');
    await link.click();
    await popup.getByRole('tab', { name: 'Query' }).click();
    const input = popup.locator('.wysiwyg-link-target input:not(.preview)');
    await expect(input).toBeFocused();
    await input.fill('science');
    // The wand is available while typing
    await popup.locator('.filter-toggle.editing').click();
    await expect(input).toBeFocused();
    await page.locator('.params-panel select[title=View]').selectOption('list');
    await expect(input).toHaveValue('science?view=list');
    await popup.getByLabel('Link text').click();
    await expect(popup.locator('.filter-preview')).toHaveText('list');
    const preview = await popup.locator('.wysiwyg-link-target .preview').boundingBox();
    const crumbs = await popup.locator('.wysiwyg-link-target .breadcrumbs').boundingBox();
    expect(crumbs).toEqual(preview);
  });

  test('inserts wiki links with the wiki mod', async ({ page }) => {
    await mod(page, '#mod-plugin\\/wysiwyg', '#mod-wiki');
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const ribbon = editor.locator('.editor-toggle label[title="WYSIWYG Editor"]');
    await ribbon.click();
    const wysiwyg = editor.locator('.text-wrapper > app-wysiwyg');
    const content = wysiwyg.locator('.toastui-editor-ww-container .ProseMirror');
    const popup = wysiwyg.locator('.wysiwyg-link-popup');
    const insert = async (title: string, embed = '') => {
      await content.click();
      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.press('Enter');
      const link = wysiwyg.locator('.toastui-editor-toolbar-icons.link');
      await toolbarButton(wysiwyg, 'link');
      await link.click();
      await popup.getByRole('tab', { name: 'Wiki' }).click();
      await expect(popup.getByLabel('Link text')).toHaveCount(0);
      await popup.getByLabel('Page title').fill(title);
      if (embed) {
        await popup.getByLabel('Embed', { exact: true }).check();
        await popup.getByLabel(embed, { exact: true }).check();
      }
      await page.keyboard.press('Enter');
      await expect(popup).toBeHidden();
    };
    await insert('Page Title');
    await insert('[[Other_Page]]', 'Inline');
    await insert('card page', 'Card');

    await ribbon.click();
    const markdown = await editor.locator('.text-wrapper > textarea').inputValue();
    expect(markdown).toContain('[[Page Title]]');
    expect(markdown).toContain('![[Other_Page]]');
    expect(markdown).toContain('![=](wiki:Card_page)');
    expect(markdown).not.toContain('\\[');
  });
});
