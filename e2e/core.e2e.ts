import { expect, test, type AppWindow } from 'acdev/test';

async function openPad(app: AppWindow, padName: string): Promise<void> {
  await app.locator('#padname').fill(padName);
  await app.locator('#go2Name button[type="submit"]').click();
  await expect(app.locator('#innerdocbody')).toBeVisible({ timeout: 25000 });
  await expect
    .poll(() => app.evaluate<boolean>('Boolean(window.pad?.collabClient)'), {
      timeout: 20000,
    })
    .toBe(true);
}

test('Core 1: create pad, type text, apply bold and bullet/numbered list formatting', async ({ app, acde }) => {
  const padName = `core-fmt-${Date.now()}`;
  await openPad(app!, padName);

  await app!.locator('#innerdocbody').click();
  await app!.keyboard.type('IntroLine');
  await app!.keyboard.press('Enter');
  await app!.keyboard.type('BoldTarget');

  // Select "BoldTarget" and apply Bold via toolbar button
  await app!.evaluate<void>(`(() => {
    const s = window.getSelection();
    const lines = document.querySelectorAll('#innerdocbody > div');
    const lastLine = lines[lines.length - 1];
    const span = lastLine?.querySelector('span');
    if (s && span && span.firstChild) {
      const r = document.createRange();
      r.setStart(span.firstChild, 0);
      r.setEnd(span.firstChild, span.firstChild.textContent?.length || 0);
      s.removeAllRanges();
      s.addRange(r);
    }
  })()`);
  await app!.locator('li[data-key="bold"] button').click();
  await app!.evaluate<void>('window.getSelection()?.collapseToEnd()');

  await app!.keyboard.press('Enter');
  await app!.locator('li[data-key="insertunorderedlist"] button').click();
  await app!.keyboard.type('BulletEntry');

  await app!.keyboard.press('Enter');
  await app!.locator('li[data-key="insertorderedlist"] button').click();
  await app!.keyboard.type('NumberedEntry');

  await expect
    .poll(() => app!.evaluate<string>('document.getElementById("innerdocbody")?.innerHTML || ""'), {
      timeout: 10000,
    })
    .toContain('NumberedEntry');

  const html = await app!.evaluate<string>('document.getElementById("innerdocbody")?.innerHTML || ""');
  expect(html).toContain('IntroLine');
  expect(html).toContain('BoldTarget');
  expect(html).toMatch(/<b>|<strong/i);
  expect(html).toMatch(/<ul/i);
  expect(html).toMatch(/<ol/i);

  const consoleErrors = await acde.console({ level: 'error' });
  expect(consoleErrors.entries).toHaveLength(0);
}, { timeout: 60000 });

test('Core 2 & 5: two clients/windows live-sync editor text and chat messages', async ({ app, acde }) => {
  const padName = `core-sync-${Date.now()}`;
  await openPad(app!, padName);

  // Connect a second live Etherpad Socket.IO peer session on the same pad
  await app!.evaluate<void>(`(async () => {
    window.__peer2 = await window.__acdeCreatePeerSession(${JSON.stringify(padName)});
  })()`);
  await expect
    .poll(() => app!.evaluate<boolean>('Boolean(window.__peer2)'), { timeout: 15000 })
    .toBe(true);

  // Type in Window 1 -> verify live Socket.IO NEW_CHANGES reaches Peer 2
  await app!.locator('#innerdocbody').click();
  await app!.keyboard.press('Enter');
  await app!.keyboard.type('HelloFromWindow1');
  await expect
    .poll(() => app!.evaluate<string>('window.__peer2.getText()'), { timeout: 15000 })
    .toContain('HelloFromWindow1');

  // Send USER_CHANGES from Peer 2 -> verify live update in Window 1 editor
  await app!.evaluate<void>('window.__peer2.appendText("\\nReplyFromWindow2")');
  await expect
    .poll(() => app!.evaluate<string>('document.getElementById("innerdocbody")?.textContent || ""'), {
      timeout: 15000,
    })
    .toContain('ReplyFromWindow2');

  // Open chat in Window 1 and exchange messages bidirectionally with Peer 2
  await app!.locator('#chaticon').click();
  await expect(app!.locator('#chatinput')).toBeVisible();

  await app!.locator('#chatinput').fill('Ping from window one');
  await app!.locator('#chatinput').press('Enter');

  await expect
    .poll(() => app!.evaluate<string>('JSON.stringify(window.__peer2.getChatMessages())'), {
      timeout: 15000,
    })
    .toContain('Ping from window one');

  await app!.evaluate<void>('window.__peer2.sendChat("Pong from window two")');
  await expect
    .poll(() => app!.evaluate<string>('document.getElementById("chattext")?.textContent || ""'), {
      timeout: 15000,
    })
    .toContain('Pong from window two');

  await app!.evaluate<void>('(() => { window.__peer2?.close(); })()');
  const consoleErrors = await acde.console({ level: 'error' });
  expect(consoleErrors.entries).toHaveLength(0);
}, { timeout: 60000 });

