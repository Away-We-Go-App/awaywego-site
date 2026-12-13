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
      '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
      '.mp4': 'video/mp4', '.webp': 'image/webp', '.woff2': 'font/woff2' };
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
  test(`${engine} reports confirmed progress with reduced motion, a rate limit and blocked video`, async t => {
    const browser = await browserType.launch(engine === 'chromium' && process.env.CHROME_CHANNEL ?
      { channel: process.env.CHROME_CHANNEL } : {});
    const release = Promise.withResolvers();
    t.after(() => { release.resolve(); return browser.close(); });
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, reducedMotion: 'reduce' });
    page.setDefaultTimeout(8000);
    const attempts = [];
    let mediaRequested = false;
    await page.route('**/photos/postboy.mp4', route => { mediaRequested = true; return route.abort(); });
    await page.route('**/photos/relay.json', route => route.fulfill({ json: { production: relay } }));
    await page.route(relay + '*', async route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
      if (req.url() === relay) return route.fulfill({ json: { tripTitle: 'T'.repeat(80) } });
      attempts.push(req.headers()['x-photo-id']);
      if (attempts.length === 2) return route.fulfill({ status: 429, headers: {
        'Retry-After': '2', 'Access-Control-Expose-Headers': 'Retry-After' } });
      if (attempts.length === 3) await release.promise;
      return route.fulfill({ json: { expiresAt: '2027-01-31T12:00:00Z' } });
    });
    await page.goto(origin + '/photos#production/' + 'C'.repeat(43));
    await page.locator('#choose').waitFor();
    const files = ['first.png', 'second.png'].map(name => ({ name, mimeType: 'image/png' }));
    const buffer = await readFile(path.join(root, 'app-icon.png'));
    await page.locator('#files').setInputFiles(files.map(file => ({ ...file, buffer })));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('#name').fill('June');
    await page.locator('#send').click();
    await page.getByText(/1 of 2 photos sent. Sending will resume at/).waitFor();
    assert.equal(await page.locator('#progress').getAttribute('value'), '1');
    assert.equal(mediaRequested, false);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await page.locator('video').getAttribute('src'), null, 'no movie during a pause');
    await page.waitForFunction(() => document.querySelector('video').error);
    assert.equal(mediaRequested, true);
    assert.equal(await page.locator('video').isVisible(), false);
    assert.equal(await page.locator('#message').innerText(), '1 of 2 photos sent');
    assert.equal(await page.locator('#again').isVisible(), false);
    release.resolve();
    await page.getByText('Sent 2 photos to the organizer').waitFor();
    assert.equal(attempts.length, 3);
    assert.equal(attempts[1], attempts[2]);
  });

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

  test(`${engine} keeps files with their invitation and recovers partial batches`, async () => {
    const browser = await browserType.launch(engine === 'chromium' && process.env.CHROME_CHANNEL ?
      { channel: process.env.CHROME_CHANNEL } : {});
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 693 }, isMobile: true });
      const first = 'A'.repeat(43), second = 'B'.repeat(43);
      const sample = await readFile(path.join(root, 'app-icon.png'));
      const select = (...names) => page.locator('#files').setInputFiles(names.map(name =>
        ({ name, buffer: sample, mimeType: 'image/png' })));
      const attempts = [];
      let failure;
      await page.route('**/photos/relay.json', route => route.fulfill({ json: { production: relay } }));
      await page.route(relay + '*', async route => {
        const req = route.request();
        if (req.method() === 'OPTIONS') return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
        if (!req.url().endsWith('?action=upload')) {
          return route.fulfill({ json: req.postDataJSON().token === first
            ? { tripTitle: 'Trip with Alex', ownerName: 'Alex' }
            : { tripTitle: 'Trip with June', ownerName: 'June' } });
        }
        attempts.push({ token: req.headers()['x-request-token'], id: req.headers()['x-photo-id'] });
        if (attempts.length > 1 && failure) return route.fulfill(failure);
        return route.fulfill({ json: { expiresAt: '2026-12-28T12:00:00Z' } });
      });

      await page.goto(origin + '/photos#production/' + first);
      await page.getByRole('heading', { name: 'Trip with Alex' }).waitFor();
      await select('for-alex.png');
      await page.locator('#name').fill('Taylor');
      await page.evaluate(hash => { location.hash = hash; }, 'production/' + second);
      await page.getByRole('heading', { name: 'Trip with June' }).waitFor({ timeout: 5_000 });
      assert.equal(await page.locator('#selection li').count(), 0);
      assert.equal(await page.locator('#name').inputValue(), '');
      assert.equal(attempts.length, 0);

      await select('first.png', 'second.png', 'third.png');
      await page.locator('#name').fill('Taylor');
      failure = { status: 503, json: {} };
      await page.getByRole('button', { name: 'Send 3 photos' }).click();
      await page.getByRole('button', { name: 'Retry 2 photos' }).waitFor();
      assert.equal(attempts.length, 2);
      assert.ok(attempts.every(item => item.token === second));
      assert.match(await page.getByRole('status').innerText(), /connection|temporarily unavailable/i);
      await page.getByRole('button', { name: 'Remove photo 3' }).click();
      await page.getByRole('button', { name: 'Remove photo 2' }).click();
      await page.getByRole('heading', { name: 'Sent 1 photo to June' }).waitFor({ timeout: 5_000 });
      assert.match(await page.locator('#receipt-detail').innerText(), /1 removed photo may have arrived/);
      assert.equal(await page.locator('#receipt-title').evaluate(node => node === document.activeElement), true);
      await page.getByRole('button', { name: 'Send more photos' }).click();

      await select('expired.png');
      failure = { status: 409, json: { code: 'photo_expired', error: 'Photo expired. Remove it and add it again to send a new copy.' } };
      await page.getByRole('button', { name: 'Send 1 photo' }).click();
      await page.getByRole('status').getByText(/remove it and add it again/i).waitFor({ timeout: 5_000 });
      assert.equal(await page.locator('#send').isDisabled(), true);
      await page.getByRole('button', { name: 'Remove photo 1' }).click();
      assert.equal(await page.getByRole('status').isVisible(), false);
      assert.equal(await page.locator('#choose').evaluate(node => node === document.activeElement), true);
      await select('expired.png');
      failure = { status: 413, json: { error: 'This photo request is full.' } };
      await page.getByRole('button', { name: 'Send 1 photo' }).click();
      await page.getByRole('status').getByText(/request is full/i).waitFor({ timeout: 5_000 });
      assert.notEqual(attempts.at(-1).id, attempts.at(-2).id);
      failure = { status: 410, json: {} };
      await page.getByRole('button', { name: 'Retry 1 photo' }).click();
      await page.getByText(/ask the organizer for a new link/i).first().waitFor({ timeout: 5_000 });
      assert.equal(await page.locator('#request').isVisible(), false);
      assert.equal(await page.locator('#intro').isVisible(), false);
      await page.goto(origin + '/photos#staging/' + first);
      await page.getByRole('heading', { name: 'Photo requests unavailable' }).waitFor();
      assert.equal(await page.locator('#choose').isVisible(), false);

      await page.goto(origin + '/photos#production/' + first);
      await page.getByRole('heading', { name: 'Trip with Alex' }).waitFor();
      await select('for-alex.png');
      await page.locator('#name').fill('Taylor');
      // Switch invitations while JPEG preparation completes, before hashchange dispatches its reload.
      await page.evaluate(nextHash => {
        const nativeToBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (callback, ...options) {
          nativeToBlob.call(this, blob => { location.hash = nextHash; callback(blob); }, ...options);
        };
        const originalHash = location.hash;
        const nativeFetch = window.fetch;
        window.fetch = (...args) => {
          if (originalHash !== location.hash && String(args[0]).endsWith('?action=upload')) {
            sessionStorage.setItem('cross-invite-upload-attempted', 'true');
          }
          return nativeFetch(...args);
        };
      }, 'production/' + second);
      await page.getByRole('button', { name: 'Send 1 photo' }).click();
      await page.getByRole('heading', { name: 'Trip with June' }).waitFor({ timeout: 5_000 });
      assert.equal(await page.evaluate(() => sessionStorage.getItem('cross-invite-upload-attempted')), null);
    } finally { await browser.close(); }
  });
}
