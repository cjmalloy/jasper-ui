import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { adminHeaders, localOrigin, mod, test } from './setup';

test.describe.serial('Sheet Music Plugin', () => {
  const lilyUrl = 'comment:sheet-lily' + Date.now();
  const longUrl = 'comment:sheet-long' + Date.now();
  const jianpuUrl = 'comment:sheet-jianpu' + Date.now();
  const textUrl = 'comment:sheet-text' + Date.now();
  const abcEndingUrl = 'comment:sheet-abc-ending' + Date.now();
  const lilyEndingUrl = 'comment:sheet-lily-ending' + Date.now();
  const restUrl = 'comment:sheet-rest' + Date.now();
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const lily = [
    '\\header { title = "Twinkle" composer = "Traditional" }',
    '\\new PianoStaff <<',
    "  \\new Staff { \\relative c' { \\time 4/4 \\key c \\major c4 c g' g | a a g2 | f4 f e e | d d c2 \\bar \"|.\" } }",
    '  \\new Staff { \\clef bass \\relative c { c1 | f2 c | d c | g c } }',
    '>>',
  ].join('\n');
  const long = "\\relative c' { \\time 4/4 " + 'c4 d e f | g f e d | '.repeat(16) + '\\bar "|." }';
  const jianpu = '1=C 4/4\n1 1 5 5 | 6 6 5 - | 4 4 3 3 | 2 2 1 - |';
  const text = 'Hum along with the chorus.';
  const rest = 'X:1\nM:4/4\nL:1/4\nK:C\nz4 | z4 |]';
  const abcEnding = 'X:1\nM:4/4\nL:1/4\nK:C\n|: C D E F | G A B c |1\nc B A G :|2 c4 |]';
  // The first line fits 3 bars and the rest 4, so the line breaks right before ending 1
  const lilyEnding = [
    '\\new PianoStaff <<',
    "  \\new Staff { \\relative c' { \\time 4/4 \\repeat volta 2 { " + 'c4 d e f | g a b c | c b a g | f e d c | c d e f | g a b c | c1 ' + "} \\alternative { { c1 } { e1 } } d1 | c1 \\bar \"|.\" } }",
    '  \\new Staff { \\clef bass \\relative c { \\repeat volta 2 { ' + 'c1 | '.repeat(7) + '} \\alternative { { g1 } { c1 } } g1 | c1 } }',
    '>>',
  ].join('\n');

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    const xsrf = cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '';
    return { Authorization: 'Bearer ' + adminHeaders.jwt, 'X-XSRF-TOKEN': xsrf };
  }

  test('enable mods', async ({ page }) => {
    await mod(page, '#mod-sheetmusic');
  });

  test('create sheets', async ({ request }) => {
    for (const [url, title, comment] of [[lilyUrl, 'Twinkle', lily], [longUrl, 'Long', long], [jianpuUrl, 'Jianpu', jianpu], [textUrl, 'Text', text], [abcEndingUrl, 'ABC Ending', abcEnding], [lilyEndingUrl, 'Ending', lilyEnding], [restUrl, 'Rest', rest]]) {
      const res = await request.post(`${api}/ref`, {
        headers: await headers(request),
        data: { url, title, comment, tags: ['public', 'plugin/sheet'], origin: localOrigin() },
      });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
  });

  test('renders LilyPond as a grand staff score', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet).toHaveAttribute('data-format', 'lilypond');
    await expect(sheet).toHaveClass(/sheet-ready/);
    await expect(sheet.locator('.sheet-score svg').first()).toBeVisible();
    await expect(sheet.locator('.sheet-score')).toContainText('Twinkle');
    await expect(sheet.locator('.sheet-score svg .abcjs-staff')).toHaveCount(2);
    await expect(sheet.locator('.sheet-text')).toBeHidden();
    await expect(sheet.locator('.sheet-play')).toHaveCount(0);
    await expect(sheet).toHaveClass(/sheet-audio/);
  });

  test('fits the score to a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 720 });
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const svg = sheet.locator('.sheet-score svg').first();
    await expect(svg).toBeVisible();
    const box = (await sheet.boundingBox())!;
    const svgBox = (await svg.boundingBox())!;
    expect(svgBox.x + svgBox.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
  });

  test('draws larger bars on a phone, but prints the page layout', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 720 });
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const svg = sheet.locator('.sheet-score svg').first();
    await expect(svg).toBeVisible();
    const scale = async () => (await svg.boundingBox())!.width / Number((await svg.getAttribute('viewBox'))!.split(' ')[2]);
    const lines = sheet.locator('.sheet-score svg');
    // Fewer bars per line, drawn larger than the page would be
    const phone = await lines.count();
    expect(await scale()).toBeGreaterThan(1.2);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect.poll(() => lines.count()).toBeLessThan(phone);
    expect(await scale()).toBeLessThan(0.6);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(lines).toHaveCount(phone);
    expect(await scale()).toBeGreaterThan(1.2);
  });

  test('starts at the clicked row and stops outside the score', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(longUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const row = sheet.locator('.sheet-score svg').nth(1);
    const fonts = new URL('/assets/soundfonts/', page.url()).href;
    const sample = page.waitForResponse(r => r.url().startsWith(fonts) && r.ok());
    const position = { x: 200, y: 3 };
    await row.hover({ position });
    const preview = row.locator('.sheet-preview');
    await expect(preview).toHaveAttribute('x1', /\d/);
    const start = await preview.getAttribute('x1');
    await row.click({ position });
    await expect(preview).toHaveCount(0);
    await sample;
    await expect(sheet).toHaveClass(/sheet-playing/);
    await expect(row.locator('.sheet-cursor')).toHaveAttribute('x1', /\d/);
    expect(Number(await row.locator('.sheet-cursor').getAttribute('x1'))).toBeGreaterThanOrEqual(Number(start));
    await expect(row.locator('.abcjs-note').first()).toHaveClass(/sheet-note-playing/);
    await page.mouse.click(2, 2);
    await expect(sheet).not.toHaveClass(/sheet-playing/);
    await expect(sheet.locator('.sheet-score svg .sheet-cursor')).toHaveCount(0);
    await expect(sheet.locator('.sheet-score svg .sheet-note-playing')).toHaveCount(0);
  });

  test('plays between staves but stops above the first staff', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const title = sheet.locator('.sheet-score svg').first();
    await title.hover();
    await expect(sheet.locator('.sheet-preview')).toHaveCount(0);
    await title.click();
    await expect(sheet.locator('.sheet-score')).toHaveAttribute('aria-label', 'Play');
    const staves = sheet.locator('.abcjs-staff');
    const upper = (await staves.first().boundingBox())!;
    const lower = (await staves.last().boundingBox())!;
    await page.mouse.click(upper.x + upper.width / 2, (upper.y + upper.height + lower.y) / 2);
    await expect(sheet).toHaveClass(/sheet-playing/);
    await title.click();
    await expect(sheet).not.toHaveClass(/sheet-playing/);
    await expect(sheet.locator('.sheet-cursor')).toHaveCount(0);
  });

  test('ignores drags without starting, seeking or stopping playback', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const score = sheet.locator('.sheet-score');
    const staves = sheet.locator('.abcjs-staff');
    const upper = (await staves.first().boundingBox())!;
    const lower = (await staves.last().boundingBox())!;
    const y = (upper.y + upper.height + lower.y) / 2;
    const left = upper.x + upper.width * 0.2;
    const right = upper.x + upper.width * 0.9;
    await page.mouse.move(left, y);
    await page.mouse.down();
    await page.mouse.move(right, y);
    await page.mouse.move(left, y);
    await page.mouse.up();
    await expect(score).toHaveAttribute('aria-label', 'Play');

    await page.mouse.click(left, y);
    const cursor = sheet.locator('.sheet-cursor');
    await expect(cursor).toHaveAttribute('x1', /\d/);
    await page.mouse.down();
    await page.mouse.move(right, y);
    await page.mouse.up();
    expect((await cursor.boundingBox())!.x).toBeLessThan(upper.x + upper.width / 2);
    await page.mouse.down();
    await page.mouse.move(2, 2);
    await page.mouse.up();
    await expect(sheet).toHaveClass(/sheet-playing/);
    await page.mouse.click(2, 2);
    await expect(sheet).not.toHaveClass(/sheet-playing/);
  });

  test('keeps a long note highlighted while the other staff moves on', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await sheet.locator('.abcjs-staff').first().click({ force: true });
    // The bass whole note plays under all four quarter notes of the first bar
    await expect(sheet.locator('.sheet-score svg .abcjs-note.abcjs-v0.abcjs-m0.abcjs-n2')).toHaveClass(/sheet-note-playing/);
    await expect(sheet.locator('.sheet-score svg .abcjs-note.abcjs-v1.abcjs-m0.abcjs-n0')).toHaveClass(/sheet-note-playing/);
    await expect(sheet.locator('.sheet-score svg .abcjs-note.abcjs-v0.abcjs-m0.abcjs-n1')).not.toHaveClass(/sheet-note-playing/);
    await page.mouse.click(2, 2);
  });

  test('splits a long score into lines so printing can break pages', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(longUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet).toHaveClass(/sheet-ready/);
    const lines = sheet.locator('.sheet-score svg');
    expect(await lines.count()).toBeGreaterThan(4);
    for (const svg of await lines.all()) {
      expect((await svg.boundingBox())!.height).toBeLessThan(300);
    }
    // An inline-block cannot break across pages, so the score would move to a new page
    await page.emulateMedia({ media: 'print' });
    await expect(sheet.locator('.sheet-score')).toHaveCSS('display', 'block');
  });

  test('moves the cursor smoothly and jumps to a clicked note', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const cursor = sheet.locator('.sheet-score svg .sheet-cursor');
    await sheet.locator('.abcjs-staff').first().click({ force: true });
    await expect(cursor).toHaveAttribute('x1', /\d/);
    const positions = new Set<string>();
    for (let i = 0; i < 10; i++) {
      positions.add((await cursor.getAttribute('x1'))!);
      await page.waitForTimeout(50);
    }
    // Only a couple of notes start in half a second, so the cursor moved between them
    expect(positions.size).toBeGreaterThan(3);
    const note = sheet.locator('.sheet-score svg .abcjs-note.abcjs-v0.abcjs-m3').first();
    await sheet.evaluate(el => el.style.setProperty('--active', '#123456'));
    const before = Number(await cursor.getAttribute('x1'));
    const box = (await note.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const preview = sheet.locator('.sheet-preview');
    await expect(preview).toHaveAttribute('x1', /\d/);
    expect(Number(await preview.getAttribute('x1'))).toBeGreaterThan(before);
    await expect(preview).toHaveCSS('stroke', 'rgb(18, 52, 86)');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(preview).toHaveCount(0);
    await expect(note).toHaveClass(/sheet-note-playing/);
    expect(Number(await cursor.getAttribute('x1'))).toBeGreaterThan(before);
    // Clicking the gap before a note plays the note on the left, not the nearest one on the right
    const left = sheet.locator('.sheet-score svg .abcjs-note.abcjs-v0.abcjs-m1').nth(1);
    const leftBox = (await left.boundingBox())!;
    const rightBox = (await sheet.locator('.sheet-score svg .abcjs-note.abcjs-v0.abcjs-m1').nth(2).boundingBox())!;
    expect(rightBox.x - 8).toBeGreaterThan(leftBox.x + leftBox.width);
    await page.mouse.click(rightBox.x - 8, rightBox.y + rightBox.height / 2);
    await expect(left).toHaveClass(/sheet-note-playing/);
    await page.mouse.click(2, 2);
    await expect(sheet).not.toHaveClass(/sheet-playing/);
  });

  test('scrolls the next line onto the screen', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 300 });
    await page.goto(`/ref/e/${encodeURIComponent(lilyUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const cursor = sheet.locator('.sheet-score svg .sheet-cursor');
    await sheet.locator('.abcjs-staff').first().click({ force: true });
    await expect(cursor).toHaveAttribute('y1', /\d/);
    const first = await cursor.getAttribute('y1');
    await expect(cursor).not.toHaveAttribute('y1', first!, { timeout: 15_000 });
    await expect.poll(async () => {
      const box = (await cursor.boundingBox())!;
      return box.y >= 0 && box.y + box.height <= 300;
    }).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.mouse.click(2, 2);
  });

  async function expectEndingsStartLines(page: Page, url: string) {
    await page.goto(`/ref/e/${encodeURIComponent(url)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet).toHaveClass(/sheet-ready/);
    const lines = await sheet.locator('.sheet-score svg').all();
    const counts = await Promise.all(lines.map(svg => svg.locator('.abcjs-ending').count()));
    const line = counts.findIndex(c => c > 0);
    // The line before ending 1 ends at its bar, so no bracket is drawn there
    expect(line).toBeGreaterThan(0);
    const endings = lines[line].locator('.abcjs-ending');
    await expect(endings).toHaveCount(2);
    const notes = lines[line].locator('.abcjs-note');
    const first = (await notes.first().boundingBox())!;
    const last = (await notes.last().boundingBox())!;
    const one = (await endings.first().boundingBox())!;
    const two = (await endings.last().boundingBox())!;
    expect(one.x).toBeLessThan(first.x);
    // Ending 2 starts in the middle of the line, where it was written
    expect(two.x).toBeGreaterThan(one.x + one.width - 1);
    expect(two.x).toBeLessThan(last.x);
  }

  test('starts an ending after an explicit line break on the next line', async ({ page }) => {
    await expectEndingsStartLines(page, abcEndingUrl);
  });

  test('starts an ending after a wrapped line on the next line', async ({ page }) => {
    await expectEndingsStartLines(page, lilyEndingUrl);
  });

  test('seeks forward from the opening of the second volta', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(lilyEndingUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    const cursor = sheet.locator('.sheet-cursor');
    await sheet.locator('.abcjs-staff').first().click({ force: true });
    await expect(cursor).toHaveAttribute('x1', /\d/);
    const ending = sheet.locator('.abcjs-ending').last();
    await ending.scrollIntoViewIfNeeded();
    const box = (await ending.boundingBox())!;
    await page.mouse.move(box.x + 1, box.y + 2);
    const preview = sheet.locator('.sheet-preview');
    await expect(preview).toHaveAttribute('x1', /\d/);
    expect((await preview.boundingBox())!.x).toBeGreaterThan(box.x);
    await page.mouse.down();
    await page.mouse.up();
    const start = (await cursor.boundingBox())!.x;
    expect(start).toBeGreaterThan(box.x);
    await page.waitForTimeout(250);
    expect((await cursor.boundingBox())!.x).toBeGreaterThan(start);
    await page.mouse.click(2, 2);
  });

  test('plays both endings of a moved ending', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(abcEndingUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet).toHaveClass(/sheet-ready/);
    // Notes are only highlighted while they play, so record each one as it starts instead of polling
    await sheet.locator('.sheet-score').evaluate(score => {
      const played: string[] = (window as any).played = [];
      const lines = [...score.querySelectorAll('svg')];
      new MutationObserver(records => {
        for (const r of records) {
          const note = r.target as Element;
          if (!note.classList.contains('abcjs-note') || !note.classList.contains('sheet-note-playing')) continue;
          const line = lines.findIndex(svg => svg.contains(note));
          const id = line + ':' + [...lines[line].querySelectorAll('.abcjs-note')].indexOf(note);
          if (played[played.length - 1] !== id) played.push(id);
        }
      }).observe(score, { subtree: true, attributeFilter: ['class'] });
    });
    await sheet.locator('.sheet-score svg').first().click();
    await expect(sheet).toHaveClass(/sheet-playing/);
    const played = () => page.evaluate(() => (window as any).played as string[]);
    await expect.poll(played, { timeout: 30_000 }).toContain('1:4');
    const start = ['0:0', '0:1', '0:2', '0:3', '0:4', '0:5', '0:6', '0:7'];
    // Ending 1, back to the start, then ending 2
    expect(await played()).toEqual([...start, '1:0', '1:1', '1:2', '1:3', ...start, '1:4']);
    await page.mouse.click(2, 2);
  });

  test('renders Jianpu', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(jianpuUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet).toHaveAttribute('data-format', 'jianpu');
    await expect(sheet.locator('.sheet-score svg .abcjs-note')).toHaveCount(14);
  });

  test('does not enable playback for a score without sound', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(restUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet).toHaveClass(/sheet-ready/);
    await expect(sheet.locator('.sheet-score svg .abcjs-rest').first()).toBeVisible();
    await expect(sheet).not.toHaveClass(/sheet-audio/);
  });

  test('shows text that is not music', async ({ page }) => {
    await page.goto(`/ref/e/${encodeURIComponent(textUrl)}?debug=USER`, { waitUntil: 'networkidle' });
    const sheet = page.locator('.sheet-music');
    await expect(sheet.locator('.sheet-text')).toHaveText(text);
    await expect(sheet.locator('.sheet-score')).toHaveCount(0);
    await expect(sheet.locator('.sheet-play')).toHaveCount(0);
  });
});
