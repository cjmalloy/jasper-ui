import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test';
import { adminHeaders, localOrigin, test } from './setup';

const WEB_SUBMIT_URL = '/submit/web?url=https://www.jasper.example/ref-form-drop&tag=public&debug=ADMIN';

function linksList(page: Page, id: 'alts' | 'sources') {
  return page.locator(`[id$="-${id}"] .form-group`);
}

function tagList(page: Page) {
  return page.locator('.form-group').filter({
    has: page.getByRole('button', { name: '+ Add another tag' }),
  }).first();
}

async function dragTagTo(page: Page, target: Locator) {
  const handle = tagList(page).locator('.list-drag label').first();
  await expect(handle).toBeVisible();
  const from = (await handle.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Move past the CDK drag threshold to start dragging
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 10, { steps: 5 });
  await expect(target).toBeVisible();
  const to = (await target.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
}

test.describe.serial('Ref form drop', () => {
  test('drops a tag onto empty sources', async ({ page }) => {
    await page.goto(WEB_SUBMIT_URL);
    await expect(tagList(page).locator('.list-drag').first()).toBeVisible();
    await expect(linksList(page, 'sources').locator('.list-drag')).toHaveCount(0);

    await dragTagTo(page, linksList(page, 'sources'));

    await expect(linksList(page, 'sources').locator('.list-drag input:not(.preview)')).toHaveValue('tag:/+user/public');
  });

  test('drops a tag onto empty alts', async ({ page }) => {
    await page.goto(WEB_SUBMIT_URL);
    await expect(tagList(page).locator('.list-drag').first()).toBeVisible();
    await expect(linksList(page, 'alts').locator('.list-drag')).toHaveCount(0);

    await dragTagTo(page, linksList(page, 'alts'));

    await expect(linksList(page, 'alts').locator('.list-drag input:not(.preview)')).toHaveValue('tag:/+user/public');
  });
});

function accessList(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator('xpath=following-sibling::div[contains(@class, "form-group")][1]');
}

test.describe.serial('Form list drop', () => {
  test('drags a tag between user form lists', async ({ page }) => {
    await page.goto('/user/+user/dnd?debug=ADMIN');
    const read = accessList(page, 'Read Access:');
    const write = accessList(page, 'Write Access:');
    await read.getByRole('button', { name: '+ Add another tag' }).click();
    await read.locator('.list-drag input:not(.preview)').last().fill('science');
    await expect(write.locator('.list-drag')).toHaveCount(0);
    const before = await read.locator('.list-drag').count();

    const handle = read.locator('.list-drag label').last();
    const from = (await handle.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    // Move past the CDK drag threshold to start dragging
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 5 });
    const to = (await write.boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await page.mouse.up();

    await expect(write.locator('.list-drag input:not(.preview)')).toHaveValue('science');
    await expect(read.locator('.list-drag')).toHaveCount(before - 1);
  });
});

test.describe.serial('Ref form drop between forms', () => {
  const tag = 'refformdrop' + Date.now();
  const api = (process.env.MAIN_API || 'http://localhost:8081') + '/api/v1';
  const source = 'https://www.jasper.example/ref-form-drop-source';
  // Fit both forms without scrolling while dragging
  test.use({ viewport: { width: 1280, height: 1400 } });

  async function headers(request: APIRequestContext) {
    await request.get(`${api}/plugin/page`);
    const { cookies } = await request.storageState();
    return {
      Authorization: 'Bearer ' + adminHeaders.jwt,
      'X-XSRF-TOKEN': cookies.find(c => c.name === 'XSRF-TOKEN')?.value || '',
    };
  }

  test('create refs', async ({ request }) => {
    for (const [title, sources] of [['From', [source]], ['To', []]] as const) {
      const res = await request.post(`${api}/ref`, {
        headers: await headers(request),
        data: {
          url: `comment:${tag}/${title}`,
          title,
          tags: ['public', tag],
          sources,
          origin: localOrigin(),
        },
      });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
  });

  test('drops a source onto empty sources in another form', async ({ page }) => {
    await page.goto(`/tag/${tag}?debug=ADMIN&sort=title`, { waitUntil: 'networkidle' });
    const item = (title: string) => page.locator('.ref-list-item').filter({ has: page.getByRole('link', { name: title, exact: true }) });
    const fromRef = item('From');
    const toRef = item('To');
    await fromRef.getByText('edit', { exact: true }).click();
    await toRef.getByText('edit', { exact: true }).click();
    const fromSources = fromRef.locator('[id$="-sources"] .form-group');
    const toSources = toRef.locator('[id$="-sources"] .form-group');
    await expect(fromSources.locator('.list-drag input:not(.preview)')).toHaveValue(source);
    await expect(toSources).toBeHidden();

    const handle = fromSources.locator('.list-drag label').first();
    const from = (await handle.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    // Move past the CDK drag threshold to start dragging
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 5 });
    await expect(toSources).toBeVisible();
    const to = (await toSources.boundingBox())!;
    // Go around the other lists so their placeholders don't move the target
    const side = to.x + to.width + 40;
    await page.mouse.move(side, from.y + from.height / 2, { steps: 5 });
    await page.mouse.move(side, to.y + to.height / 2, { steps: 10 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await page.mouse.up();

    await expect(toSources.locator('.list-drag input:not(.preview)')).toHaveValue(source);
    await expect(fromSources.locator('.list-drag')).toHaveCount(0);
    await expect(page.locator('.nested-form.show-drops')).toHaveCount(0);
  });

  async function copyTag(page: Page, { iframeFocus = false } = {}) {
    await page.goto(`/tag/${tag}?debug=ADMIN&sort=title`, { waitUntil: 'networkidle' });
    const item = (title: string) => page.locator('.ref-list-item').filter({ has: page.getByRole('link', { name: title, exact: true }) });
    const fromRef = item('From');
    const toRef = item('To');
    await fromRef.getByText('edit', { exact: true }).click();
    await toRef.getByText('edit', { exact: true }).click();
    const tags = (ref: Locator) => ref.getByRole('button', { name: '+ Add another tag' }).locator('xpath=..');
    const values = (list: Locator) => list.locator('.list-drag input:not(.preview)').evaluateAll(inputs => inputs.map(i => (i as HTMLInputElement).value));
    const fromTags = tags(fromRef);
    const toTags = tags(toRef);
    await expect(fromTags.locator('.list-drag').first()).toBeVisible();
    await expect(toTags.locator('.list-drag').first()).toBeVisible();
    const fromValues = await values(fromTags);
    const toValues = await values(toTags);

    if (iframeFocus) {
      await page.evaluate(() => {
        const iframe = document.createElement('iframe');
        iframe.id = 'focus-trap';
        iframe.srcdoc = '<input>';
        iframe.style.cssText = 'position: fixed; top: 0; right: 0; width: 100px; height: 50px';
        document.body.append(iframe);
      });
      await page.frameLocator('#focus-trap').locator('input').click();
    }

    const handle = fromTags.locator('.list-drag label').last();
    const from = (await handle.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.keyboard.down('ControlOrMeta');
    if (iframeFocus) {
      // The iframe keeps keyboard focus, so the keydown never reaches the window
      await expect(page.locator('body')).not.toHaveClass(/\bhotkey\b/);
    }
    await page.mouse.down();
    // Move past the CDK drag threshold to start dragging
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 5 });
    const to = (await toTags.locator('.list-drag > button').first().boundingBox())!;
    // Go around the other lists so their placeholders don't move the target
    const side = to.x + to.width + 80;
    await page.mouse.move(side, from.y + from.height / 2, { steps: 5 });
    await page.mouse.move(side, to.y + to.height / 2, { steps: 10 });
    // The placeholder moves the button out from under the pointer, and Chrome fires
    // the resulting pointerout without modifier keys
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await expect(page.locator('body')).toHaveClass(/\bhotkey\b/);
    await page.mouse.up();
    await page.keyboard.up('ControlOrMeta');

    await expect(toTags.locator('.list-drag')).toHaveCount(toValues.length + 1);
    expect(await values(fromTags)).toEqual(fromValues);
    expect((await values(toTags)).sort()).toEqual([...toValues, fromValues[fromValues.length - 1]].sort());
  }

  test('copies a tag to another form while holding the hotkey', async ({ page }) => {
    await copyTag(page);
  });

  test('copies a tag to another form when the hotkey is pressed while an iframe has focus', async ({ page }) => {
    await copyTag(page, { iframeFocus: true });
  });
});
