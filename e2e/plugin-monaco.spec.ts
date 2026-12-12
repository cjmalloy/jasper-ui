import { type APIRequestContext, expect } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Monaco Editor', () => {
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/template/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-plugin\\/monaco', '#mod-config\\/editor', '#mod-plugin\\/code');
  });

  test('forces a monaco language in a form editor', async ({ page, request, origin }) => {
    const tag = 'monacoform' + Date.now().toString(36);
    const res = await request.post(`${api}/template`, {
      headers: await headers(request),
      data: {
        tag,
        origin,
        config: {
          script: 'const x = 1;',
          adminForm: [{ key: 'script', type: 'editor', props: { label: 'Script:', editors: ['plugin/monaco/js'] } }],
        },
      },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    await page.goto(`/settings/template?debug=ADMIN&search=${tag}`, { waitUntil: 'networkidle' });
    const item = page.locator('.template.list-item');
    await item.locator('.actions .fake-link', { hasText: 'edit' }).click();

    const field = item.locator('.admin-form .editor-field');
    await expect(field.locator('.text-wrapper > textarea')).toHaveCount(0);
    await expect(field.locator('.editor-toggle')).toHaveCount(0);
    const monaco = field.locator('.text-wrapper > .monaco .monaco-editor');
    await expect(monaco.locator('.view-lines')).toContainText('const x = 1;');
    await expect(field.locator('[data-mode-id]').first()).toHaveAttribute('data-mode-id', 'javascript');
  });

  test('toggles monaco from the editor ribbon', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const monaco = editor.locator('.text-wrapper > .monaco .monaco-editor');
    const ribbon = editor.locator('.editor-toggle label[title="Monaco Editor"]');
    await expect(textarea).toBeVisible();
    await expect(monaco).toHaveCount(0);
    await textarea.fill('Switch editors');
    await textarea.press('End');
    for (let i = 0; i < ' editors'.length; i++) await textarea.press('ArrowLeft');

    await ribbon.click();
    await expect(ribbon).toHaveClass(/on/);
    await expect(textarea).toHaveCount(0);
    await expect(monaco.locator('.view-lines')).toContainText('Switch editors');
    await expect(monaco.locator('[role=textbox]')).toBeFocused();
    await page.keyboard.type('ing');
    await expect(monaco.locator('.view-lines')).toContainText('Switching editors');

    await ribbon.click();
    await expect(ribbon).not.toHaveClass(/on/);
    await expect(monaco).toHaveCount(0);
    await expect(textarea).toHaveValue('Switching editors');
    await expect(textarea).toBeFocused();
    await page.keyboard.type(' between');
    await expect(textarea).toHaveValue('Switching between editors');
  });

  test('defaults to monaco from config/editor', async ({ request }) => {
    const template = await (await request.get(`${api}/template`, { headers: await headers(request), params: { tag: 'config/editor' + localOrigin() } })).json();
    const res = await request.put(`${api}/template`, { headers: await headers(request), data: { ...template, config: { ...template.config, editors: ['plugin/monaco'] } } });
    expect(res.ok(), await res.text()).toBeTruthy();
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
    expect(response.request().postDataJSON().tags).toContain('plugin/monaco');
  });

  test('replies twice with monaco', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('[name=title]').fill('Monaco Replies');
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const top = page.locator('.full-page.ref');
    await expect(top.locator('.link a')).toHaveText('Monaco Replies');
    const url = await top.getAttribute('data-ref-url');
    await page.goto(`/ref/e/${encodeURIComponent(url!)}/comments?debug=ADMIN`, { waitUntil: 'networkidle' });

    const reply = page.locator('.comment-reply');
    const monaco = reply.locator('.text-wrapper > .monaco .monaco-editor');
    await reply.locator('.text-wrapper > textarea').click();
    await expect(monaco).toBeVisible();
    for (const text of ['First reply', 'Second reply']) {
      await monaco.locator('.view-lines').click();
      await page.keyboard.type(text);
      await expect(monaco.locator('.view-lines')).toHaveText(text);
      const published = page.waitForResponse(res =>
        res.url().includes('/api/v1/ref') && res.request().method() === 'POST');
      await reply.locator('.comment-reply-submit').click();
      const response = await published;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON().comment).toBe(text);
      expect(response.request().postDataJSON().tags).toContain('plugin/monaco');
      await expect(reply.locator('.text-wrapper > textarea')).toHaveCount(0);
      await expect(monaco).toBeVisible();
      await expect(monaco.locator('.view-lines')).toHaveText('');
    }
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

  test('fits within mobile viewport without overflowing right', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const wrapper = page.locator('.fill-editor .editor .text-wrapper');
    const monaco = wrapper.locator('> .monaco');
    await expect(monaco.locator('.monaco-editor')).toBeVisible();
    const wrapperBox = await wrapper.boundingBox();
    const monacoBox = await monaco.boundingBox();
    expect(wrapperBox).not.toBeNull();
    expect(monacoBox).not.toBeNull();
    expect(monacoBox!.x + monacoBox!.width).toBeLessThanOrEqual(wrapperBox!.x + wrapperBox!.width + 0.5);
    expect(monacoBox!.x + monacoBox!.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const fontSize = await monaco.locator('[role=textbox]').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
  });
});
