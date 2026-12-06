import { expect, test, type AppWindow } from 'acdev/test';

async function openPadFromHome(app: AppWindow, padName: string): Promise<void> {
  await app.locator('#padname').fill(padName);
  await app.locator('#go2Name button[type="submit"]').click();
  await expect(app.locator('#innerdocbody')).toBeVisible({ timeout: 25000 });
  await expect
    .poll(() => app.evaluate<boolean>('Boolean(window.pad?.collabClient)'), {
      timeout: 20000,
    })
    .toBe(true);
}

test('New Features 1-4: Pad Directory, Live Stats, Templates, Duplicate & Markdown Export', async ({ app, acde }) => {
  const padA = `feat-alpha-${Date.now()}`;
  const padB = `feat-beta-${Date.now()}`;
  const dupPad = `feat-dup-${Date.now()}`;

  // Seed both pads via action so directory has multiple pads and padA starts empty
  const seededA = await acde.action('etherpad', 'create_pad', {
    padId: padA,
    text: '',
  });
  expect(seededA).toMatchObject({ ok: true, output: { padId: padA } });

  const seeded = await acde.action('etherpad', 'create_pad', {
    padId: padB,
    text: 'Beta document content',
  });
  expect(seeded).toMatchObject({ ok: true, output: { padId: padB } });

  // Open primary pad from home
  await openPadFromHome(app!, padA);

  // Feature 2: Live Word, Character & Reading-Time Statistics Bar
  await app!.locator('#innerdocbody').click();
  await app!.keyboard.type('One two three four five');
  await expect(app!.locator('#acde-stat-words')).toHaveText('5 words');
  await expect(app!.locator('#acde-stat-chars')).toHaveText('23 chars');
  await expect(app!.locator('#acde-stat-lines')).toHaveText('1 line');
  await expect(app!.locator('#acde-stat-readtime')).toHaveText('1 min read');

  // Feature 3: One-Click Pad Templates
  await app!.locator('#acde-btn-templates').click();
  await expect(app!.locator('#acde-templates-menu')).toBeVisible();
  await app!.locator('button[data-template="meeting"]').click();
  await expect(app!.locator('#innerdocbody')).toContainText('Meeting Notes', { timeout: 10000 });
  await expect(app!.locator('#innerdocbody')).toContainText('Action Items:', { timeout: 10000 });
  await expect
    .poll(() => app!.evaluate<string>('document.getElementById("acde-stat-words")?.textContent || ""'))
    .not.toBe('5 words');

  // Feature 1: Pad Directory & Search Sidebar/Drawer + In-Page Confirm Delete
  await app!.locator('#acde-btn-directory').click();
  await expect(app!.locator('#acde-dir-drawer')).toBeVisible();
  await expect(app!.locator(`#acde-dir-list li[data-pad-id="${padB}"]`)).toBeVisible({ timeout: 10000 });

  await app!.locator('#acde-dir-search').fill('beta');
  await expect(app!.locator(`#acde-dir-list li[data-pad-id="${padB}"]`)).toBeVisible();
  await expect(app!.locator(`#acde-dir-list li[data-pad-id="${padA}"]`)).toHaveCount(0);

  // Delete padB via in-page confirm dialog
  await app!.locator(`#acde-dir-list li[data-pad-id="${padB}"] button`).filter({ hasText: 'Delete' }).click();
  await expect(app!.getByRole('dialog', { name: 'Delete Pad' })).toBeVisible();
  await app!.locator('.acde-modal-dialog button').filter({ hasText: 'Delete' }).click();
  await expect(app!.locator(`#acde-dir-list li[data-pad-id="${padB}"]`)).toHaveCount(0, { timeout: 10000 });
  await app!.locator('#acde-dir-drawer .acde-dir-close').click();

  // Wait for template text to commit on server before duplicating
  await expect
    .poll(async () => {
      const res = await acde.action('etherpad', 'get_pad_text', { padId: padA });
      return (res as any)?.output?.text || '';
    }, { timeout: 15000 })
    .toContain('Meeting Notes');

  // Feature 4: Pad Duplicate & Markdown Export
  await app!.locator('#acde-btn-duplicate').click();
  await expect(app!.getByRole('dialog', { name: 'Duplicate Pad' })).toBeVisible();
  await app!.locator('.acde-modal-dialog .acde-modal-input').fill(dupPad);
  await app!.locator('.acde-modal-dialog button').filter({ hasText: 'Duplicate' }).click();

  await expect(app!.getByRole('dialog', { name: 'Pad Duplicated' })).toBeVisible({ timeout: 10000 });
  await app!.locator('.acde-modal-dialog button').filter({ hasText: 'Open Pad' }).click();

  await expect(app!.locator('#innerdocbody')).toBeVisible({ timeout: 25000 });
  await expect(app!.locator('#innerdocbody')).toContainText('Meeting Notes', { timeout: 15000 });

  const mdContent = await app!.evaluate<string>(
    `fetch('/_acde/pads/${encodeURIComponent(dupPad)}/export-md').then(r => r.text())`,
  );
  expect(mdContent).toContain('Meeting Notes');
  expect(mdContent).toContain('One two three four five');

  const consoleErrors = await acde.console({ level: 'error' });
  expect(consoleErrors.entries).toHaveLength(0);
}, { timeout: 60000 });

