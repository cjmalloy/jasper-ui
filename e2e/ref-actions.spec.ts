import { expect, type Page } from '@playwright/test';
import { adminHeaders, localOrigin, mod, openTextSubmit, test } from './setup';

test.describe.serial('Ref Actions', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page.close();
  });

  test('clear mods', async () => {
    await mod(page, '#mod-root', '#mod-error');
  });

  test('creates a ref', async () => {
    // Clean up any existing ref from a previous failed run/retry
    // Text refs get auto-generated URLs, so search by title and delete
    await page.goto('/tag/@*?search=Title&debug=ADMIN');
    for (let i = 0; i < 5; i++) {
      const ref = page.locator('.ref-list .ref .actions .fake-link', { hasText: 'delete' }).first();
      if (!(await ref.isVisible({ timeout: 2_000 }).catch(() => false))) break;
      await ref.click();
      await page.locator('.ref-list .ref .actions .fake-link', { hasText: 'yes' }).first().click();
      await page.waitForTimeout(500);
      await page.reload();
    }
    await page.goto('/?debug=MOD');
    await openTextSubmit(page, '+user/debug');
    await page.locator('[name=title]').fill('Title');
    await page.getByText('show advanced').click();
    await page.locator('[name=published]').fill('2020-01-01T00:00');
    await page.locator('[name=published]').blur();
    await page.locator('button', { hasText: 'Submit' }).click({ force: true });
    await expect(page.locator('.full-page.ref .link a')).toHaveText('Title');
  });

  test('edits comments field', async () => {
    await page.locator('.full-page.ref .actions .fake-link', { hasText: 'edit' }).first().click();
    await page.locator('button', { hasText: '+ Add abstract' }).click();
    await page.locator('.full-page.ref .editor textarea').fill('Comment field');
    await page.locator('button', { hasText: 'save' }).click();
    await expect(page.locator('.full-page.ref')).toContainText('Comment field');
    await page.locator('.full-page.ref .toggle-x').click();
    await expect(page.locator('.full-page.ref')).not.toContainText('Comment field');
  });

  test('creates reply', async () => {
    await page.locator('.full-page.ref .actions .fake-link', { hasText: 'reply' }).first().click();
    await page.locator('.full-page.ref .comment-reply textarea').fill('Reply');
    const replyPromise = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
    await page.locator('.full-page.ref button', { hasText: 'reply' }).click();
    await replyPromise;
    await page.locator('.full-page.ref .actions a', { hasText: '1 citation' }).first().click();
    await page.locator('.ref-list-item.ref .actions a', { hasText: 'permalink' }).first().click();
    await expect(page.locator('.full-page.ref .link a')).toHaveText('Reply');
  });

  test('shows parent', async () => {
    await page.locator('.full-page.ref .actions a', { hasText: 'parent' }).first().click();
    await expect(page.locator('.full-page.ref .link a')).toHaveText('Title');
    await expect(page).toHaveTitle(/Title/);
  });

  test('adds tag inline', async () => {
    await page.locator('.full-page.ref .actions .fake-link', { hasText: 'tag' }).first().click();
    await page.locator('.inline-tagging input').fill('cool');
    await page.locator('.inline-tagging input').press('Enter');
    await expect(page.locator('.full-page.ref .tag:not(.user)', { hasText: 'cool' })).toBeVisible();
  });

  test('shows responses', async () => {
    await page.locator('.full-page.ref .actions a', { hasText: '1 citation' }).first().click();
    await expect(page.locator('.full-page.ref .link a')).toHaveText('Title');
    await expect(page).toHaveTitle(/Responses: Title/);
    await expect(page.locator('.ref-list .ref .link a', { hasText: 'Reply' })).toBeVisible();
  });

  test('should delete reply', async () => {
    await page.locator('.ref-list .ref .actions .fake-link', { hasText: 'delete' }).first().click();
    await page.locator('.ref-list .ref .actions .fake-link', { hasText: 'yes' }).first().click();
    await page.locator('.ref-list .ref .actions a', { hasText: 'parent' }).first().click();
    await expect(page.locator('.full-page.ref .link a')).toHaveText('Title');
  });

  test('shows retry after a websocket error update in a thread', async ({ browser }) => {
    const refUrl = await page.locator('.full-page.ref').getAttribute('data-ref-url');
    expect(refUrl).toBeTruthy();
    const origin = new URL(page.url()).origin;
    await page.goto(`${origin}/ref/thread/e/${encodeURIComponent(refUrl!)}?debug=MOD`, { waitUntil: 'networkidle' });

    const updaterContext = await browser.newContext();
    const updater = await updaterContext.newPage();
    try {
      await updater.goto(`${origin}/ref/e/${encodeURIComponent(refUrl!)}?debug=ADMIN`, { waitUntil: 'networkidle' });
      await updater.locator('.full-page.ref .actions .fake-link', { hasText: 'edit' }).first().click();
      const tagList = updater.locator('.full-page.ref .form-group').filter({
        has: updater.getByRole('button', { name: '+ Add another tag' }),
      }).first();
      await tagList.getByRole('button', { name: '+ Add another tag' }).click();
      await tagList.locator('input').last().fill('+plugin/error');
      const refUpdate = updater.waitForResponse(response =>
        response.url().includes('/api/v1/ref')
        && response.request().method() === 'PUT'
        && response.ok());
      await updater.locator('.full-page.ref form.form button', { hasText: 'save' }).click();
      await refUpdate;

      await expect(page.locator('.full-page.ref .info .icon', { hasText: '⚠️' })).toBeVisible();
      const retry = page.locator('.full-page.ref .actions').getByText('retry', { exact: true });
      await expect(retry).toBeVisible();
      const retryUpdate = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/api/v1/tags')
          && response.request().method() === 'DELETE'
          && url.searchParams.get('tag') === '+plugin/error'
          && response.ok();
      });
      await retry.click();
      await retryUpdate;
      await expect(page.locator('.full-page.ref .info .icon', { hasText: '⚠️' })).toHaveCount(0);
    } finally {
      await updaterContext.close();
    }
  });

  test('keeps editing after a websocket update', async ({ browser }) => {
    const refUrl = await page.locator('.full-page.ref').getAttribute('data-ref-url');
    expect(refUrl).toBeTruthy();
    const origin = new URL(page.url()).origin;
    await page.goto(`${origin}/ref/e/${encodeURIComponent(refUrl!)}?debug=MOD`, { waitUntil: 'networkidle' });
    await page.locator('.full-page.ref .actions .fake-link', { hasText: 'edit' }).first().click();
    await page.locator('.full-page.ref [name=title]').fill('Edited Title');

    const updaterContext = await browser.newContext();
    const updater = await updaterContext.newPage();
    try {
      await updater.goto(`${origin}/ref/e/${encodeURIComponent(refUrl!)}?debug=ADMIN`, { waitUntil: 'networkidle' });
      const tagUpdate = updater.waitForResponse(response =>
        response.url().includes('/api/v1/tags')
        && response.ok());
      await updater.locator('.full-page.ref .actions .fake-link', { hasText: 'tag' }).first().click();
      await updater.locator('.inline-tagging input').fill('websocket');
      await updater.locator('.inline-tagging input').press('Enter');
      await tagUpdate;
    } finally {
      await updaterContext.close();
    }

    await expect(page.locator('.full-page.ref .info .remote-edits')).toBeVisible();
    await expect(page.locator('.full-page.ref [name=title]')).toHaveValue('Edited Title');

    await page.locator('.full-page.ref .actions .fake-link', { hasText: 'edit' }).first().click();
    await expect(page.locator('.full-page.ref [name=title]')).toHaveCount(0);
    await expect(page.locator('.full-page.ref .actions .fake-link', { hasText: '*edit*' })).toBeVisible();
    await expect(page.locator('.full-page.ref .info .remote-edits')).toBeVisible();

    await page.locator('.full-page.ref .actions .fake-link', { hasText: '*edit*' }).click();
    await expect(page.locator('.full-page.ref [name=title]')).toHaveValue('Edited Title');

    await page.locator('.full-page.ref form.form button', { hasText: 'cancel' }).click();
    await expect(page.locator('.full-page.ref .link a')).toHaveText('Title');
    await expect(page.locator('.full-page.ref .info .remote-edits')).toHaveCount(0);
    await expect(page.locator('.full-page.ref .tag', { hasText: 'websocket' })).toBeVisible();
    await expect(page.locator('.full-page.ref .actions .fake-link', { hasText: '*edit*' })).toHaveCount(0);
    await page.locator('.full-page.ref .actions .fake-link', { hasText: 'edit' }).first().click();
    await expect(page.locator('.full-page.ref [name=title]')).toHaveValue('Title');
    await page.locator('.full-page.ref form.form button', { hasText: 'cancel' }).click();
  });

  test('keeps the actions row collapsed and on one line on mobile', async ({ browser }) => {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 800 } });
    try {
      await mobile.goto('/tag/@*?search=Title&debug=MOD', { waitUntil: 'networkidle' });
      const ref = mobile.locator('.ref-list .ref').filter({ has: mobile.locator('.link a', { hasText: /^Title$/ }) }).first();
      const actions = ref.locator(':scope > .actions');
      const height = () => actions.evaluate(e => e.getBoundingClientRect().height);
      await expect.poll(height).toBe(0);
      await ref.locator('.actions-toggle').click();
      await expect(actions).toHaveClass(/\bexpanded\b/);
      await actions.evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)));
      const rowHeight = await height();
      expect(rowHeight).toBeGreaterThan(0);
      await actions.locator('.fake-link', { hasText: /^tag$/ }).first().click();
      await expect(actions.locator('.inline-tagging input')).toBeVisible();
      const tops = await actions.locator(':scope > *').evaluateAll(es => es
        .map(e => e.getBoundingClientRect())
        .filter(r => r.height > 0)
        .map(r => Math.round(r.top)));
      expect(new Set(tops).size).toBe(1);
      expect(await height()).toBe(rowHeight);
    } finally {
      await mobile.close();
    }
  });

  test('fits the edit form and markdown link toggles in a ref list on mobile', async ({ browser, request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    await request.get(`${api}/plugin/page`);
    const xsrf = (await request.storageState()).cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    const title = 'Mobile Layout ' + Date.now();
    const created = await request.post(`${api}/ref`, {
      headers: { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf },
      data: {
        url: 'comment:' + title.replace(/ /g, '-'),
        title,
        comment: 'See [an internal link](/ref/comment:mobile-layout-target) inline.',
        tags: ['public'],
        origin: localOrigin(),
      },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    const mobile = await browser.newPage({ viewport: { width: 320, height: 800 } });
    try {
      await mobile.goto(`/tag/@*?search=${encodeURIComponent(title)}&debug=ADMIN`, { waitUntil: 'networkidle' });
      const ref = mobile.locator('.ref-list .ref').filter({ has: mobile.locator('.link a', { hasText: title }) }).first();
      const right = (e: Element) => e.getBoundingClientRect().right;
      const left = (e: Element) => e.getBoundingClientRect().left;

      await ref.locator(':scope > button.toggle').click();
      const toggle = ref.locator('.md .toggle.toggle-embed');
      await expect(toggle).toBeVisible();
      const link = ref.locator('.md a', { hasText: 'an internal link' });
      expect(await toggle.evaluate(left)).toBeGreaterThanOrEqual(await link.evaluate(right));

      await ref.locator('.actions-toggle').click();
      await ref.locator(':scope > .actions .fake-link', { hasText: /^edit$/ }).click();
      const form = ref.locator(':scope > form.form');
      await expect(form).toBeVisible();
      expect(await form.evaluate(right)).toBeLessThanOrEqual(await ref.evaluate(right));
    } finally {
      await mobile.close();
    }
  });

  test.describe('New Comments/Threads/Replies Indicators', () => {
    test('should clear localStorage for clean test', async () => {
      await page.evaluate(() => localStorage.clear());
    });

    test('should create a ref with comments enabled', async () => {
      // Clean up any existing ref from a previous failed run/retry
      await page.goto('/tag/@*?search=Test+Ref+for+New+Indicators&debug=ADMIN');
      for (let i = 0; i < 5; i++) {
        const ref = page.locator('.ref-list .ref .actions .fake-link', { hasText: 'delete' }).first();
        if (!(await ref.isVisible({ timeout: 2_000 }).catch(() => false))) break;
        await ref.click();
        await page.locator('.ref-list .ref .actions .fake-link', { hasText: 'yes' }).first().click();
        await page.waitForTimeout(500);
        await page.reload();
      }
      await page.goto('/?debug=MOD');
      await openTextSubmit(page, '+user/debug');
      await page.locator('[name=title]').fill('Test Ref for New Indicators');
      await page.getByText('show advanced').click();
      await page.locator('[name=published]').fill('2020-02-01T00:00');
      await page.locator('[name=published]').blur();
      await page.locator('button', { hasText: 'Submit' }).click({ force: true });
      await expect(page.locator('.full-page.ref .link a')).toHaveText('Test Ref for New Indicators');
    });

    test('should show "(1 new)" when first comment is added', async () => {
      // Add a comment with API intercept
      const createCommentPromise = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
      await page.locator('.full-page.ref .actions .fake-link', { hasText: 'reply' }).first().click();
      await page.locator('.full-page.ref .comment-reply textarea').fill('First comment');
      await page.locator('.full-page.ref button', { hasText: 'reply' }).click();

      // Wait for comment to be created
      await createCommentPromise;
      await page.waitForTimeout(1000); // Additional wait for metadata to update

      // View the comment page to mark the first comment as seen
      await page.locator('.full-page.ref .actions a', { hasText: 'citation' }).first().click();
      await page.waitForTimeout(1000);

      // Navigate back to the ref using the "view" tab
      await page.locator('.tabs a', { hasText: 'view' }).first().click();
      await page.waitForTimeout(500);

      // Add another comment with API intercept
      const createComment2Promise = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
      await page.locator('.full-page.ref .actions .fake-link', { hasText: 'reply' }).first().click();
      await page.locator('.full-page.ref .comment-reply textarea').fill('Second comment');
      await page.locator('.full-page.ref button', { hasText: 'reply' }).click();
      await createComment2Promise;
      await page.waitForTimeout(1000);

      // Navigate away to home and then find the ref to check indicators
      await page.goto('/?debug=MOD');
      await page.waitForTimeout(1000);

      // Try to find and click on the ref we created
      await page.getByText('Test Ref for New Indicators').click();
      await page.waitForTimeout(500);

      // Check for citation count (should show "(1 new)" for the second comment)
      await expect(page.locator('.full-page.ref .actions')).toContainText('citation');
      await expect(page.locator('.full-page.ref .actions')).toContainText('(1 new)');
    });

    test('should clear "(X new)" after viewing comments', async () => {
      // Click on citation link to view them
      await page.locator('.full-page.ref .actions a', { hasText: 'citation' }).first().click();

      // Wait for page to load
      await page.waitForTimeout(1000);

      // Navigate away and back
      await page.goto('/?debug=MOD');
      await page.waitForTimeout(1000);
      await page.getByText('Test Ref for New Indicators').click();
      await page.waitForTimeout(500);

      // Check that "(X new)" is gone
      await expect(page.locator('.full-page.ref .actions')).toContainText('citation');
      await expect(page.locator('.full-page.ref .actions')).not.toContainText('new');
    });

    test('should show "(2 new)" when two more comments are added', async () => {
      // We're already on the ref page, add third comment with API intercept
      const createComment3Promise = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
      await page.locator('.full-page.ref .actions .fake-link', { hasText: 'reply' }).first().click();
      await page.locator('.full-page.ref .comment-reply textarea').fill('Third comment');
      await page.locator('.full-page.ref button', { hasText: 'reply' }).click();
      await createComment3Promise;
      await page.waitForTimeout(1000);

      // Add fourth comment with API intercept
      const createComment4Promise = page.waitForResponse(resp => resp.url().includes('/api/v1/ref') && resp.request().method() === 'POST');
      await page.locator('.full-page.ref .actions .fake-link', { hasText: 'reply' }).first().click();
      await page.locator('.full-page.ref .comment-reply textarea').fill('Fourth comment');
      await page.locator('.full-page.ref button', { hasText: 'reply' }).click();
      await createComment4Promise;
      await page.waitForTimeout(1000);

      // Navigate away and back
      await page.goto('/?debug=MOD');
      await page.waitForTimeout(1000);
      await page.getByText('Test Ref for New Indicators').click();
      await page.waitForTimeout(500);

      // Check for "(2 new)" indicator (4 total - 2 previously seen)
      await expect(page.locator('.full-page.ref .actions')).toContainText('citation');
      await expect(page.locator('.full-page.ref .actions')).toContainText('(2 new)');
    });

    test('should persist "(X new)" across page reloads', async () => {
      // Reload the page
      await page.reload();
      await page.waitForTimeout(1000);

      // Check that "(2 new)" is still there
      await expect(page.locator('.full-page.ref .actions')).toContainText('citation');
      await expect(page.locator('.full-page.ref .actions')).toContainText('(2 new)');
    });

    test('should reset counter when navigating to citations page', async () => {
      // Click on citations to view them
      await page.locator('.full-page.ref .actions a', { hasText: 'citation' }).first().click();

      // Wait for page to load and navigate away
      await page.waitForTimeout(1000);
      await page.goto('/?debug=MOD');
      await page.waitForTimeout(1000);
      await page.getByText('Test Ref for New Indicators').click();
      await page.waitForTimeout(500);

      // Verify "(X new)" is cleared
      await expect(page.locator('.full-page.ref .actions')).toContainText('citation');
      await expect(page.locator('.full-page.ref .actions')).not.toContainText('new');
    });
  });
});

test('comments page without comments stops loading', async ({ page }) => {
  await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
  await page.locator('[name=title]').fill('No Comments Yet');
  await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
  const top = page.locator('.full-page.ref');
  await expect(top.locator('.link a')).toHaveText('No Comments Yet');
  const url = await top.getAttribute('data-ref-url');

  const loaded = page.waitForResponse(res => res.url().includes('/api/v1/ref/page') && res.url().includes('responses='));
  await page.goto(`/ref/e/${encodeURIComponent(url!)}/comments?debug=ADMIN`);
  await loaded;
  await expect(page.locator('.comment-reply')).toBeVisible();
  await expect(page.locator('.loading-dots')).toHaveCount(0);

  await page.locator('.comment-reply textarea').fill('First reply');
  const published = page.waitForResponse(res => res.url().includes('/api/v1/ref') && res.request().method() === 'POST');
  await page.locator('.comment-reply-submit').click();
  await published;
  await expect(page.locator('.comment', { hasText: 'First reply' })).toBeVisible();
});

test('hotkey reveals the Responses tab for internal replies', async ({ page }) => {
  await page.goto('/submit/text?debug=ADMIN', { waitUntil: 'networkidle' });
  await page.locator('[name=title]').fill('Hidden Responses');
  await page.locator('button[type=submit]', { hasText: 'Submit' }).click();
  const top = page.locator('.full-page.ref');
  await expect(top.locator('.link a')).toHaveText('Hidden Responses');
  const url = await top.getAttribute('data-ref-url');

  await page.goto(`/ref/e/${encodeURIComponent(url!)}/comments?debug=ADMIN`);
  await page.locator('.comment-reply textarea').fill('Internal reply');
  const published = page.waitForResponse(res => res.url().includes('/api/v1/ref') && res.request().method() === 'POST');
  await page.locator('.comment-reply-submit').click();
  await published;
  await expect(page.locator('.comment', { hasText: 'Internal reply' })).toBeVisible();

  const responses = page.locator('.tabs a[title="Responses"]');
  await expect(responses).toHaveCount(0);
  await page.keyboard.down('ControlOrMeta');
  await expect(page.locator('.tabs > a').last()).toHaveText('responses');
  // Clicking while the hotkey is held opens a new tab, a fresh load without ?debug=ADMIN
  await page.context().route('**/api/v1/**', route => route.continue({
    headers: { authorization: 'Bearer ' + adminHeaders.jwt, ...route.request().headers() },
  }));
  const popup = page.context().waitForEvent('page');
  await responses.click();
  await page.keyboard.up('ControlOrMeta');
  await expect(responses).toHaveCount(0);

  const tab = await popup;
  await tab.waitForURL(/\/ref\/responses\//);
  expect(new URL(tab.url()).searchParams.get('filter')).toBe('query/internal');
  await expect(tab.locator('.tabs a[title="Responses"]')).toHaveClass(/current-tab/);
  await expect(tab.locator('.ref-list .ref', { hasText: 'Internal reply' })).toBeVisible();
  await tab.close();
});
