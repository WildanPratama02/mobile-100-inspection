import { expect, sendSubmission, signIn, test } from './fixtures';

test('Super Admin edits description, deletes unused CTQ, archives a used defect and restores it inactive', async ({
  page,
  account,
  sql,
}) => {
  await sql("UPDATE admins SET role = 'super_admin' WHERE id = $1", [account.id]);
  const sent = await sendSubmission(sql);
  await sql("INSERT INTO families (id, name) VALUES ('98.98', 'E2E used CTQ')");
  await sql(
    "INSERT INTO defects (id, name, description, severity, ctq_code, ctq_category) VALUES ('999.01', 'E2E CATALOGUE DEFECT', 'Initial threshold', 'MINOR', '98.98', 'E2E used CTQ')",
  );
  await sql(`INSERT INTO area_map (id, area_id, sub_area_id, family_id, defect_id)
    SELECT 'T105B-USED', area_id, sub_area_id, '98.98', '999.01' FROM area_map WHERE defect_id = 'D035' LIMIT 1`);
  await sql(
    `INSERT INTO submission_findings (submission_id, inspection_type, area_id, sub_area_id, family_id, defect_id, defect_name, defect_description, severity, qty, first_recorded_at)
    SELECT submission_id, inspection_type, area_id, sub_area_id, '98.98', '999.01', 'E2E CATALOGUE DEFECT', 'Initial threshold', severity, qty, first_recorded_at
    FROM submission_findings WHERE submission_id = $1 AND defect_id = 'D035' LIMIT 1`,
    [sent.id],
  );
  await signIn(page, account);
  await page.goto('/admin/defects');
  await page.getByLabel('Cari defect').fill('999.01');
  await page.getByRole('button', { name: 'Ubah 999.01', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Ubah Defect: 999.01' });
  await expect(dialog.getByLabel('Kode FTW')).toHaveAttribute('readonly');
  await dialog.getByLabel('Description').fill('Updated UI threshold');
  await dialog.getByRole('button', { name: 'SIMPAN' }).click();
  await expect(page.getByRole('region', { name: 'Daftar defect' })).toContainText(
    'Updated UI threshold',
  );

  await page.getByRole('tab', { name: 'CTQ', exact: true }).click();
  await page.getByRole('button', { name: 'Tambah CTQ', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Tambah CTQ' });
  await dialog.getByLabel('Kode', { exact: true }).fill('98.99');
  await dialog.getByLabel('Klasifikasi CTQ').fill('E2E unused CTQ');
  await dialog.getByRole('button', { name: 'SIMPAN' }).click();
  await page.getByRole('button', { name: 'Hapus CTQ 98.99', exact: true }).click();
  let confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('dihapus permanen');
  await confirm.getByRole('button', { name: 'HAPUS', exact: true }).click();
  await expect(page.locator('.m100-toast')).toHaveText('Dihapus.');
  expect((await sql("SELECT id FROM families WHERE id = '98.99'")).rows).toHaveLength(0);

  await page.getByRole('tab', { name: 'Defects', exact: true }).click();
  await page.getByLabel('Cari defect').fill('999.01');
  await page.getByRole('button', { name: 'Hapus Defect 999.01', exact: true }).click();
  confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('1 submission');
  await expect(confirm).toContainText('tetap tampil di submission lama');
  await confirm.getByRole('button', { name: 'ARSIPKAN' }).click();
  await expect(page.locator('.m100-toast')).toHaveText('Diarsipkan.');
  await expect(page.getByRole('button', { name: 'Hapus Defect 999.01', exact: true })).toHaveCount(
    0,
  );
  await page.goto(`/admin/submissions/${sent.id}`);
  await expect(
    page
      .getByRole('region', { name: 'Temuan', exact: true })
      .getByRole('row')
      .filter({ hasText: '999.01' }),
  ).toContainText('E2E CATALOGUE DEFECT');
  await expect(page.getByRole('columnheader', { name: 'CTQ / Family' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '98.98 E2E used CTQ' })).toBeVisible();
  await page.goto('/admin/defects');
  await page.getByLabel('Arsip', { exact: true }).check();
  await page.getByLabel('Cari defect').fill('999.01');
  await page.getByRole('button', { name: 'Pulihkan Defect 999.01', exact: true }).click();
  confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('nonaktif');
  await confirm.getByRole('button', { name: 'PULIHKAN' }).click();
  await expect(page.locator('.m100-toast')).toHaveText('Dipulihkan (nonaktif).');
  await expect(page.getByRole('row').filter({ hasText: '999.01' })).toContainText('Tidak');
  expect((await sql("SELECT active, archived_at FROM defects WHERE id = '999.01'")).rows).toEqual([
    { active: false, archived_at: null },
  ]);
});

test('ordinary admins have no delete, catalogue editor, archiveMissing or role controls', async ({
  page,
  account,
}) => {
  await signIn(page, account);
  await page.goto('/admin/defects');
  await expect(page.getByRole('region', { name: 'Daftar defect' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Hapus|Pulihkan|Ubah|Tambah) / })).toHaveCount(0);
  await page.getByRole('button', { name: 'IMPOR MAPPING' }).click();
  await expect(page.getByLabel('Arsipkan yang tidak ada di file')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'BATAL' }).click();
  await page.goto('/admin/psi-users');
  await expect(page.getByRole('region', { name: 'Daftar user PSI' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Hapus / })).toHaveCount(0);
  await page.goto('/admin/admins');
  await expect(page.getByRole('region', { name: 'Daftar admin' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ubah peran / })).toHaveCount(0);
  await page.getByRole('button', { name: 'TAMBAH' }).click();
  await expect(page.getByLabel('Peran', { exact: true })).toHaveCount(0);
});

test('Super Admin can choose a role at creation and change another admin role', async ({
  page,
  account,
  sql,
}) => {
  await sql("UPDATE admins SET role = 'super_admin' WHERE id = $1", [account.id]);
  await signIn(page, account);
  await page.goto('/admin/admins');
  await page.getByRole('button', { name: 'TAMBAH' }).click();
  let dialog = page.getByRole('dialog', { name: 'Tambah admin' });
  const username = `role-${account.username}`;
  await dialog.getByLabel('Username').fill(username);
  await dialog.getByLabel('Password awal').fill('role-password-123');
  await dialog.getByLabel('Ulangi password').fill('role-password-123');
  await dialog.getByLabel('Peran', { exact: true }).selectOption('super_admin');
  await dialog.getByRole('button', { name: 'SIMPAN' }).click();
  const row = page.getByRole('row').filter({ hasText: username });
  await expect(row).toContainText('Super Admin');
  await row.getByRole('button', { name: `Ubah peran ${username}`, exact: true }).click();
  dialog = page.getByRole('dialog', { name: `Ubah peran: ${username}` });
  await dialog.getByLabel('Peran', { exact: true }).selectOption('admin');
  await dialog.getByRole('button', { name: 'SIMPAN' }).click();
  await expect(page.locator('.m100-toast')).toHaveText('Peran disimpan.');
  await expect(row).not.toContainText('Super Admin');
  await expect(
    page.getByRole('button', { name: `Ubah peran ${account.username}`, exact: true }),
  ).toHaveCount(0);
});
