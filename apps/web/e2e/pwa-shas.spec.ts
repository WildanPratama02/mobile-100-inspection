// The SHAS viewer of the built app offline (ADR-028, AC-18.2, doc 03 §4.12): after one online launch the PDF, pdf.js,
// its worker and its standard fonts come from IndexedDB and the precache, under the production
// Content-Security-Policy of `vite preview`. Runs in project "pwa" (playwright.config.ts).
import { expect, test } from './fixtures';
import { addPo, login } from './helpers';
import { canvasDrawn, seedShas, storedShasFiles } from './shas';

const PO = '0903359388';

test('a downloaded SHAS opens offline, drawn by the precached pdf.js without a CSP error (AC-18.2)', async ({
  page,
  context,
  sql,
}) => {
  await seedShas(sql, PO);
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await login(page, 'DEWI CONTOH');
  await addPo(page, PO);
  await expect.poll(() => storedShasFiles(page)).toBe(1);

  await context.setOffline(true);
  const failed: string[] = [];
  const csp: string[] = [];
  page.on('requestfailed', (request) => {
    if (!new URL(request.url()).pathname.startsWith('/v1/')) failed.push(request.url());
  });
  page.on('console', (message) => {
    if (/Content.Security.Policy|Refused to/i.test(message.text())) csp.push(message.text());
  });
  await page.reload();
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();

  const button = page.getByLabel('Info PO').getByRole('button', { name: 'LIHAT SHAS' });
  await expect(button).toBeEnabled();
  await button.click();
  const viewer = page.getByRole('dialog', { name: 'SHAS' });
  await expect(viewer.getByText('Halaman 1 dari 2')).toBeVisible();
  await expect.poll(() => canvasDrawn(page)).toBe(true);
  await viewer.getByRole('button', { name: 'BERIKUTNYA' }).click();
  await expect(viewer.getByText('Halaman 2 dari 2')).toBeVisible();
  await expect.poll(() => canvasDrawn(page)).toBe(true);

  expect(failed, 'app files not in the precache').toEqual([]);
  expect(csp, 'Content-Security-Policy errors').toEqual([]);
});