test('Manager AI Callable (6 actions + live UI sync) & Operable accessible controls', async ({ app, acde }) => {
  const padId = `ai-pad-${Date.now()}`;

  // 1. create_pad
  const created = await acde.action('etherpad', 'create_pad', {
    padId,
    text: 'Initial AI pad body',
  });
  expect(created).toMatchObject({
    ok: true,
    output: { padId, url: `/p/${encodeURIComponent(padId)}` },
  });

  // 2. list_pads
  const listed = await acde.action('etherpad', 'list_pads', {});
  expect((listed as any).ok).toBe(true);
  const padIds = ((listed as any).output?.pads || []).map((p: any) => p.padId);
  expect(padIds).toContain(padId);

  // 3. get_pad_text (valid + missing pad error case)
  const fetched = await acde.action('etherpad', 'get_pad_text', { padId });
  expect((fetched as any).ok).toBe(true);
  expect((fetched as any).output.text).toContain('Initial AI pad body');

  const missing = await acde.action('etherpad', 'get_pad_text', { padId: 'nonexistent-pad-xyz' });
  expect(missing).toMatchObject({ error: { code: 'NOT_FOUND' } });

  // Open pad in UI, verify Manager AI operable controls have readable accessible names
  await openPadFromHome(app!, padId);
  await expect(app!.getByRole('button', { name: /bold/i })).toBeVisible();
  await expect(app!.getByRole('button', { name: /unordered list|bullet/i })).toBeVisible();
  await expect(app!.getByRole('button', { name: /ordered list|numbered/i })).toBeVisible();
  await expect(app!.getByRole('button', { name: /timeslider/i })).toBeVisible();
  await expect(app!.getByRole('button', { name: /import\/export/i })).toBeVisible();
  await expect(app!.getByRole('button', { name: 'Toggle Pad Directory' })).toBeVisible();
  await expect(app!.getByRole('button', { name: 'Insert Pad Template' })).toBeVisible();
  await expect(app!.getByRole('button', { name: 'Duplicate Pad' })).toBeVisible();
  await expect(app!.getByRole('button', { name: 'Export pad as Markdown' })).toBeVisible();
  await expect(app!.getByRole('button', { name: 'Open pad in new window' })).toBeVisible();

  // 4. set_pad_text -> verify open window UI live-updates via Socket.IO
  const updated = await acde.action('etherpad', 'set_pad_text', {
    padId,
    text: 'Synced from Manager AI action',
  });
  expect((updated as any).ok).toBe(true);
  await expect(app!.locator('#innerdocbody')).toContainText('Synced from Manager AI action', {
    timeout: 15000,
  });

  // 5. export_pad (txt, html, markdown)
  const expTxt = await acde.action('etherpad', 'export_pad', { padId, format: 'txt' });
  const expHtml = await acde.action('etherpad', 'export_pad', { padId, format: 'html' });
  const expMd = await acde.action('etherpad', 'export_pad', { padId, format: 'markdown' });
  expect((expTxt as any).output.content).toContain('Synced from Manager AI action');
  expect((expHtml as any).output.content).toContain('Synced from Manager AI action');
  expect((expMd as any).output.content).toContain('Synced from Manager AI action');

  // 6. send_chat_message -> verify open window receives chat message
  await app!.locator('#chaticon').click();
  const chatRes = await acde.action('etherpad', 'send_chat_message', {
    padId,
    text: 'AI action chat hello',
    authorName: 'ManagerAI',
  });
  expect(chatRes).toMatchObject({
    ok: true,
    output: { padId, text: 'AI action chat hello', authorName: 'ManagerAI' },
  });
  await expect(app!.locator('#chattext')).toContainText('AI action chat hello', { timeout: 15000 });

  const consoleErrors = await acde.console({ level: 'error' });
  expect(consoleErrors.entries).toHaveLength(0);
}, { timeout: 60000 });
