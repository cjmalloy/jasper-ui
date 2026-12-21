import { expect } from '@playwright/test';
import { mod, test } from './setup';

test.describe.serial('Editor preview', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-images');
  });

  test.beforeEach(async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.setItem('showPreview', 'true'));
    await page.reload({ waitUntil: 'networkidle' });
  });

  test('keeps an embed when typing in the same paragraph', async ({ page }) => {
    const editor = page.locator('.editor textarea:not(.measurer)');
    const preview = page.locator('.editor .md');
    await editor.fill('Before\n<img src="/assets/default-thumbnail.png">');
    const embed = preview.locator('.embed');
    await expect(embed).toHaveCount(1);
    await expect(embed.locator('.image-expand')).toBeVisible();
    await expect(preview.locator('a[href*="default-thumbnail"]')).toHaveCount(0);
    await embed.evaluate(el => el.setAttribute('data-e2e-marker', 'kept'));

    await editor.press('End');
    await editor.pressSequentially('\nafter the embed', { delay: 20 });

    await expect(preview).toContainText('after the embed');
    await expect(preview.locator('.embed[data-e2e-marker="kept"]')).toHaveCount(1);
  });

  test('recreates an embed when its URL changes', async ({ page }) => {
    const editor = page.locator('.editor textarea:not(.measurer)');
    const preview = page.locator('.editor .md');
    await editor.fill('Before\n<img src="/assets/default-thumbnail.png">\nafter');
    const embed = preview.locator('.embed');
    await expect(embed).toHaveCount(1);
    await expect(embed.locator('.image-expand')).toBeVisible();
    await embed.evaluate(el => el.setAttribute('data-e2e-marker', 'old'));

    await editor.fill('Before\n<img src="/assets/default-thumbnail.png?v=2">\nafter');

    await expect(preview.locator('[data-e2e-marker="old"]')).toHaveCount(0);
    await expect(preview.locator('.embed')).toHaveCount(1);
    await expect(preview.locator('.embed .image-expand')).toBeVisible();
    await expect(preview.locator('a[href*="default-thumbnail"]')).toHaveCount(0);
  });
});

test.describe.serial('Editor plugin UI preview', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-todolist', '#mod-guitartab', '#mod-chess');
  });

  test.beforeEach(async ({ page }) => {
    await page.goto('/?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.setItem('showPreview', 'true'));
  });

  test('previews a plugin ui instead of markdown', async ({ page }) => {
    await page.goto('/submit/text?tag=plugin/tab&debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.editor textarea:not(.measurer)');
    await editor.fill('[Verse]\n  Am\nG|-0---2---|\nD|-0---2---|');
    const preview = page.locator('.editor > .preview');
    await expect(preview.locator('.guitar-tab .tab-bar')).toHaveCount(1);
    await expect(preview.locator('.guitar-tab .tab-bar')).toContainText('Am');
    await expect(page.locator('.editor > .md')).toHaveCount(0);
  });

  test('edits the text from a built in plugin preview', async ({ page }) => {
    await page.goto('/submit/text?tag=plugin/todo&debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.editor textarea:not(.measurer)');
    await editor.fill('- [ ] buy milk');
    const preview = page.locator('.editor > .preview');
    await expect(preview.locator('.todo-list')).toContainText('buy milk');
    await preview.locator('.todo-list input[type=checkbox]').check();
    await expect(editor).toHaveValue('- [X] buy milk');
  });

  test('adds items from an empty todo preview', async ({ page }) => {
    await page.goto('/submit/text?tag=plugin/todo&debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.editor textarea:not(.measurer)');
    const add = page.locator('.editor > .preview .todo-list input[type=text]');
    await add.fill('milk');
    await add.press('Enter');
    await expect(editor).toHaveValue('- [ ] milk');
    await add.fill('eggs');
    await add.press('Enter');
    await expect(editor).toHaveValue('- [ ] milk\n- [ ] eggs');
    await expect(page.locator('.editor > .preview .todo-list')).toContainText('eggs');
  });

  test('fits a plugin ui preview beside the fullscreen editor', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.setItem('showFullscreenPreview', 'true');
      localStorage.setItem('editorStacked', 'false');
    });
    await page.goto('/submit/text?tag=plugin/todo&debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.editor textarea:not(.measurer)').fill('- [ ] buy milk');
    await page.locator('.editor .toolbar button[title="Fullscreen editor"]').click();
    const wrapper = page.locator('.editor.fullscreen > .text-wrapper');
    const preview = page.locator('.editor.fullscreen > .preview');
    await expect(preview.locator('.todo-list')).toContainText('buy milk');
    const viewport = page.viewportSize()!;
    const editorBox = (await wrapper.boundingBox())!;
    const previewBox = (await preview.boundingBox())!;
    expect(editorBox.x + editorBox.width).toBeLessThanOrEqual(viewport.width);
    expect(previewBox.x + previewBox.width).toBeLessThanOrEqual(editorBox.x);
    expect(previewBox.y + previewBox.height).toBeLessThanOrEqual(viewport.height);
  });

  test('closes fullscreen on back', async ({ page }) => {
    await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.editor textarea:not(.measurer)').fill('draft');
    await page.locator('.editor .toolbar button[title="Fullscreen editor"]').click();
    await expect(page.locator('.editor.fullscreen')).toBeVisible();
    const dialogs: string[] = [];
    page.on('dialog', dialog => {
      dialogs.push(dialog.message());
      return dialog.dismiss();
    });
    await page.goBack();
    await expect(page.locator('.editor.fullscreen')).toHaveCount(0);
    await expect(page).toHaveURL(/\/submit\/text/);
    await expect(page.locator('.editor textarea:not(.measurer)')).toHaveValue('draft');
    expect(dialogs).toEqual([]);
  });

  test('plays a move from the chess preview', async ({ page }) => {
    await page.goto('/submit/text?tag=plugin/chess&debug=ADMIN', { waitUntil: 'networkidle' });
    const editor = page.locator('.editor textarea:not(.measurer)');
    await editor.fill('e4');
    const tiles = page.locator('.editor > .preview .tile');
    await expect(tiles).toHaveCount(64);
    await tiles.nth(12).click();
    await tiles.nth(28).click();
    await expect(editor).toHaveValue('e4  \ne5');
  });
});
