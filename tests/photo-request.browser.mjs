// Exercise the guest page with synthetic transfers. An existing Next server can verify its production rewrite and security headers.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { test, before, after } from 'node:test';
import { chromium, webkit } from '@playwright/test';
const root = path.resolve(import.meta.dirname, '../public');
const relay = 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/trip-photo-requests';
let server, origin;
before(async () => {
  if (process.env.AWG_PHOTO_TEST_ORIGIN) {
    origin = process.env.AWG_PHOTO_TEST_ORIGIN;
    return;
  }
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname === '/photos' ? '/photos/invite.html' : url.pathname;
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(404).end(); return; }
    const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css',
      '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server && new Promise(resolve => server.close(resolve)));

for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
  test(`${engine} sends selected photos and retries only the missing receipt`, async () => {
    const browser = await browserType.launch(engine === 'chromium' && process.env.CHROME_CHANNEL ?
      {channel: process.env.CHROME_CHANNEL} : {});
    try {
      const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true });
      const ids = [];
      let closed = false;
      await page.route('**/photos/relay.json', route => route.fulfill({ json: { production: relay } }));
      await page.route(relay + '*', async route => {
        const request = route.request();
        if (request.method() === 'OPTIONS') return route.fulfill({ headers: {
          'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': '*' } });
        if (request.url().endsWith('?action=upload')) {
          assert.equal(request.headers()['content-type'], 'image/jpeg');
          assert.equal(decodeURIComponent(request.headers()['x-sender-name']), 'June');
          ids.push(request.headers()['x-photo-id']);
          return ids.length === 2 ? route.fulfill({ status: 503 }) :
            route.fulfill({ json: { expiresAt: '2026-12-28T12:00:00Z' } });
        }
        return closed ? route.fulfill({ status: 410 }) : route.fulfill({ json: { tripTitle: 'Coastal trip', startDate: '2026-11-20', endDate: '2026-11-24', ownerName: 'Alex' } });
      });
      await page.goto(origin + '/photos#production/' + 'A'.repeat(43));
      await page.getByRole('button', { name: 'Choose photos', exact: true }).waitFor();
      assert.equal(await page.locator('#occasion').innerText(), 'Coastal trip');
      assert.match(await page.locator('#dates').innerText(), /20.*24/);
      const sample = await readFile(path.join(root, 'app-icon.png'));
      await page.locator('#files').setInputFiles(['one.png', 'two.png'].map(name =>
        ({ name, buffer: sample, mimeType: 'image/png' })));
      const thumbnail = await page.getByRole('button', { name: 'Remove photo 1' }).boundingBox();
      const nameField = await page.getByLabel('Your name or nickname').boundingBox();
      assert.ok(thumbnail && nameField && thumbnail.y + thumbnail.height <= nameField.y);
      assert.equal(await page.getByRole('button', { name: 'Add photos', exact: true }).isVisible(), true);
      await page.locator('#name').fill('A'.repeat(61));
      await page.locator('#send').click();
      await page.getByText('Use a name or nickname up to 60 characters.').waitFor();
      assert.equal(ids.length, 0);
      await page.locator('#name').fill('June');
      assert.equal(await page.locator('#consent').innerText(), 'Alex will receive a copy of each photo to keep and use in their trip book. Uncollected uploads expire after 72 hours.');
      await page.locator('#send').click();
      await page.getByRole('button', { name: 'Retry 1 photo', exact: true }).click();
      await page.locator('#again').waitFor();
      assert.equal(ids.length, 3);
      assert.notEqual(ids[0], ids[1]);
      assert.equal(ids[1], ids[2]);
      assert.equal(await page.getByRole('heading', { name: 'Sent 2 photos to Alex' }).isVisible(), true);
      assert.match(await page.locator('#receipt-detail').innerText(), /Alex can save them until/);
      assert.equal(await page.locator('#receipt-title').evaluate(node => node === document.activeElement), true);
      await page.locator('#again').click();
      assert.equal(await page.locator('#name').inputValue(), 'June');
      await page.locator('#files').setInputFiles(Array.from({ length: 21 }, (_, i) =>
        ({ name: `photo-${i}.png`, buffer: sample, mimeType: 'image/png' })));
      const thumbnails = page.locator('#selection li');
      assert.equal(await thumbnails.count(), 6);
      const send = page.getByRole('button', { name: 'Send 21 photos' });
      const bounds = await send.boundingBox();
      assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= page.viewportSize().height);
      await page.getByRole('button', { name: 'Show all 21 selected photos' }).click();
      assert.equal(await thumbnails.count(), 21);
      await page.locator('#selection-toggle').click();
      assert.equal(await thumbnails.count(), 6);
      closed = true;
      await page.reload();
      await page.getByRole('heading', { name: 'This request is closed' }).waitFor();
      assert.equal(await page.locator('#choose').isVisible(), false);
    } finally { await browser.close(); }
  });
}
