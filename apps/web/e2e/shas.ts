// SHAS test data (ADR-028): a small PDF in the e2e photo store and its rows, as the admin import and upload leave
// them (doc 02 §3.8, §5.2). The admin app's own tests cover the upload itself.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { PHOTO_DIR_ENV } from './api/testApi';
import type { Sql } from './fixtures';

export const SHAS_ID = 'E2E600000';
export const SHAS_FILE = 'SHAS - E2E600000 - U.S.A.pdf';

/** A valid PDF of A4 pages, each with one line in Helvetica, which pdf.js draws with its standard fonts. */
export function pdfOf(lines: readonly string[]): Buffer {
  const objects: string[] = [];
  const kids = lines.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
  const font = 3 + lines.length * 2;
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${lines.length} >>`);
  lines.forEach((line, i) => {
    const stream = `BT /F1 36 Tf 72 720 Td (${line}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

export const SHAS_PDF = pdfOf(['SHAS E2E halaman 1', 'SHAS E2E halaman 2']);

/** Maps `po` to the test SHAS with its PDF in the store; safe to repeat from parallel tests. */
export async function seedShas(sql: Sql, po: string): Promise<void> {
  const dir = process.env[PHOTO_DIR_ENV];
  if (!dir) throw new Error(`${PHOTO_DIR_ENV} is not set: global setup did not start the API`);
  const sha256 = createHash('sha256').update(SHAS_PDF).digest('hex');
  const key = `shas/${SHAS_ID}/${sha256}.pdf`;
  await mkdir(join(dir, 'shas', SHAS_ID), { recursive: true });
  await writeFile(join(dir, ...key.split('/')), SHAS_PDF);
  await sql(
    `INSERT INTO shas_documents
       (service_identifier, file_name, store_key, size_bytes, sha256, uploaded_at, uploaded_by)
     VALUES ($1, $2, $3, $4, decode($5, 'hex'), now(), 'admin:e2e')
     ON CONFLICT (service_identifier) DO NOTHING`,
    [SHAS_ID, SHAS_FILE, key, SHAS_PDF.length, sha256],
  );
  await sql(
    `INSERT INTO po_shas_map (po, service_identifier) VALUES ($1, $2)
     ON CONFLICT (po) DO UPDATE SET service_identifier = EXCLUDED.service_identifier`,
    [po, SHAS_ID],
  );
}

/** How many SHAS PDFs the tablet holds in IndexedDB (`shasFiles`, doc 03 §4.2). */
export function storedShasFiles(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('m100');
        open.onerror = () => reject(new Error(String(open.error)));
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('shasFiles')) {
            db.close();
            resolve(0);
            return;
          }
          const count = db.transaction('shasFiles').objectStore('shasFiles').count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
          count.onerror = () => reject(new Error(String(count.error)));
        };
      }),
  );
}

/** Whether the viewer's canvas holds anything but white: pdf.js drew the page. */
export function canvasDrawn(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.shas-viewer__canvas');
    const context = canvas?.getContext('2d');
    if (!canvas || !context || canvas.width === 0) return false;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! < 200 && data[i + 3]! > 0) return true;
    }
    return false;
  });
}
