// SHAS of a PO on Home (ADR-028, FR-18, doc 05 §8.1, §14a): LIHAT SHAS opens the PDF in the app with pdf.js, page and
// zoom buttons work, closing returns to Home unchanged; a PO without SHAS shows the button disabled with its reason.
import { expect, test } from './fixtures';
import { addPo, login } from './helpers';
import { canvasDrawn, seedShas, SHAS_FILE, SHAS_ID, storedShasFiles } from './shas';
import { undersized } from './tap';

const PO = '0903359388';
const WITHOUT = 'CX-0902368685';
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 915, height: 412 },
  { width: 800, height: 1280 },
];

test('LIHAT SHAS shows the PO SHAS with page and zoom buttons and records nothing (AC-18.1, AC-18.5)', async ({
  page,
  sql,
}) => {
  await seedShas(sql, PO);
  await page.goto('/');
  await login(page, 'DEWI CONTOH');
  await addPo(page, PO);
  // Downloaded in the background right after Add PO (doc 03 §4.12).
  await expect.poll(() => storedShasFiles(page)).toBe(1);

  const info = page.getByLabel('Info PO');
  const resultsBefore = await page.getByRole('region', { name: 'Hasil' }).textContent();
  await info.getByRole('button', { name: 'LIHAT SHAS' }).click();
  const viewer = page.getByRole('dialog', { name: 'SHAS' });
  await expect(viewer.getByText('Halaman 1 dari 2')).toBeVisible();
  await expect(viewer).toContainText(PO);
  await expect(viewer).toContainText(SHAS_ID);
  await expect(viewer).toContainText(SHAS_FILE);
  await expect.poll(() => canvasDrawn(page)).toBe(true);

  await expect(viewer.getByRole('button', { name: 'SEBELUMNYA' })).toBeDisabled();
  await viewer.getByRole('button', { name: 'BERIKUTNYA' }).click();
  await expect(viewer.getByText('Halaman 2 dari 2')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'BERIKUTNYA' })).toBeDisabled();
  const width = await viewer.locator('canvas').evaluate((c) => c.getBoundingClientRect().width);
  await viewer.getByRole('button', { name: 'PERBESAR' }).click();
  await expect(viewer.getByText('150%')).toBeVisible();
  await expect
    .poll(() => viewer.locator('canvas').evaluate((c) => c.getBoundingClientRect().width))
    .toBeGreaterThan(width * 1.4);
  await expect.poll(() => canvasDrawn(page)).toBe(true);

  await viewer.getByRole('button', { name: 'Tutup' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Hasil' })).toHaveText(resultsBefore ?? '');
});

test('a PO without SHAS shows LIHAT SHAS disabled with its reason (AC-18.3)', async ({ page }) => {
  await page.goto('/');
  await login(page, 'DEWI CONTOH');
  await addPo(page, WITHOUT);
  const info = page.getByLabel('Info PO');
  await expect(info.getByText('SHAS belum tersedia untuk PO ini.')).toBeVisible();
  await expect(info.getByRole('button', { name: 'LIHAT SHAS' })).toBeDisabled();
});

test('LIHAT SHAS and the viewer keep every target at least 44 px in each layout (doc 05 §19)', async ({
  page,
  sql,
}) => {
  await seedShas(sql, PO);
  await page.goto('/');
  await login(page, 'DEWI CONTOH');
  await addPo(page, PO);
  await expect.poll(() => storedShasFiles(page)).toBe(1);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    expect(await undersized(page), `Home ${viewport.width}×${viewport.height}`).toEqual([]);
    await page.getByLabel('Info PO').getByRole('button', { name: 'LIHAT SHAS' }).click();
    const viewer = page.getByRole('dialog', { name: 'SHAS' });
    await expect(viewer.getByText('Halaman 1 dari 2')).toBeVisible();
    expect(await undersized(page), `S10 ${viewport.width}×${viewport.height}`).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow, 'no horizontal page scroll').toBe(false);
    await viewer.getByRole('button', { name: 'Tutup' }).click();
  }
});
