import { type APIRequestContext, expect } from '@playwright/test';
import JSZip from 'jszip';
import { adminHeaders, isolatedOrigin, test } from './setup';

test.describe.serial('Ref page origin', () => {
  test.setTimeout(120_000);
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const runId = Date.now().toString(36);
  let origin = '';
  let remote = '';
  const backupId = `reforigin-${runId}`;
  const url = `comment:ref-origin-${runId}`;
  const refPage = `/ref/e/${encodeURIComponent(url)}`;

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  /**
   * Remote origins cannot be written directly, so restore a Ref from a backup into the remote origin.
   */
  async function restoreRemote(request: APIRequestContext, id: string, ref: Record<string, unknown>) {
    const zip = new JSZip();
    zip.file('ref.json', JSON.stringify([{ ...ref, origin: remote }]));
    const upload = await request.post(`${api}/backup/upload/${id}.zip`, {
      headers: { ...await headers(request), 'Content-Type': 'application/octet-stream' },
      params: { origin: remote },
      data: await zip.generateAsync({ type: 'nodebuffer' }),
    });
    expect(upload.ok()).toBeTruthy();
    const restore = await request.post(`${api}/backup/restore/${id}`, {
      headers: await headers(request),
      params: { origin: remote },
      data: { ref: true },
    });
    expect(restore.ok()).toBeTruthy();
  }

  test.beforeAll(({}, info) => {
    origin = isolatedOrigin(info);
    remote = origin + '.reforigin';
  });

  test('setup obsolete local version', async ({ request }) => {
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: { url, origin, title: 'Origin Test', comment: 'local version', tags: ['public'] },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    await restoreRemote(request, backupId, {
      url,
      title: 'Origin Test',
      comment: 'remote version',
      tags: ['public'],
      modified: new Date(Date.now() + 1000).toISOString(),
    });
    // The local version is marked obsolete when metadata is backfilled
    await expect.poll(async () => (await request.get(`${api}/ref/count`, {
      headers: await headers(request),
      params: { url, obsolete: true },
    })).text(), { timeout: 100_000 }).toBe('1');
  });

  test('loads the obsolete local version for the local origin', async ({ page }) => {
    await page.goto(`${refPage}?debug=USER&origin=${encodeURIComponent(origin)}`, { waitUntil: 'networkidle' });
    await expect(page.locator('.full-page.ref')).toContainText('local version');
    await expect(page.locator('.full-page.ref')).not.toContainText('remote version');
  });

  test('loads the remote version for a remote origin', async ({ page }) => {
    await page.goto(`${refPage}?debug=USER&origin=${encodeURIComponent(remote)}`, { waitUntil: 'networkidle' });
    await expect(page.locator('.full-page.ref')).toContainText('remote version');
  });

  test('loads the newest version without an origin', async ({ page }) => {
    await page.goto(`${refPage}?debug=USER`, { waitUntil: 'networkidle' });
    await expect(page.locator('.full-page.ref')).toContainText('remote version');
  });

  test('parent link of an obsolete repost opens the reposted Ref', async ({ page, request }) => {
    const source = `comment:ref-origin-source-${runId}`;
    const repost = `internal:ref-origin-repost-${runId}`;
    const created = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: { url: source, origin, title: 'Repost Source', tags: ['public'] },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    await restoreRemote(request, `${backupId}-repost`, {
      url: repost,
      sources: [source],
      tags: ['public', 'plugin/repost'],
      modified: new Date(Date.now() - 60_000).toISOString(),
    });
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: { url: repost, origin, sources: [source], tags: ['public', 'plugin/repost'] },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    // The older remote version of the repost is marked obsolete when metadata is backfilled
    await expect.poll(async () => (await request.get(`${api}/ref/count`, {
      headers: await headers(request),
      params: { url: repost, obsolete: true },
    })).text(), { timeout: 100_000 }).toBe('1');

    await page.goto(`/ref/e/${encodeURIComponent(repost)}?debug=USER&origin=${encodeURIComponent(remote)}`, { waitUntil: 'networkidle' });
    await page.locator('.full-page.ref .actions a', { hasText: /^parent$/ }).click();
    await expect(page).toHaveURL(/\/ref\/(e\/)?comment/);
    expect(new URL(page.url()).searchParams.get('origin')).toBeNull();
    await expect(page.locator('.full-page.ref .link')).toContainText('Repost Source');
  });
});
