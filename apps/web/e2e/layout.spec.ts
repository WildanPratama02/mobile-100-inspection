// The three layouts of design-system/README.md and doc 05 §3, told apart by where the panes are (T1.8).
// Regular: landscape taller than 480 px. Compact: landscape 480 px or less. Stacked: portrait or 640 px or narrower.
import { type Locator, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addPo, bar, login, openFamily, choice } from './helpers';
import { undersized } from './tap';

type Layout = 'Regular' | 'Compact' | 'Stacked';

const LAYOUTS: Array<{ layout: Layout; width: number; height: number }> = [
  { layout: 'Regular', width: 1280, height: 800 },
  { layout: 'Compact', width: 915, height: 412 },
  { layout: 'Stacked', width: 800, height: 1280 },
];

const DEFECT = 'BROKEN STITCHING/LOOSE STITCHING/SKIPPED STITCHING/OPEN SEAM';

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  expect(b, `${locator.toString()} has a box`).not.toBeNull();
  return {
    left: b!.x,
    top: b!.y,
    right: b!.x + b!.width,
    bottom: b!.y + b!.height,
    width: b!.width,
  };
}

/** Tap sizes, no sideways scroll, and a screenshot to look at. */
async function common(page: Page, what: string) {
  expect(await undersized(page), what).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    `no sideways scroll: ${what}`,
  ).toBe(true);
  await page.screenshot({ path: `test-results/layout-${what}.png`, fullPage: true });
}

const pageScrolls = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);

