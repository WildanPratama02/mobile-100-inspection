// A8 SHAS (ADR-028, doc 05 §20.7, AC-14.9–14.11): an Admin (not Super Admin) imports a mapping, uploads PDFs,
// replaces one, and the tablet's SHAS read follows; HAPUS is offered only for a document no PO uses; every step is in
// the audit log. One test, because each mapping import replaces the whole mapping.
import { createHash, randomBytes } from 'node:crypto';
import { apiPort } from '../../web/e2e/api/testApi';
import { addTablet, type Sql } from '../../web/e2e/fixtures';
import { expect, signIn, test } from './fixtures';

const pdf = (text: string) =>
  Buffer.from(`%PDF-1.4\n% ${text} ${randomBytes(8).toString('hex')}\n%%EOF\n`, 'latin1');
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** The tablet's `GET /pos/{po}/shas` (doc 04 §3.5), as a logged-in PSI. */
async function tabletShasOf(sql: Sql, po: string): Promise<{ status: number; sha256?: string }> {
  const api = `http://127.0.0.1:${String(apiPort())}/v1`;
  const tablet = await addTablet(sql);
  const login = await fetch(`${api}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Key': tablet.key },
    body: JSON.stringify({
      username: 'DEWI CONTOH',
      level: 'PSI lv.2',
      factory: 'F 3',
      cell: 'F3-10',
    }),
  });
  const { token } = (await login.json()) as { token: string };
  const res = await fetch(`${api}/pos/${encodeURIComponent(po)}/shas`, {
    headers: { 'X-Device-Key': tablet.key, Authorization: `Bearer ${token}` },
  });
  return {
    status: res.status,
    sha256: res.ok ? ((await res.json()) as { sha256: string }).sha256 : undefined,
  };
}

test('an Admin imports the mapping, uploads and replaces PDFs, deletes an unused SHAS; all audited', async ({
  page,
  account,
  sql,
}) => {
  const tag = randomBytes(3).toString('hex').toUpperCase();
  const [idA, idB] = [`E2EA${tag}`, `E2EB${tag}`];
  const po = (n: number) => `09${tag}${n}`;
  const [po1, po2, po3, po4] = [po(1), po(2), po(3), po(4)];
  const fileA = `SHAS - ${idA} - Alpha.pdf`;
  const fileB = `SHAS - ${idB} - Beta, Ltd..pdf`;
  const mapping = (rows: string[]) => ({
    name: 'Mapping_PO_SHAS.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(['PO,Service Identifier,File SHAS', ...rows].join('\r\n') + '\r\n', 'utf8'),
  });

  await signIn(page, account);
  await page
    .getByRole('navigation', { name: 'Menu admin' })
    .getByRole('link', { name: 'SHAS' })
    .click();
  await expect(page.getByRole('heading', { name: 'SHAS', level: 1 })).toBeVisible();

  // Import: dry run report, confirmation, applied (AC-14.9).
  await page.getByRole('button', { name: 'IMPOR MAPPING' }).first().click();
  let dialog = page.getByRole('dialog', { name: 'Impor mapping SHAS' });
  await dialog
    .getByLabel('File')
    .setInputFiles(
      mapping([
        `${po1},${idA},${fileA}`,
        `${po2},${idA},${fileA}`,
        `${po3},${idB},"${fileB}"`,
        `${po4},512123,TIDAK ADA DI SHAS`,
      ]),
    );
  const report = dialog.getByRole('region', { name: 'Laporan impor' });
  await expect(report).toContainText('Tanpa SHAS1');
  await expect(report).toContainText('PO baru3');
  await expect(report).toContainText('Service Identifier baru2');
  await dialog.getByRole('button', { name: 'Terapkan' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Terapkan mapping SHAS?' });
  await expect(confirm).toContainText('Mapping SHAS akan diganti seluruhnya');
  await confirm.getByRole('button', { name: 'Terapkan' }).click();
  await expect(page.getByText('Mapping SHAS diterapkan.')).toBeVisible();
  const documents = page.getByRole('region', { name: 'Dokumen SHAS' });
  await expect(documents.getByRole('row').filter({ hasText: idA })).toContainText('Belum ada');

  // Upload two PDFs matched by their names (AC-14.10).
  const [bytesA, bytesB] = [pdf('Alpha'), pdf('Beta')];
  await page.getByRole('button', { name: 'UPLOAD PDF', exact: true }).first().click();
  dialog = page.getByRole('dialog', { name: 'Upload PDF SHAS' });
  await dialog.getByLabel('File PDF (boleh banyak)').setInputFiles([
    { name: fileA, mimeType: 'application/pdf', buffer: bytesA },
    { name: fileB, mimeType: 'application/pdf', buffer: bytesB },
  ]);
  const chosen = dialog.getByRole('region', { name: 'File dipilih' });
  await expect(chosen.getByRole('row').filter({ hasText: fileA })).toContainText(idA);
  await dialog.getByRole('button', { name: 'KIRIM (2)' }).click();
  await expect(chosen.getByRole('row').filter({ hasText: fileB })).toContainText('Terunggah');
  await expect(chosen.getByRole('row').filter({ hasText: fileA })).toContainText('Terunggah');
  await dialog.getByRole('button', { name: 'SELESAI' }).click();
  await expect(documents.getByRole('row').filter({ hasText: idA })).toContainText('Ada ·');
  expect(await tabletShasOf(sql, po1)).toEqual({ status: 200, sha256: sha(bytesA) });
  expect((await tabletShasOf(sql, po4)).status).toBe(404);

  // Replace A's PDF with a file of another name; the tablet sees the new SHA-256 (AC-18.4).
  const newA = pdf('Alpha v2');
  await page.getByRole('button', { name: `Ganti PDF SHAS ${idA}` }).click();
  dialog = page.getByRole('dialog', { name: `PDF SHAS ${idA}` });
  await dialog
    .getByLabel('File PDF')
    .setInputFiles({ name: 'scan 01.pdf', mimeType: 'application/pdf', buffer: newA });
  await dialog.getByRole('button', { name: 'KIRIM (1)' }).click();
  await expect(dialog.getByRole('region', { name: 'File dipilih' })).toContainText('Terunggah');
  await dialog.getByRole('button', { name: 'SELESAI' }).click();
  expect(await tabletShasOf(sql, po2)).toEqual({ status: 200, sha256: sha(newA) });

  // HAPUS only for a document no PO uses (AC-14.11).
  await expect(page.getByRole('button', { name: `Hapus SHAS ${idA}` })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Hapus SHAS ${idB}` })).toHaveCount(0);
  await page.getByRole('button', { name: 'IMPOR MAPPING' }).first().click();
  dialog = page.getByRole('dialog', { name: 'Impor mapping SHAS' });
  await dialog
    .getByLabel('File')
    .setInputFiles(mapping([`${po1},${idA},${fileA}`, `${po2},${idA},${fileA}`]));
  await expect(dialog.getByRole('region', { name: 'Laporan impor' })).toContainText(
    'PO dihapus dari mapping1',
  );
  await dialog.getByRole('button', { name: 'Terapkan' }).click();
  await page
    .getByRole('alertdialog', { name: 'Terapkan mapping SHAS?' })
    .getByRole('button', { name: 'Terapkan' })
    .click();
  await page.getByRole('button', { name: `Hapus SHAS ${idB}` }).click();
  const remove = page.getByRole('alertdialog', { name: 'Hapus SHAS' });
  await expect(remove).toContainText(`Hapus SHAS ${idB}? File PDF ikut dihapus.`);
  await remove.getByRole('button', { name: 'HAPUS' }).click();
  await expect(page.getByText('Dihapus.')).toBeVisible();
  await expect(documents.getByRole('row').filter({ hasText: idB })).toHaveCount(0);

  // Every change is in the audit log, by this admin.
  const { rows } = await sql<{ action: string; n: number }>(
    `SELECT action, count(*)::int AS n FROM audit_log
      WHERE actor = $1 AND action LIKE 'shas.%' GROUP BY action ORDER BY action`,
    [`admin:${account.username}`],
  );
  expect(rows).toEqual([
    { action: 'shas.delete', n: 1 },
    { action: 'shas.import', n: 2 },
    { action: 'shas.upload', n: 3 },
  ]);
});
