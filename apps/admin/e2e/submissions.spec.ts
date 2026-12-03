// A1 / A1b — the submissions table, detail, photos, CSV export and deletion.
import {
  copyAsPre0007,
  defectName,
  expect,
  problem,
  sendSubmission,
  signIn,
  test,
} from './fixtures';
import { readFile } from 'node:fs/promises';

for (const rule of ['ADR-008', 'ADR-019'] as const) {
  test(`${rule}: a submission from a tablet is listed, opens its detail and its photos`, async ({
    page,
    account,
    sql,
  }) => {
    const sent = await sendSubmission(sql, rule);
    const manual = rule === 'ADR-019';
    const ruleLabel = manual ? 'Qty Inspection diisi PSI' : 'Hitung per tap (NO DEFECT)';
    await signIn(page, account);

    // Default filter: today (WIB). Narrow to the PO so other tests' rows don't matter.
    await page.getByLabel('PO', { exact: true }).fill(sent.po);
    await page.getByRole('button', { name: 'TAMPILKAN' }).click();
    const row = page.getByRole('row').filter({ hasText: sent.displayNo });
    await expect(row).toContainText('DEWI CONTOH');
    await expect(row).toContainText('F 3 / F3-10');
    // The saved counting rule determines the totals; the admin must never recalculate legacy rows.
    await expect(row.getByRole('cell')).toHaveText([
      sent.displayNo,
      /WIB$/,
      /DEWI CONTOH\s+PSI lv\.2/,
      'F 3 / F3-10',
      sent.po,
      manual ? '30' : '6',
      '3',
      manual ? '27' : '3',
      '1',
      manual ? '90,0%' : '50,0%',
      manual ? '10,0%' : '50,0%',
      '2',
      ruleLabel,
    ]);

    // The CSV link carries the filter (A14).
    const csv = page.getByRole('link', { name: 'EXPORT CSV' });
    await expect(csv).toHaveAttribute('href', new RegExp(`po=${sent.po}`));
    const download = page.waitForEvent('download');
    await csv.click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^m100-submissions-.*\.csv$/);
    const text = await readFile(await file.path(), 'utf8');
    const [header, ...lines] = text
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    const columns = header!.split(',');
    const cells = lines.find((line) => line.includes(sent.id))!.split(',');
    expect(cells[columns.indexOf('counting_rule')]).toBe(rule);
    expect(cells[columns.indexOf('qty_no_defect')]).toBe(manual ? '' : '3');

    await row.getByRole('link', { name: sent.displayNo }).click();
    await expect(page.getByRole('heading', { name: sent.displayNo })).toBeVisible();
    const fact = (label: string) =>
      page.getByText(label, { exact: true }).locator('..').locator('dd');
    await expect(fact('Aturan hitung')).toHaveText(ruleLabel);
    await expect(fact('QTY INSPECTION')).toHaveText(manual ? '30' : '6');
    await expect(fact('INSPECTION REWORK QTY')).toHaveText('2');
    await expect(fact('REWORK AND APPROVED')).toHaveText('—');
    await expect(fact('B-GRADE (pasang)')).toHaveText('1');
    // A fresh PSI lv.2 payload without `photoRule` stores TOP5 (the legacy Top 5 rule); only rows
    // sealed before migration 0007 have NULL and display "—" (doc 04 A19).
    await expect(fact('Aturan foto')).toHaveText('TOP5');
    await expect(fact('A-Grade')).toHaveText(manual ? '27' : '3');
    if (manual) await expect(page.getByText('NO DEFECT', { exact: true })).toHaveCount(0);
    else await expect(fact('NO DEFECT')).toHaveText('3');
    await expect(page.getByText(defectName('D035')).first()).toBeVisible();
    const findings = page.getByRole('region', { name: 'Temuan' });
    await expect(findings.getByRole('row')).toHaveCount(3);
    await expect(findings.getByRole('row').nth(1)).toContainText('REWORK');
    await expect(findings.getByRole('row').nth(2)).toContainText('B-GRADE');

    // Photo strip through GET /admin/photos/{id}; a click opens the large view.
    const thumbs = page.getByRole('button', { name: /^Foto D0/ });
    await expect(thumbs).toHaveCount(2);
    const src = await thumbs.first().locator('img').getAttribute('src');
    const answer = await page.request.get(src!);
    expect(answer.status()).toBe(200);
    expect(answer.headers()['content-type']).toBe('image/jpeg');
    await thumbs.first().click();
    const large = page.getByRole('dialog', { name: /^Foto D0/ });
    await expect(large.getByRole('img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(large).toHaveCount(0);
    await expect(thumbs.first()).toBeFocused();

    await expect(page.getByRole('button', { name: 'HAPUS SUBMISSION' })).toBeVisible();
    await expect(page.getByText('Belum ada catatan audit untuk submission ini.')).toBeVisible();

    // Back to the list keeps the filter in the URL.
    await page.goBack();
    await expect(page.getByLabel('PO', { exact: true })).toHaveValue(sent.po);
  });
}

test('an Admin can confirm a submission deletion with a reason and see it in the audit log', async ({
  page,
  account,
  sql,
}) => {
  const sent = await sendSubmission(sql, 'ADR-019');
  await signIn(page, account);
  await page.getByLabel('PO', { exact: true }).fill(sent.po);
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  await page.getByRole('link', { name: sent.displayNo }).click();

  const remove = page.getByRole('button', { name: 'HAPUS SUBMISSION' });
  await remove.click();
  const dialog = page.getByRole('alertdialog', { name: `Hapus ${sent.displayNo}?` });
  await expect(dialog).toContainText(sent.po);
  await expect(dialog.getByRole('button', { name: 'HAPUS', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'BATAL' }).click();
  await expect(remove).toBeFocused();
  await expect(page.getByRole('heading', { name: sent.displayNo })).toBeVisible();

  await remove.click();
  const reason = 'Duplikat pengiriman';
  await dialog.getByLabel('Alasan penghapusan').fill(reason);
  await dialog.getByRole('button', { name: 'HAPUS', exact: true }).click();
  await expect(page.getByText(`Submission ${sent.displayNo} dihapus.`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Submission', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: sent.displayNo })).toHaveCount(0);

  await page.getByRole('link', { name: 'Audit log', exact: true }).click();
  const auditRow = page.getByRole('row').filter({ hasText: sent.displayNo });
  await expect(auditRow).toContainText('submission.delete');
  await expect(auditRow).toContainText(reason);
});

test('ADR-022: a new PSI lv.2 row shows REWORK AND APPROVED, the photo rule ALL and every photo; the title is the app title', async ({
  page,
  account,
  sql,
}) => {
  // A PSI lv.2 session after ADR-022 sends tapped counts (ADR-008 calculation, ADR-021), `photoRule: 'ALL'` and
  // one photo for each of its seven defects, more than the Top 5 (ADR-022 decision 3).
  const extraDefects = ['D003', 'D010', 'D020', 'D049', 'D071'];
  const sent = await sendSubmission(sql, 'ADR-008', {
    reworkApproved: 1,
    photoRule: 'ALL',
    extraDefects,
    noDefect: 20,
  });
  await signIn(page, account);
  await expect(page).toHaveTitle('PSI Inspection Admin');
  await expect(
    page.getByRole('link', { name: 'PSI Inspection Admin, ke Submission' }),
  ).toBeVisible();

  await page.getByLabel('PO', { exact: true }).fill(sent.po);
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  const fact = (label: string) =>
    page.getByText(label, { exact: true }).locator('..').locator('dd');
  const row = page.getByRole('row').filter({ hasText: sent.displayNo });
  await row.getByRole('link', { name: sent.displayNo }).click();
  await expect(page.getByRole('heading', { name: sent.displayNo })).toBeVisible();
  await expect(fact('Aturan hitung')).toHaveText('Hitung per tap (NO DEFECT)');
  await expect(fact('QTY INSPECTION')).toHaveText('23');
  await expect(fact('NO DEFECT')).toHaveText('20');
  await expect(fact('INSPECTION REWORK QTY')).toHaveText('2');
  await expect(fact('REWORK AND APPROVED')).toHaveText('1');
  await expect(fact('B-GRADE (pasang)')).toHaveText('1');
  await expect(fact('Aturan foto')).toHaveText('ALL');

  // The Top 5 block stops at five defects; the photo strip lists every stored photo, one per defect.
  await expect(page.locator('.adm-top5 .m100-t5')).toHaveCount(5);
  const thumbs = page.getByRole('button', { name: /^Foto D0/ });
  await expect(thumbs).toHaveCount(sent.defects.length);
  expect(sent.defects).toHaveLength(7);
  for (const defectId of sent.defects) {
    const thumb = page.getByRole('button', { name: new RegExp(`^Foto ${defectId} `) });
    await expect(thumb).toHaveCount(1);
    const src = await thumb.locator('img').getAttribute('src');
    const answer = await page.request.get(src!);
    expect(answer.status()).toBe(200);
    expect(answer.headers()['content-type']).toBe('image/jpeg');
  }
  await thumbs.last().click();
  await expect(page.getByRole('dialog', { name: /^Foto D0/ }).getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(thumbs.last()).toBeFocused();
});

test('older rows show "—" for REWORK AND APPROVED and the photo rule; PSI lv.1 shows no photo rule', async ({
  page,
  account,
  sql,
}) => {
  // A PSI lv.2 row sealed before migration 0007: both ADR-022 columns NULL, its photos stored under the Top 5 rule.
  const old = await copyAsPre0007(sql, await sendSubmission(sql, 'ADR-008'));
  // A PSI lv.1 row (ADR-019) sealed before ADR-022, and one sealed after it with an approval.
  const lv1Old = await sendSubmission(sql, 'ADR-019', { level: 'PSI lv.1' });
  const lv1New = await sendSubmission(sql, 'ADR-019', { level: 'PSI lv.1', reworkApproved: 1 });
  await signIn(page, account);
  const fact = (label: string) =>
    page.getByText(label, { exact: true }).locator('..').locator('dd');
  const open = async (sent: { id: string; displayNo: string }) => {
    await page.goto(`/admin/submissions/${sent.id}`);
    await expect(page.getByRole('heading', { name: sent.displayNo })).toBeVisible();
  };

  await open(old);
  await expect(fact('Aturan hitung')).toHaveText('Hitung per tap (NO DEFECT)');
  await expect(fact('INSPECTION REWORK QTY')).toHaveText('2');
  await expect(fact('REWORK AND APPROVED')).toHaveText('—');
  await expect(fact('Aturan foto')).toHaveText('—');
  const thumbs = page.getByRole('button', { name: /^Foto D0/ });
  await expect(thumbs).toHaveCount(old.defects.length);
  for (const defectId of old.defects) {
    const thumb = page.getByRole('button', { name: new RegExp(`^Foto ${defectId} `) });
    const answer = await page.request.get((await thumb.locator('img').getAttribute('src'))!);
    expect(answer.status()).toBe(200);
  }

  await open(lv1Old);
  await expect(fact('Aturan hitung')).toHaveText('Qty Inspection diisi PSI');
  await expect(fact('REWORK AND APPROVED')).toHaveText('—');
  await expect(fact('Aturan foto')).toHaveText('—');
  await expect(page.getByRole('button', { name: /^Foto D0/ })).toHaveCount(0);

  await open(lv1New);
  await expect(fact('REWORK AND APPROVED')).toHaveText('1');
  await expect(fact('Aturan foto')).toHaveText('—');
  await expect(page.getByRole('button', { name: /^Foto D0/ })).toHaveCount(0);
});

test('the same list distinguishes manual quantities from legacy tap counts', async ({
  page,
  account,
  sql,
}) => {
  const legacy = await sendSubmission(sql, 'ADR-008');
  const manual = await sendSubmission(sql, 'ADR-019');
  await signIn(page, account);
  await page.getByLabel('PO', { exact: true }).fill(manual.po);
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  await expect(page.getByRole('row').filter({ hasText: legacy.displayNo })).toContainText(
    'Hitung per tap (NO DEFECT)',
  );
  await expect(page.getByRole('row').filter({ hasText: manual.displayNo })).toContainText(
    'Qty Inspection diisi PSI',
  );
});

test('the photo endpoint answers only a signed-in admin', async ({ page, sql, account }) => {
  const sent = await sendSubmission(sql);
  await signIn(page, account);
  await page.goto(`/admin/submissions/${sent.id}`);
  const src = await page
    .getByRole('button', { name: /^Foto D0/ })
    .first()
    .locator('img')
    .getAttribute('src');
  expect(src).toMatch(/^\/v1\/admin\/photos\/\d+$/);
  await page.context().clearCookies();
  const response = await page.request.get(src!);
  expect(response.status()).toBe(401);
});

test('empty, loading and error states of A1', async ({ page, account }) => {
  await signIn(page, account);
  await page.getByLabel('PO', { exact: true }).fill('no-such-po-x');
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  await expect(page.getByText('Tidak ada submission untuk filter ini.')).toBeVisible();

  // Loading: the answer is held back.
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/v1/admin/submissions?*', async (route) => {
    await held;
    await route.fallback();
  });
  await page.getByLabel('PO', { exact: true }).fill('no-such-po-y');
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  await expect(page.getByText('Memuat…')).toBeVisible();
  release();
  await expect(page.getByText('Tidak ada submission untuk filter ini.')).toBeVisible();
  await page.unroute('**/v1/admin/submissions?*');

  // Error: the API detail in a danger Notice, and COBA LAGI.
  await page.route('**/v1/admin/submissions?*', (route) =>
    route.fulfill(problem(503, 'DB_UNAVAILABLE', 'Database sedang tidak tersedia.')),
  );
  await page.getByLabel('PO', { exact: true }).fill('no-such-po-z');
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  await expect(page.getByRole('alert')).toHaveText('Database sedang tidak tersedia.');
  await page.unroute('**/v1/admin/submissions?*');
  await page.getByRole('button', { name: 'COBA LAGI' }).click();
  await expect(page.getByText('Tidak ada submission untuk filter ini.')).toBeVisible();
});

test('a bad filter shows the API problem (422)', async ({ page, account }) => {
  await signIn(page, account);
  await page.getByLabel('Tanggal dari').fill('2026-10-20');
  await page.getByLabel('Tanggal sampai').fill('2026-10-01');
  await page.getByRole('button', { name: 'TAMPILKAN' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('an unknown submission id is a 404 notice without COBA LAGI', async ({ page, account }) => {
  await signIn(page, account);
  await page.goto('/admin/submissions/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'COBA LAGI' })).toHaveCount(0);
});
