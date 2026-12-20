import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Milkdown Crepe Editor', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-plugin\\/crepe');
  });

  test('toggles crepe from the editor ribbon', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const crepe = editor.locator('.text-wrapper > .crepe-editor');
    const ribbon = editor.locator('.editor-toggle label[title="Milkdown Crepe Editor"]');
    await expect(textarea).toBeVisible();
    await expect(crepe).toHaveCount(0);
    await textarea.fill('Hello **crepe**');

    await ribbon.click();
    await expect(ribbon).toHaveClass(/on/);
    await expect(textarea).toHaveCount(0);
    await expect(crepe.locator('.ProseMirror strong')).toHaveText('crepe');
    await expect(crepe.locator('.ProseMirror')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.type('Oh, ');

    await ribbon.click();
    await expect(ribbon).not.toHaveClass(/on/);
    await expect(crepe).toHaveCount(0);
    await expect(textarea).toHaveValue('Oh, Hello **crepe**');
  });

  test('keeps the markdown of blocks that were not edited', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    const textarea = editor.locator('.text-wrapper > textarea');
    const ribbon = editor.locator('.editor-toggle label[title="Milkdown Crepe Editor"]');
    await textarea.fill('* star *list*\n\n__First__ paragraph');
    await ribbon.click();
    const crepe = editor.locator('.text-wrapper > .crepe-editor');
    await crepe.locator('.ProseMirror strong').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' edited');
    await ribbon.click();
    await expect(textarea).toHaveValue(/^\* star \*list\*\n\n.*First.* paragraph edited$/);
  });

  test('writes a markdown comment', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.fill-editor .editor');
    await editor.locator('.editor-toggle label[title="Milkdown Crepe Editor"]').click();
    const crepe = editor.locator('.text-wrapper > .crepe-editor');
    await page.locator('[name=title]').fill('Crepe Comment');
    await crepe.locator('.ProseMirror').click();
    await page.keyboard.type('## Heading');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Some **bold** text');
    await expect(crepe.locator('.ProseMirror h2')).toHaveText('Heading');
    await expect(crepe.locator('.ProseMirror strong')).toHaveText('bold');

    const published = page.waitForResponse(res =>
      res.url().includes('/api/v1/ref') && ['POST', 'PUT'].includes(res.request().method()));
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const response = await published;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON().comment).toBe('## Heading\n\nSome **bold** text');
    expect(response.request().postDataJSON().tags).toContain('plugin/crepe');
    await expect(page.locator('.full-page.ref .md h2')).toHaveText('Heading');
  });

  test('replies twice with crepe', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('[name=title]').fill('Crepe Replies');
    await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
    const top = page.locator('.full-page.ref');
    await expect(top.locator('.link a')).toHaveText('Crepe Replies');
    const url = await top.getAttribute('data-ref-url');
    await page.goto(`/ref/e/${encodeURIComponent(url!)}/comments?debug=ADMIN`, { waitUntil: 'networkidle' });

    const reply = page.locator('.comment-reply');
    await reply.locator('.text-wrapper > textarea').click();
    await reply.locator('.editor-toggle label[title="Milkdown Crepe Editor"]').click();
    const crepe = reply.locator('.text-wrapper > .crepe-editor .ProseMirror');
    await expect(crepe).toBeVisible();
    for (const text of ['First reply', 'Second reply']) {
      await crepe.click();
      await page.keyboard.type(text);
      await expect(crepe).toHaveText(text);
      const published = page.waitForResponse(res =>
        res.url().includes('/api/v1/ref') && res.request().method() === 'POST');
      await reply.locator('.comment-reply-submit').click();
      const response = await published;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON().comment).toBe(text);
      expect(response.request().postDataJSON().tags).toContain('plugin/crepe');
      await expect(crepe).toHaveText('');
    }
  });
});
