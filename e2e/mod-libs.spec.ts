import { type APIRequestContext, expect } from '@playwright/test';
import { createHash } from 'crypto';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Mod Libraries', () => {
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const code = 'module.exports = { double: x => require("d3").max([x, x * 2]) };';
  const integrity = 'sha384-' + createHash('sha384').update(code).digest('base64');

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  async function installLibTest(request: APIRequestContext, libs: any[]) {
    const upload = await request.post(`${api}/proxy`, {
      headers: { ...await headers(request), 'Content-Type': 'text/javascript' },
      params: { title: 'double.js', mime: 'text/javascript', origin: localOrigin() },
      data: code,
    });
    expect(upload.ok(), await upload.text()).toBe(true);
    const url = (await upload.json()).url as string;
    await request.delete(`${api}/plugin`, { headers: await headers(request), params: { tag: 'plugin/libtest' + localOrigin() } });
    const plugin = await request.post(`${api}/plugin`, {
      headers: await headers(request),
      data: {
        tag: 'plugin/libtest',
        origin: localOrigin(),
        config: {
          libs: libs.map(l => l === 'REF' ? { ref: url, origin: localOrigin(), integrity, name: 'double' } : l),
          snippet: '<script>window.libTest = jasper.libSync("double").double(21) + " " + jasper.libSync("d3").version;</script>',
        },
      },
    });
    expect(plugin.ok(), await plugin.text()).toBe(true);
    return url;
  }

  test('enable cache mod', async ({ page }) => {
    await mod(page, '#mod-cache');
  });

  test('does not load d3 at startup', async ({ page }) => {
    await page.goto('/?debug=USER', { waitUntil: 'networkidle' });
    await expect(page.locator('body')).not.toHaveClass(/init-theme/);
    const d3 = await page.evaluate(() => (window as any).jasper.libSync('d3'));
    expect(d3).toBeUndefined();
    expect(await page.evaluate(() => (window as any).jasper.libs()['d3'])).toMatch(/^7\./);
  });

  test('loads config.libs before snippets', async ({ page, request }) => {
    await installLibTest(request, [['d3@99', 'd3@7'], 'REF']);
    await page.goto('/?debug=USER', { waitUntil: 'networkidle' });
    await expect.poll(() => page.evaluate(() => (window as any).libTest)).toMatch(/^42 7\./);
  });

  test('loads Ref libraries on demand', async ({ page, request }) => {
    const url = await installLibTest(request, []);
    await request.delete(`${api}/plugin`, { headers: await headers(request), params: { tag: 'plugin/libtest' + localOrigin() } });
    await page.goto('/?debug=USER', { waitUntil: 'networkidle' });
    await expect(page.locator('body')).not.toHaveClass(/init-theme/);
    const result = await page.evaluate(async ({ url, origin, integrity }) => {
      const jasper = (window as any).jasper;
      await jasper.lib('d3');
      const m = await jasper.lib({ ref: url, origin, integrity });
      return m.double(5);
    }, { url, origin: localOrigin(), integrity });
    expect(result).toBe(10);
    const rejected = await page.evaluate(async ({ url, origin }) => {
      try {
        await (window as any).jasper.lib({ ref: url, origin, integrity: 'sha384-bad' });
        return 'loaded';
      } catch (e: any) {
        return e.message;
      }
    }, { url, origin: localOrigin() });
    expect(rejected).toContain('integrity');
  });

  test('loads only the Prism languages in use', async ({ page, request }) => {
    const url = 'comment:mod-libs-prism';
    await request.delete(`${api}/ref`, { headers: await headers(request), params: { url, origin: localOrigin() } });
    const res = await request.post(`${api}/ref`, {
      headers: await headers(request),
      data: { url, origin: localOrigin(), title: 'Prism', tags: ['public'], comment: '```rust\nfn main() {}\n```\n\n```elixir\ndefmodule A do end\n```' },
    });
    expect(res.ok(), await res.text()).toBe(true);
    await page.goto(`/ref/e/${encodeURIComponent(url)}?debug=USER`, { waitUntil: 'networkidle' });
    await expect(page.locator('code.language-rust .token.keyword').first()).toHaveText('fn');
    await expect(page.locator('code.language-elixir .token.keyword').first()).toHaveText('defmodule');
    const languages = await page.evaluate(() => Object.keys((window as any).Prism.languages));
    expect(languages).toContain('rust');
    expect(languages).not.toContain('haskell');
  });
});