test('Core 3: timeslider plays back revision history and returns cleanly to live editor', async ({ app, acde }) => {
  const padName = `core-hist-${Date.now()}`;
  await openPad(app!, padName);

  await app!.locator('#innerdocbody').click();
  await app!.keyboard.type('StepOne');
  await app!.keyboard.press('Enter');
  await app!.keyboard.type('StepTwo');
  await app!.keyboard.press('Enter');
  await app!.keyboard.type('StepThree');

  // Wait until server commits revisions
  await expect
    .poll(async () => {
      const res = await acde.action('etherpad', 'get_pad_text', { padId: padName });
      return (res as any)?.output?.revCount || 0;
    }, { timeout: 15000 })
    .toBeGreaterThan(0);

  // Enter Timeslider history view
  await app!.getByRole('button', { name: 'Timeslider' }).click();
  await expect(app!.locator('#ui-slider-bar')).toBeVisible({ timeout: 20000 });
  await expect(app!.locator('#revision_label')).toContainText('Version', { timeout: 15000 });

  const parseRev = () =>
    app!.evaluate<number>('Number((document.getElementById("revision_label")?.textContent || "").replace(/[^0-9]/g, "") || 0)');

  await expect.poll(parseRev, { timeout: 15000 }).toBeGreaterThan(0);
  const headRev = await parseRev();

  // Step backward one revision
  await app!.locator('#leftstep').click();
  await expect.poll(parseRev, { timeout: 10000 }).toBeLessThan(headRev);

  // Step backward to revision 0 and play back history
  for (let i = 0; i < headRev; i++) {
    if ((await parseRev()) === 0) break;
    await app!.locator('#leftstep').click();
  }
  await expect.poll(parseRev, { timeout: 10000 }).toBe(0);

  await app!.locator('#playpause_button_icon').click();
  await expect.poll(parseRev, { timeout: 15000 }).toBeGreaterThan(0);

  // Return to live pad editor
  await app!.locator('li[data-key="timeslider_returnToPad"] button').click();
  await expect(app!.locator('#innerdocbody')).toBeVisible({ timeout: 20000 });
  await expect(app!.locator('#innerdocbody')).toContainText('StepThree', { timeout: 15000 });

  const consoleErrors = await acde.console({ level: 'error' });
  expect(consoleErrors.entries).toHaveLength(0);
}, { timeout: 60000 });

test('Core 4: export pad as HTML and plain text (plus Markdown)', async ({ app, acde }) => {
  const padName = `core-exp-${Date.now()}`;
  await openPad(app!, padName);

  await app!.locator('#innerdocbody').click();
  await app!.keyboard.press('Enter');
  await app!.keyboard.type('ExportHeading');
  await app!.evaluate<void>(`(() => {
    const s = window.getSelection();
    const lines = document.querySelectorAll('#innerdocbody > div');
    const lastLine = lines[lines.length - 1];
    const span = lastLine?.querySelector('span');
    if (s && span && span.firstChild) {
      const r = document.createRange();
      r.setStart(span.firstChild, 0);
      r.setEnd(span.firstChild, span.firstChild.textContent?.length || 0);
      s.removeAllRanges();
      s.addRange(r);
    }
  })()`);
  await app!.locator('li[data-key="bold"] button').click();

  await expect
    .poll(async () => {
      const res = await acde.action('etherpad', 'get_pad_text', { padId: padName });
      return (res as any)?.output?.text || '';
    }, { timeout: 15000 })
    .toContain('ExportHeading');

  // Open Import/Export popup and verify export hrefs & downloaded payloads
  await app!.getByRole('button', { name: /import\/export/i }).click();
  await expect(app!.locator('#exporthtmla')).toBeVisible();
  await expect(app!.locator('#exportplaina')).toBeVisible();
  await expect(app!.locator('#exportmarkdowna')).toBeVisible();

  const exportsResult = await app!.evaluate<{ html: string; txt: string; md: string }>(`(async () => {
    const htmlHref = document.getElementById("exporthtmla")?.getAttribute("href") || "";
    const txtHref = document.getElementById("exportplaina")?.getAttribute("href") || "";
    const mdHref = document.getElementById("exportmarkdowna")?.getAttribute("href") || "";
    const [html, txt, md] = await Promise.all([
      fetch(htmlHref).then((r) => r.text()),
      fetch(txtHref).then((r) => r.text()),
      fetch(mdHref).then((r) => r.text()),
    ]);
    return { html, txt, md };
  })()`);

  expect(exportsResult.html).toContain('ExportHeading');
  expect(exportsResult.html).toMatch(/<strong>|<b>/i);
  expect(exportsResult.txt).toContain('ExportHeading');
  expect(exportsResult.md).toContain('**ExportHeading**');

  const consoleErrors = await acde.console({ level: 'error' });
  expect(consoleErrors.entries).toHaveLength(0);
}, { timeout: 60000 });
