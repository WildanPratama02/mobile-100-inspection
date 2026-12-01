// The built app as a PWA: installable, and the whole Phase 1 flow with the network off after the first load
// (T1.8; NFR-04, doc 03 §4.1, doc 05 §18). Runs against `vite preview` (project "pwa" in playwright.config.ts).
import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  addPo,
  photoSource,
  bar,
  expectResults,
  expectAllDefect,
  login,
  logout,
  openFamily,
  outbox,
  choice,
  allDefect,
} from './helpers';

const PO = '0903359388';
const DEFECT = 'BROKEN STITCHING/LOOSE STITCHING/SKIPPED STITCHING/OPEN SEAM';

test.beforeEach(async ({ page }) => {
  // Desktop Chromium has the save dialog, which a test can't answer; the tablet's Chrome downloads.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
});

/** First online launch: waits until the service worker has precached the app shell and is active. */
async function firstLaunch(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

test('shows a way to reopen the app when the startup bundle is temporarily unavailable', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const mainScript = /\/assets\/index-[\w-]+\.js$/;
    await page.route(mainScript, (route) => route.fulfill({ status: 404 }));
    await page.goto('/');
    await expect(page.getByRole('status')).toHaveText('Membuka aplikasi inspeksi…');
    await page.unroute(mainScript);
    await page.getByRole('link', { name: 'Muat ulang aplikasi' }).click();
    await expect(
      page.getByText('Tablet ini belum terdaftar. Buka tautan setup dari admin.'),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test('is installable: manifest, icons and an active service worker', async ({ page }) => {
  await firstLaunch(page);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);

  const { errors, data } = await cdp.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  expect(JSON.parse(data!)).toMatchObject({
    name: 'PSI Inspection Report',
    short_name: 'PSI Inspection',
    display: 'standalone',
    orientation: 'landscape',
    start_url: '/',
  });
});

test('leaves /admin/ to the server, so a reload of the admin app never shows the tablet app', async ({
  page,
}) => {
  await firstLaunch(page);
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  // A route of the tablet app is answered by the service worker's fallback ...
  expect((await page.goto('/home'))?.fromServiceWorker()).toBe(true);
  // ... an admin route never is (doc 05 §20: the admin app has no service worker).
  for (const path of ['/admin', '/admin/', '/admin/submissions']) {
    const answer = await page.goto(path);
    expect(answer?.fromServiceWorker(), path).toBe(false);
  }
});

test('runs under the production headers of deploy/Caddyfile without a CSP violation (T4.1)', async ({
  page,
}) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`Refused to (CSP) ${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  const answer = await page.goto('/');
  const headers = answer!.headers();
  expect(headers['content-security-policy']).toBe(
    "default-src 'self'; img-src 'self' blob: data:; connect-src 'self'",
  );
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['cache-control']).toBe('no-cache');

  const sw = await page.request.get('/sw.js');
  expect(sw.headers()['cache-control']).toBe('no-cache');
  const asset = await page.evaluate(
    () => document.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/"]')!.src,
  );
  expect((await page.request.get(asset)).headers()['cache-control']).toBe(
    'public, max-age=31536000, immutable',
  );

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await login(page, 'DEWI CONTOH');
  await addPo(page, PO);
  expect(violations).toEqual([]);
});

test('after the first load, inspection, photos, results, export and SUBMIT PO work offline (NFR-04)', async ({
  page,
  context,
}) => {
  await firstLaunch(page);
  // Login and PO search need the network by design (U4, AC-13.3); everything after them must not.
  await login(page, 'DEWI CONTOH');
  await addPo(page, PO);

  await context.setOffline(true);
  // The app shell must all come from the precache; API calls fail offline by design and the app falls back to
  // what IndexedDB holds (doc 03 §4.1, AC-13.1).
  const failed: string[] = [];
  const apiTried: string[] = [];
  page.on('requestfailed', (request) =>
    (new URL(request.url()).pathname.startsWith('/v1/') ? apiTried : failed).push(request.url()),
  );
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  // Logged in from the cache after one online launch (T2.7), master data checked and kept.
  await expect(page.getByLabel('Akun')).toContainText('DEWI CONTOH');
  await expect.poll(() => apiTried.some((url) => url.endsWith('/v1/master-data'))).toBe(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'PO LIST' })).toContainText(PO);

  // Self-hosted fonts and the logo come from the precache.
  const assets = await page.evaluate(async () => {
    await document.fonts.ready;
    const logo = document.querySelector<HTMLImageElement>('img');
    return {
      fonts: ['Barlow Condensed', 'Barlow Semi Condensed', 'IBM Plex Mono'].filter(
        (family) =>
          ![...document.fonts].some((f) => f.family.includes(family) && f.status === 'loaded'),
      ),
      logo: logo?.complete && logo.naturalWidth > 0,
    };
  });
  expect(assets.fonts, 'fonts not loaded offline').toEqual([]);
  expect(assets.logo).toBe(true);

  // Defect screen (S6): REWORK with two defects; the shoe photo is precached too.
  await page.getByRole('button', { name: 'INSPECTION', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0),
      ),
    )
    .toBe(true);
  // PSI lv.2: two REWORK pairs, each ended by its defect tap (ADR-029).
  for (let pair = 0; pair < 2; pair++) {
    await page.getByRole('button', { name: 'REWORK', exact: true }).click();
    await openFamily(page, 'QUARTER', 'Medial Quarter', 'Stitching');
    await choice(page, DEFECT).click();
    await expect(page.getByRole('status')).toHaveText('Inspeksi selesai. 1 defect tercatat');
  }
  // PSI lv.2 counts the other 28 pairs with NO DEFECT (ADR-021).
  for (let i = 0; i < 28; i++)
    await page.getByRole('button', { name: 'NO DEFECT', exact: true }).click();
  await bar(page, 'HOME').click();

  // Home (S3): results and ALL DEFECT.
  await expectResults(page, {
    po: '10.002',
    inspection: '30',
    defect: '2',
    // ADR-021: A-Grade is the NO DEFECT taps.
    aGrade: '28',
    bGrade: '0',
    defectRate: '6,7%',
    passRate: '93,3%',
  });
  await expectAllDefect(page, [[DEFECT, 'MAJOR', 2]]);

  // Photo (S7), PSI lv.2.
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 900;
    const context2d = canvas.getContext('2d')!;
    context2d.fillStyle = 'teal';
    context2d.fillRect(0, 0, 1200, 900);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  });
  await allDefect(page).getByRole('button', { name: 'Foto wajib' }).click();
  const chooser = page.waitForEvent('filechooser');
  await photoSource(page, 'Ambil Foto');
  await (
    await chooser
  ).setFiles({ name: 'camera.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await expect(page.getByText('Foto tersimpan')).toBeVisible();

  // SUBMIT PO (S8) queues the submission.
  await page.getByRole('button', { name: 'SUBMIT PO' }).click();
  await page
    .getByRole('dialog', { name: 'Submit PO' })
    .getByRole('button', { name: 'KIRIM' })
    .click();
  await expect(page.getByText('Tersimpan. Menunggu koneksi.')).toBeVisible();
  await expect(page.getByLabel(/pengiriman menunggu/)).toHaveText('1');
  expect(await outbox(page)).toMatchObject([{ po: PO, state: 'waiting' }]);

  // Export PDF and Excel (FR-12) of the sealed submission load their code from the precache.
  for (const button of ['EXPORT PDF', 'EXPORT EXCEL'] as const) {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: button }).click();
    expect((await download).suggestedFilename()).toMatch(/^PSI_0903359388_\d{8}\.(pdf|xlsx)$/);
  }

  // Login (S2) shows its offline notice instead of failing.
  await logout(page);
  await expect(
    page.getByText('Login butuh koneksi. Hubungkan Wi-Fi, lalu coba lagi.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'LOGIN' })).toBeDisabled();

  expect(failed).toEqual([]);
});