for (const { layout, width, height } of LAYOUTS) {
  test(`${layout} at ${width}×${height}: Home and the Defect screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const viewportHeight = height;
    await page.goto('/');
    await login(page, 'DEWI CONTOH');
    await addPo(page, '0903359388');
    await addPo(page, 'CX-0902368685');

    // ---- Home (doc 05 §8.1) ----
    const poList = await box(page.getByRole('region', { name: 'PO LIST' }));
    const defects = await box(page.getByRole('region', { name: 'ALL DEFECT' }));
    const results = await box(page.getByRole('region', { name: 'Hasil' }));
    const add = await box(page.getByRole('button', { name: 'INSPECTION', exact: true }));
    const submit = await box(page.getByRole('button', { name: 'SUBMIT PO' }));
    const exportPdf = await box(page.getByRole('button', { name: 'EXPORT PDF' }));
    const pos = page
      .getByRole('region', { name: 'PO LIST' })
      .getByRole('button', { name: /^(0903359388|CX-)/ });
    const [po1, po2] = [await box(pos.nth(0)), await box(pos.nth(1))];
    const logo = page.locator('.home__header img');

    if (layout === 'Stacked') {
      // Info strip, PO list as a horizontal strip, results, ALL DEFECT; INSPECTION and SUBMIT PO in a bar at the
      // screen edge, the exports above the results.
      expect(po2.left, 'POs side by side').toBeGreaterThan(po1.right - 1);
      expect(Math.abs(po2.top - po1.top)).toBeLessThan(1);
      expect(poList.width).toBeGreaterThan(width * 0.9);
      expect(results.top).toBeGreaterThanOrEqual(poList.bottom - 1);
      expect(defects.top).toBeGreaterThanOrEqual(results.bottom - 1);
      expect(exportPdf.bottom).toBeLessThanOrEqual(results.top + 1);
      expect(Math.abs(add.top - submit.top)).toBeLessThan(1);
      expect(add.bottom).toBeGreaterThan(viewportHeight - 80);
      expect(add.bottom).toBeLessThanOrEqual(viewportHeight + 1);
    } else {
      // PO column on the left, ALL DEFECT in the middle, results on the right, the action row along the bottom.
      expect(po2.top, 'POs one under the other').toBeGreaterThan(po1.bottom - 1);
      expect(defects.left).toBeGreaterThanOrEqual(poList.right - 1);
      expect(results.left).toBeGreaterThanOrEqual(defects.right - 1);
      expect(poList.width / width).toBeGreaterThan(0.15);
      expect(poList.width / width).toBeLessThan(0.3);
      for (const button of [add, exportPdf, submit]) {
        expect(button.top).toBeGreaterThanOrEqual(Math.max(defects.bottom, results.bottom) - 1);
        expect(Math.abs(button.top - add.top)).toBeLessThan(1);
      }
      // INSPECTION is the wide one: under the PO column and into the ALL DEFECT column.
      expect(Math.abs(add.left - poList.left)).toBeLessThan(1);
      expect(add.right).toBeGreaterThan(defects.left);
      expect(add.width).toBeGreaterThan(exportPdf.width);
      expect(await pageScrolls(page), 'Home fits the screen').toBe(false);
    }
    // The header logo is hidden only in Compact (doc 05 §4a).
    if (layout === 'Compact') await expect(logo).toBeHidden();
    else await expect(logo).toBeVisible();
    await common(page, `home-${layout}`);

    // ---- Defect screen (doc 05 §11.1) ----
    await page.getByRole('button', { name: 'INSPECTION', exact: true }).click();
    await page.getByRole('button', { name: 'REWORK', exact: true }).click();
    await openFamily(page, 'QUARTER', 'Medial Quarter', 'Stitching');
    await choice(page, DEFECT).click();
    // PSI lv.2: the defect tap ends the pair (ADR-029).
    await expect(page.getByRole('status')).toHaveText('Inspeksi selesai. 1 defect tercatat');

    const shoe = await box(page.getByRole('region', { name: 'Area inspeksi' }));
    const side = await box(page.getByRole('region', { name: 'Input defect' }));
    const nav = await box(page.getByRole('navigation', { name: 'Navigasi input defect' }));
    const history = await box(page.getByRole('region', { name: 'Riwayat defect' }));

    if (layout === 'Stacked') {
      // Shoe map on top, then the list and history; the bar stays at the screen edge.
      expect(side.top).toBeGreaterThanOrEqual(shoe.bottom - 1);
      expect(shoe.width).toBeGreaterThan(width * 0.9);
      expect(Math.abs(nav.bottom - viewportHeight)).toBeLessThan(1);
      await page.mouse.wheel(0, 2000);
      const scrolled = await box(page.getByRole('navigation', { name: 'Navigasi input defect' }));
      expect(Math.abs(scrolled.bottom - viewportHeight)).toBeLessThan(1);
    } else {
      // Shoe map pane about 56% on the left; list, history and BACK / HOME / UNDO on the right.
      expect(side.left).toBeGreaterThanOrEqual(shoe.right - 1);
      expect(shoe.width / width).toBeGreaterThan(0.5);
      expect(shoe.width / width).toBeLessThan(0.62);
      expect(nav.top).toBeGreaterThanOrEqual(history.bottom - 1);
      expect(Math.abs(nav.bottom - side.bottom)).toBeLessThan(2);
      expect(await pageScrolls(page), 'Defect screen fits the screen').toBe(false);
    }
    // The area grid replaces the former shoe map (T10.6), and also renders legacy areas.
    const grid = page.getByRole('group', { name: 'Pilih area sepatu' });
    const pills = grid.getByRole('button');
    await expect(pills.filter({ hasText: 'TONGUE' })).toBeVisible();
    const gridBox = await box(grid);
    expect(gridBox.left).toBeGreaterThanOrEqual(shoe.left);
    expect(gridBox.right).toBeLessThanOrEqual(shoe.right + 1);
    await common(page, `defect-${layout}`);
    await bar(page, 'HOME').click();

    const reworkQty = page.getByRole('button', { name: 'Ubah INSPECTION REWORK QTY' });
    const qtyEditor = page.getByRole('dialog', { name: 'Ubah INSPECTION REWORK QTY' });
    const qtyPad = qtyEditor.getByRole('group', { name: 'Jumlah defect yang dipilih' });
    await reworkQty.click();
    await qtyPad.getByRole('button', { name: 'HAPUS', exact: true }).click();
    await qtyPad.getByRole('button', { name: '2', exact: true }).click();
    await qtyEditor.getByRole('button', { name: 'SIMPAN', exact: true }).click();
    await expect(reworkQty).toContainText('2');
    await reworkQty.click();
    await qtyPad.getByRole('button', { name: 'HAPUS', exact: true }).click();
    await qtyPad.getByRole('button', { name: '1', exact: true }).click();
    await qtyEditor.getByRole('button', { name: 'HAPUS DAN SIMPAN' }).click();
    await expect(reworkQty).toContainText('1');

    const manage = page.getByRole('button', { name: /^Ubah atau hapus defect/ });
    const target = await box(manage);
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.bottom - target.top).toBeGreaterThanOrEqual(44);
    await manage.click();
    const editor = page.getByRole('dialog', { name: 'Ubah atau hapus defect' });
    await editor.getByLabel('Jenis inspeksi').selectOption('B-GRADE');
    await editor.getByRole('button', { name: 'SIMPAN' }).click();
    await expect(page.getByText('Defect diperbarui.')).toBeVisible();
    await manage.click();
    await editor.getByRole('button', { name: 'Ubah QTY DEFECT' }).click();
    const findingQty = page.getByRole('dialog', { name: 'Ubah QTY DEFECT' });
    await findingQty.getByRole('button', { name: 'HAPUS', exact: true }).click();
    await findingQty.getByRole('button', { name: '2', exact: true }).click();
    await findingQty.getByRole('button', { name: 'SIMPAN' }).click();
    await expect(page.getByRole('button', { name: 'Ubah Qty B-Grade' })).toContainText('2');
    // PSI lv.2 (ADR-029): the second finding is a pair of its own, so HAPUS DEFECT removes one pair at a time.
    const confirmation = page.getByRole('alertdialog', { name: 'Hapus temuan defect?' });
    for (const left of ['1', null]) {
      await manage.click();
      await editor.getByRole('button', { name: 'HAPUS DEFECT' }).click();
      await expect(confirmation).toContainText('B-GRADE');
      await confirmation.getByRole('button', { name: 'HAPUS', exact: true }).click();
      if (left) {
        await expect(page.getByRole('button', { name: 'Ubah Qty B-Grade' })).toContainText(left);
      }
    }
    await expect(page.getByText('Belum ada defect', { exact: true })).toBeVisible();
  });
}
