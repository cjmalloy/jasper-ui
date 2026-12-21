import { expect, type Page } from '@playwright/test';
import { adminHeaders, debugJwt, localOrigin, mod, openSidebar, openTextSubmit, test } from './setup';

test.describe.serial('Thread Plugin', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page.close();
  });

  test('enable mods', async () => {
    await mod(page, '#mod-root', '[id="mod-plugin/thread"]', '[id="mod-plugin/delete"]');
  });

  test('keeps the top deleted after deleting a response', async () => {
    await page.goto('/?debug=MOD', { waitUntil: 'networkidle' });
    await openTextSubmit(page, '+user/debug');
    await page.locator('[name=title]').fill('Thread Top');
    await page.locator('button', { hasText: 'Submit' }).click({ force: true });
    const top = page.locator('.full-page.ref');
    await expect(top.locator('.link a')).toHaveText('Thread Top');
    const topUrl = await top.getAttribute('data-ref-url');
    expect(topUrl).toBeTruthy();

    const topUpdates: string[] = [];
    const topDestination = '/topic/ref/' + (localOrigin() || 'default') + '/' + encodeURIComponent(topUrl!);
    page.on('websocket', ws => ws.on('framereceived', frame => {
      if (String(frame.payload).includes('destination:' + topDestination + '\n')) topUpdates.push(String(frame.payload));
    }));
    await page.goto(`/ref/thread/e/${encodeURIComponent(topUrl!)}?debug=MOD`, { waitUntil: 'networkidle' });
    await page.locator('.thread textarea').first().fill('Thread Response');
    await page.locator('.comment-reply-submit').click();
    const response = page.locator('.ref-list .ref').filter({ hasText: 'Thread Response' });
    await expect(response).toBeVisible();

    await top.locator('.actions .fake-link', { hasText: 'delete' }).first().click();
    await top.locator('.actions .fake-link', { hasText: 'yes' }).first().click();
    await expect(top).toHaveClass(/\bplugin_delete\b/);
    await expect(top.locator('.link a')).not.toHaveText('Thread Top');
    await expect.poll(() => topUpdates.length).toBeGreaterThan(0);
    const updatesBefore = topUpdates.length;

    await response.locator('.actions .fake-link', { hasText: 'delete' }).first().click();
    await response.locator('.actions .fake-link', { hasText: 'yes' }).first().click();
    // Deleting the response updates the metadata of the deleted top over the websocket
    await expect.poll(() => topUpdates.length).toBeGreaterThan(updatesBefore);
    await expect(top).toHaveClass(/\bplugin_delete\b/);
    await expect(top.locator('.link a')).not.toHaveText('Thread Top');
  });

  test('streams new responses over the websocket', async ({ browser }) => {
    await page.goto('/?debug=MOD', { waitUntil: 'networkidle' });
    await openTextSubmit(page, '+user/debug');
    await page.locator('[name=title]').fill('Streaming Thread');
    await page.locator('button', { hasText: 'Submit' }).click({ force: true });
    const top = page.locator('.full-page.ref');
    await expect(top.locator('.link a')).toHaveText('Streaming Thread');
    const topUrl = await top.getAttribute('data-ref-url');
    expect(topUrl).toBeTruthy();
    const threadUrl = `/ref/thread/e/${encodeURIComponent(topUrl!)}?debug=MOD`;

    const watcher = await browser.newPage();
    const subscribed = watcher.waitForEvent('websocket').then(ws => ws.waitForEvent('framesent', {
      predicate: frame => String(frame.payload).includes('/topic/response/'),
    }));
    await watcher.goto(threadUrl, { waitUntil: 'networkidle' });
    await subscribed;

    await page.goto(threadUrl, { waitUntil: 'networkidle' });
    await page.locator('.thread textarea').first().fill('First Streamed');
    await page.locator('.comment-reply-submit').click();
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'First Streamed' })).toBeVisible();
    await expect(watcher.locator('.ref-list .ref').filter({ hasText: 'First Streamed' })).toBeVisible();

    await page.locator('.thread textarea').first().fill('Second Streamed');
    await page.locator('.comment-reply-submit').click();
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Second Streamed' })).toBeVisible();
    await expect(watcher.locator('.ref-list .ref').filter({ hasText: 'Second Streamed' })).toBeVisible();
    await watcher.close();
  });

  test('streams edits to a placeholder response', async ({ request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-placeholder-top-' + Date.now();
    const replyUrl = 'comment:thread-placeholder-reply-' + Date.now();
    let res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Placeholder Thread', tags: ['public', 'plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();

    await page.goto(`/ref/thread/e/${encodeURIComponent(topUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: replyUrl, comment: 'Responding...', sources: [topUrl], tags: ['public', 'plugin/thread', '+plugin/placeholder'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const reply = page.locator('.ref-list .ref').filter({ hasText: 'Responding...' });
    await expect(reply).toBeVisible();

    // Responders such as the AI fill in the placeholder later, so this is an edit rather than a new response
    await page.waitForTimeout(1_500);
    res = await request.get(`${api}/ref`, { headers: await headers(), params: { url: replyUrl, origin: localOrigin() } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const { url, origin, sources, modified } = await res.json();
    res = await request.put(`${api}/ref`, { headers: await headers(), data: {
      url, origin, sources, modified, comment: 'Streamed Answer', tags: ['public', 'plugin/thread'],
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Streamed Answer' })).toBeVisible();
    await expect(reply).toHaveCount(0);
  });

  test('keeps the page when new responses fill it', async ({ request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-full-top-' + Date.now();
    const respond = async (i: number) => {
      const res = await request.post(`${api}/ref`, { headers: await headers(), data: {
        url: `comment:thread-full-reply-${i}-${Date.now()}`, comment: `Full Reply ${i}`, sources: [topUrl], tags: ['public', 'plugin/thread'], origin: localOrigin(),
      } });
      expect(res.ok(), await res.text()).toBeTruthy();
    };
    const res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Full Thread', tags: ['public', 'plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    for (let i = 1; i <= 23; i++) await respond(i);

    const subscribed = page.waitForEvent('websocket').then(ws => ws.waitForEvent('framesent', {
      predicate: frame => String(frame.payload).includes('/topic/response/'),
    }));
    await page.goto(`/ref/thread/e/${encodeURIComponent(topUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    await subscribed;
    const rows = page.locator('.ref-list .ref');
    await expect(rows).toHaveCount(23);
    const first = await rows.first().elementHandle();

    // The 25th response would start a new page, but the open page keeps streaming instead of reloading
    await respond(24);
    await expect(rows.filter({ hasText: 'Full Reply 24' })).toBeVisible();
    await respond(25);
    await expect(rows.filter({ hasText: 'Full Reply 25' })).toBeVisible();
    await expect(rows).toHaveCount(25);
    expect(await first!.evaluate(el => el.isConnected)).toBe(true);
    await expect(rows.first()).toContainText('Full Reply 1');
  });

  test('keeps the top markdown when the top is retagged', async ({ request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-retag-top-' + Date.now();
    let res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Retag Thread', comment: 'Top Markdown', tags: ['public', 'plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();

    const subscribed = page.waitForEvent('websocket').then(ws => ws.waitForEvent('framesent', {
      predicate: frame => String(frame.payload).includes('/topic/ref/'),
    }));
    await page.goto(`/ref/thread/e/${encodeURIComponent(topUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    await subscribed;
    const top = page.locator('.full-page.ref');
    const md = top.locator('.md p', { hasText: 'Top Markdown' });
    await expect(md).toBeVisible();
    const paragraph = await md.elementHandle();

    // Tags that don't affect rendering must not re-render the markdown, which would reload embedded images
    res = await request.post(`${api}/tags`, { headers: await headers(), params: { url: topUrl, tag: 'retagged', origin: localOrigin() } });
    expect(res.ok(), await res.text()).toBeTruthy();
    await expect(top.locator('.info .tag', { hasText: 'retagged' })).toBeVisible();
    expect(await paragraph!.evaluate(el => el.isConnected)).toBe(true);
  });

  test('shows the parent placeholder when the parent is not accessible', async ({ request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-hidden-top-' + Date.now();
    const replyUrl = 'comment:thread-hidden-reply-' + Date.now();
    let res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Hidden Thread', tags: ['plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: replyUrl, comment: 'Public Reply', sources: [topUrl], tags: ['public', 'plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();

    await page.goto(`/ref/e/${encodeURIComponent(replyUrl)}?debug=USER&tag=alice`, { waitUntil: 'networkidle' });
    const placeholder = page.locator('.parent-placeholder.unavailable');
    await expect(placeholder).toBeVisible();
    await expect(placeholder.locator('.link a')).toHaveText(topUrl);
    await expect(placeholder.locator('.info')).toContainText('no access');
    await expect(page.locator('.parent-link', { hasText: 'full thread' })).toBeVisible();

    await page.goto(`/ref/e/${encodeURIComponent(replyUrl)}?debug=ADMIN`, { waitUntil: 'networkidle' });
    await expect(page.locator('.ref.parent-ref:not(.parent-placeholder) .link a')).toHaveText('Hidden Thread');
    await expect(page.locator('.parent-placeholder')).toHaveCount(0);
  });

  test('does not draw a non-thread top like a thread', async ({ request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-plain-top-' + Date.now();
    const replyUrl = 'comment:thread-plain-reply-' + Date.now();
    let res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Plain Top', tags: ['public'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: replyUrl, comment: 'Thread Reply', sources: [topUrl], tags: ['public', 'plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();

    await page.goto(`/ref/thread/e/${encodeURIComponent(topUrl)}?debug=ADMIN`, { waitUntil: 'networkidle' });
    const top = page.locator('.full-page.ref');
    await expect(top.locator('.link a')).toHaveText('Plain Top');
    await expect(top).not.toHaveClass(/\bthread\b/);
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Thread Reply' })).toBeVisible();

    await page.goto(`/ref/thread/e/${encodeURIComponent(replyUrl)}?debug=ADMIN`, { waitUntil: 'networkidle' });
    const parent = page.locator('.ref.parent-ref:not(.parent-placeholder)');
    await expect(parent.locator('.link a')).toHaveText('Plain Top');
    await expect(parent).not.toHaveClass(/\bthread\b/);
    await expect(top).toHaveClass(/\bthread\b/);
  });

  test('marks streamed edits read', async ({ browser, request }) => {
    await mod(page, '#mod-root', '#mod-user', '#mod-mailbox', '[id="mod-plugin/thread"]', '[id="mod-plugin/delete"]');
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + debugJwt('bob', 'ROLE_MOD'), 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-read-top-' + Date.now();
    const replyUrl = 'comment:thread-read-reply-' + Date.now();
    let res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Read Thread', tags: ['public', 'plugin/thread', '+user/bob'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();

    const reader = await browser.newPage();
    const subscribed = reader.waitForEvent('websocket').then(ws => ws.waitForEvent('framesent', {
      predicate: frame => String(frame.payload).includes('/topic/response/'),
    }));
    await reader.goto(`/ref/thread/e/${encodeURIComponent(topUrl)}?debug=USER&tag=alice`, { waitUntil: 'networkidle' });
    await subscribed;
    res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: replyUrl, comment: 'Thinking...', sources: [topUrl], tags: ['public', 'plugin/thread', '+user/bob', '+plugin/placeholder', 'plugin/inbox/user/alice'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    await expect(reader.locator('.ref-list .ref').filter({ hasText: 'Thinking...' })).toBeVisible();

    // Filling in the placeholder is an edit, which must also be marked read while viewing the thread
    await reader.waitForTimeout(1_500);
    res = await request.get(`${api}/ref`, { headers: await headers(), params: { url: replyUrl, origin: localOrigin() } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const { url, origin, sources, modified } = await res.json();
    const cleared = reader.waitForResponse(resp => resp.url().includes('/api/v1/ref?') && resp.request().method() === 'PATCH' && resp.ok());
    res = await request.put(`${api}/ref`, { headers: await headers(), data: {
      url, origin, sources, modified, comment: 'Read Answer', tags: ['public', 'plugin/thread', '+user/bob', 'plugin/inbox/user/alice'],
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    await expect(reader.locator('.ref-list .ref').filter({ hasText: 'Read Answer' })).toBeVisible();
    await cleared;
    await reader.reload({ waitUntil: 'networkidle' });
    await expect(reader.locator('.settings .author')).toHaveText('alice');
    await expect(reader.locator('.settings .notification')).toHaveCount(0);
    await reader.close();
  });

  test('queries responses from the sidebar', async ({ request }) => {
    const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
    const headers = async () => {
      await request.get(`${api}/plugin/page`);
      const { cookies } = await request.storageState();
      const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
      return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
    };
    const topUrl = 'comment:thread-query-top-' + Date.now();
    let res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: topUrl, title: 'Query Top', tags: ['public'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: 'comment:thread-query-reply-' + Date.now(), comment: 'Threaded Reply', sources: [topUrl], tags: ['public', 'plugin/thread'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();
    res = await request.post(`${api}/ref`, { headers: await headers(), data: {
      url: 'comment:thread-query-plain-' + Date.now(), comment: 'Plain Reply', sources: [topUrl], tags: ['public'], origin: localOrigin(),
    } });
    expect(res.ok(), await res.text()).toBeTruthy();

    const query = page.locator('.responses-query');
    await page.goto(`/ref/e/${encodeURIComponent(topUrl)}/responses?debug=ADMIN`, { waitUntil: 'networkidle' });
    await openSidebar(page);
    await query.locator('.query-edit-button').click();
    await expect(query.locator('.query-editor')).toHaveValue('@*');
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Plain Reply' })).toBeVisible();
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Threaded Reply' })).toBeVisible();

    await page.goto(`/ref/e/${encodeURIComponent(topUrl)}/thread?debug=ADMIN`, { waitUntil: 'networkidle' });
    await openSidebar(page);
    await query.locator('.query-edit-button').click();
    await expect(query.locator('.query-editor')).toHaveValue('plugin/thread');
    await query.locator('.query-search-button').click();
    await expect(page).toHaveURL(/\/ref\/responses\/.*[?&]query=plugin\/thread/);
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Threaded Reply' })).toBeVisible();
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Plain Reply' })).toHaveCount(0);

    await query.locator('.query-edit-button').click();
    await query.locator('.query-editor').fill('@*');
    await query.locator('.query-editor').press('Enter');
    await expect(page).not.toHaveURL(/query=/);
    await expect(page.locator('.ref-list .ref').filter({ hasText: 'Plain Reply' })).toBeVisible();
  });
});
