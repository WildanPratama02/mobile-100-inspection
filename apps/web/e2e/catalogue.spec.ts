import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { MasterData } from '@m100/shared';
import { DATABASE_ENV, REPO_ROOT } from './api/testApi';
import { expect, test } from './fixtures';
import { addPo, bar, choice, login, openFamily, pill, setQtyInspection } from './helpers';
import { undersized, crowdedPills } from './tap';

test.describe.configure({ mode: 'serial' });

// Seed the shipped workbook without archiving the old rows used by the other parallel specs.
// Each catalogue tablet receives the active new rows through the same master-data response shape.
test.beforeAll(() => {
  const url = process.env[DATABASE_ENV];
  if (!url || !new URL(url).pathname.startsWith('/m100_test_e2e_'))
    throw new Error('Expected the throw-away e2e database');
  const result = spawnSync(
    process.execPath,
    [
      join(REPO_ROOT, 'apps/api/dist/cli/import-master.js'),
      '--mapping',
      join(REPO_ROOT, 'reference/mapping/defect-mapping-ctq.xlsx'),
    ],
    {
      cwd: REPO_ROOT,
      env: { ...process.env, DATABASE_URL: url },
      encoding: 'utf8',
      windowsHide: true,
    },
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
});

async function switchCatalogue(page: Page) {
  await page.route('**/v1/master-data', async (route) => {
    const response = await route.fetch({
      headers: { ...route.request().headers(), 'if-none-match': '' },
    });
    const data = (await response.json()) as MasterData;
    data.areas = data.areas.filter((a) => /^\d/.test(a.id));
    data.families = data.families.filter((f) => /^\d/.test(f.id));
    data.defects = data.defects.filter((d) => /^\d/.test(d.id));
    data.map = data.map.filter((m) => /^\d/.test(m.areaId));
    data.version = 'ctq-e2e';
    await route.fulfill({
      response,
      json: data,
      headers: { ...response.headers(), etag: '"ctq-e2e"' },
    });
  });
}
async function start(page: Page) {
  await page.goto('/');
  await login(page, 'ANDI CONTOH');
  await addPo(page, '0903359388');
  await page.getByRole('button', { name: 'INSPECTION', exact: true }).click();
  await page.getByRole('button', { name: 'REWORK', exact: true }).click();
}
const upper = (page: Page) =>
  page
    .getByRole('group', { name: 'Pilih area sepatu' })
    .getByRole('button', { name: '300 UPPER', exact: true });
async function stitching(page: Page) {
  await upper(page).click();
  await page
    .getByRole('dialog', { name: 'UPPER', exact: true })
    .getByRole('button', { name: /320/ })
    .click();
  await choice(page, 'Stitch / Seam appearance').click();
}
const row = (page: Page, id: string) =>
  page
    .getByRole('region', { name: 'Pilihan' })
    .getByRole('button', { name: new RegExp(id.replaceAll('.', '\\.')) });

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 915, height: 412 },
  { width: 800, height: 1280 },
]) {
  test(`CTQ catalogue REWORK, B-GRADE, BACK, UNDO and reload at ${viewport.width}x${viewport.height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize(viewport);
    await switchCatalogue(page);
    await start(page);
    await expect(
      page.getByRole('group', { name: 'Pilih area sepatu' }).getByRole('button'),
    ).toHaveCount(10);
    await upper(page).click();
    const modal = page.getByRole('dialog', { name: 'UPPER', exact: true });
    await expect(modal.getByRole('button').filter({ hasText: /3[1-6]0/ })).toHaveCount(6);
    expect(await undersized(page)).toEqual([]);
    await modal.getByRole('button', { name: 'BATAL' }).click();
    await stitching(page);
    await expect(row(page, '320.01')).toContainText('not 9-10 stitches/inch');
    await row(page, '320.01').click();
    await row(page, '320.01').click();
    const history = page.getByRole('region', { name: 'Riwayat defect' }).getByRole('listitem');
    await expect(history).toHaveCount(1);
    await expect(history).toContainText('320.01');
    await expect(history).toContainText('not 9-10 stitches/inch');
    await expect(upper(page)).toContainText('2');
    await bar(page, 'UNDO').click();
    await expect(upper(page)).toContainText('1');
    await bar(page, 'BACK').click();
    await expect(choice(page, 'Stitch / Seam appearance')).toBeVisible();
    await bar(page, 'BACK').click();
    await expect(page.getByRole('dialog', { name: 'UPPER', exact: true })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'BATAL' }).click();
    await stitching(page);
    await page.reload();
    await expect(row(page, '320.01')).toBeVisible();
    await expect(history).toContainText('320.01');
    expect(await undersized(page)).toEqual([]);
    expect(await crowdedPills(page)).toEqual([]);
    await page.screenshot({ path: info.outputPath('ctq-tablet.png'), fullPage: true });
    await page.getByRole('button', { name: 'END INSPECTION', exact: true }).click();
    await page.getByRole('button', { name: 'B-GRADE', exact: true }).click();
    await pill(page, '100 PACKING AND LABELING').click();
    await choice(page, 'Inner box / Polybag').click();
    await row(page, '100.02').click();
    await expect(history).toContainText('100.02');
    await page.getByRole('button', { name: 'END INSPECTION', exact: true }).click();
    await bar(page, 'HOME').click();
    await setQtyInspection(page, 2);
    await expect(page.getByRole('region', { name: 'ALL DEFECT' })).toContainText(
      'WRONG STITCH LENGTH',
    );
  });
}

test('an old-catalogue session still shows its finding and submits after receiving the new catalogue', async ({
  page,
  sql,
  tablet,
}) => {
  await start(page);
  await openFamily(page, 'QUARTER', 'Medial Quarter', 'Stitching');
  await choice(page, 'BROKEN STITCHING/LOOSE STITCHING/SKIPPED STITCHING/OPEN SEAM').click();
  await switchCatalogue(page);
  await page.reload();
  const history = page.getByRole('region', { name: 'Riwayat defect' });
  await expect(history).toContainText('BROKEN STITCHING');
  await expect(history).toContainText('Medial Quarter');
  await page.getByRole('button', { name: 'END INSPECTION', exact: true }).click();
  await bar(page, 'HOME').click();
  await setQtyInspection(page, 1);
  await page.getByRole('button', { name: 'SUBMIT PO', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Submit PO', exact: true });
  await confirm.getByRole('button', { name: 'KIRIM', exact: true }).click();
  await expect
    .poll(async () =>
      Number(
        (
          await sql<{ n: string }>(
            "SELECT count(*)::text n FROM submissions s JOIN devices d ON d.id = s.device_id JOIN submission_findings f ON f.submission_id = s.id WHERE d.label = $1 AND f.defect_id = 'D035'",
            [tablet.label],
          )
        ).rows[0]!.n,
      ),
    )
    .toBeGreaterThan(0);
});
