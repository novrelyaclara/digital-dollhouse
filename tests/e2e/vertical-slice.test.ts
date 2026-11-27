/**
 * End-to-end: the full vertical slice in a real browser.
 * register → customise avatar → enter bedroom → create study activity → complete it →
 * bookshelf visibly changes → XP awarded → progress dashboard reflects it → refresh keeps room.
 * Requires `npm run build:client` (done by `npm run test:e2e`) and Playwright's Chromium.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type Page } from 'playwright';
import { createApp } from '../../src/server/app.ts';
import { openDatabase } from '../../src/server/db/database.ts';

describe('E2E vertical slice', () => {
  let browser: Browser;
  let page: Page;
  let base: string;
  let close: () => void;

  before(async () => {
    const db = openDatabase(':memory:');
    const app = createApp({ db, publicDir: join(process.cwd(), 'public') });
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    close = () => { app.server.closeAllConnections(); app.server.close(); db.close(); };
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  });
  after(async () => {
    await browser?.close();
    close?.();
  });

  it('register → avatar → study → bookshelf grows → XP → dashboard', async () => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.fill('input[name=displayName]', 'Edward');
    await page.fill('input[name=email]', `e2e${Date.now()}@example.com`);
    await page.fill('input[name=password]', 'password123');
    await page.click('button:has-text("Move in")');

    // Onboarding: name → avatar (change hair colour) → skip the rest.
    await page.click('button:has-text("Continue")');
    await page.getByRole('button', { name: 'Hair colour #B4506A' }).click();
    await page.click('button:has-text("Skip setup")');

    // Bedroom.
    const shelf = page.getByTestId('room-obj-bookshelf');
    await shelf.waitFor();
    assert.equal(await shelf.getAttribute('data-level'), '1');

    // Create and complete a study activity.
    await page.click('button:has-text("+ Activity")');
    await page.fill('input[placeholder="Study calculus"]', 'Study calculus');
    await page.locator('input[type=number]').first().fill('45');
    await page.click('button:has-text("Create activity")');
    await page.click('.list-item button:has-text("Complete")');
    await page.click('button:has-text("Done today")');
    await page.getByText('Achievement: First Step').waitFor();
    await page.click('button:has-text("Lovely")');

    await page.locator('[data-testid=room-obj-bookshelf][data-level="2"]').waitFor();
    await page.getByText('+57 XP').waitFor(); // 45 study XP + 12 routine XP

    // Refresh: room and progress persist.
    await page.reload();
    await shelf.waitFor();
    assert.equal(await shelf.getAttribute('data-level'), '2');

    await page.goto(`${base}/#/progress`);
    await page.getByText('Activities completed').waitFor();
    const log = await page.getByTestId('event-log').innerText();
    assert.match(log, /STUDY_SESSION_COMPLETED/);
    assert.match(log, /ROOM_OBJECT_UPGRADED/);
    assert.deepEqual(errors, []);
  });
});
