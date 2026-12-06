import { test, expect } from 'acdev/test';

test('Day 1 Check: create pad, type into contentEditable editor, bold and list formatting', async ({ app }) => {
  await expect(app!).toBeOpen();

  // Wait for index page to load
  const padInput = app!.locator('#padname');
  await expect(padInput).toBeVisible({ timeout: 15000 });

  // Create/open a pad
  const padName = 'day1check';
  await padInput.fill(padName);
  await app!.locator('#go2Name button[type="submit"]').click();

  // Wait for editor toolbar & initialized container
  await expect(app!.locator('#editbar')).toBeVisible({ timeout: 15000 });
  await expect(app!.locator('#innerdocbody')).toBeVisible({ timeout: 15000 });

  // Focus innerdocbody and type text via keyboard
  await app!.locator('#innerdocbody').click();
  await app!.keyboard.press('Control+a');
  await app!.keyboard.press('Backspace');
  await app!.keyboard.type('Hello Dopame');

  // Verify text landed in innerdocbody
  await expect(app!.locator('#innerdocbody')).toContainText('Hello Dopame', { timeout: 10000 });

  // Test bold button (select text then toggle bold) and unordered list button
  await app!.keyboard.press('Enter');
  await app!.keyboard.type('BoldLine');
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
  await app!.keyboard.type('BulletItem');

  const html = await app!.evaluate<string>('document.getElementById("innerdocbody")?.innerHTML || ""');
  console.log('EDITOR HTML:', html);
  expect(html).toContain('Hello Dopame');
  expect(html).toContain('BoldLine');
  expect(html).toContain('BulletItem');
  expect(html).toMatch(/<b>|<strong/i);
  expect(html).toMatch(/<ul/i);
});
