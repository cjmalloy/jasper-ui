import { expect } from '@playwright/test';
import { deleteRef, mod, openSidebar, test } from './setup';

// Show classic scrollbars so they take up layout space like on desktop
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test.describe.serial('PiP Plugin', () => {
  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-root', '[id="mod-plugin/pip"]');
  });

  test('scrolls only vertically', async ({ page }) => {
    await deleteRef(page, 'https://jasperkm.info/pip');
    await page.goto('/?debug=ADMIN');
    await openSidebar(page);
    await page.locator('.sidebar .submit-button', { hasText: 'Submit' }).first().click();
    await page.locator('#url').fill('https://jasperkm.info/pip');
    await page.getByText('Next').click();
    await page.locator('[name=title]').fill('PiP');
    await page.getByText('+ Add abstract').click();
    const text = 'Lorem ipsum dolor sit amet. '.repeat(200);
    await page.locator('textarea').first().fill(text + '\n\n```\n' + 'code '.repeat(400) + '\n```\n\n' + text);
    await page.locator('button', { hasText: 'Submit' }).click();
    await expect(page.locator('.full-page.ref .link a')).toHaveText('PiP');

    await page.goto('/tag/public?debug=ADMIN', { waitUntil: 'networkidle' });
    await page.locator('.ref', { hasText: 'PiP' }).locator('.toggle').first().click({ button: 'right' });
    await expect.poll(() => page.evaluate(() => !!(window as any).documentPictureInPicture.window?.document.querySelector('.md pre'))).toBe(true);
    const body = await page.evaluate(() => {
      const b = (window as any).documentPictureInPicture.window.document.body as HTMLElement;
      return { scrollHeight: b.scrollHeight, clientHeight: b.clientHeight, innerHeight: b.ownerDocument.defaultView!.innerHeight };
    });
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    // No horizontal scrollbar taking up height
    expect(body.clientHeight).toBe(body.innerHeight);
  });
});
