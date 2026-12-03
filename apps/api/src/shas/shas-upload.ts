/**
 * Reads the multipart body of `POST /admin/shas/files` (doc 04 §8.3) into memory: 1–10 parts `file` and an optional
 * field `serviceIdentifier`. A file above 20 MB is kept as `tooLarge` (its bytes dropped), so the answer can name it
 * while the other files are stored (AC-14.10). More than 10 files or more than 100 MB in all is
 * `413 PAYLOAD_TOO_LARGE` and nothing is stored.
 */
import type { IncomingMessage } from 'node:http';
import { basename } from 'node:path';
import busboy from 'busboy';
import { ApiProblem } from '../errors/problem';
import { checksFailed } from '../errors/validation';

export const SHAS_PDF_LIMIT = 20 * 1024 * 1024;
export const SHAS_FILES_LIMIT = 10;
export const SHAS_BODY_LIMIT = 100 * 1024 * 1024;
const PART = 'file';
const FIELD = 'serviceIdentifier';

export interface ShasUploadFile {
  /** The file name the browser sent, without any folder, NFC. */
  name: string;
  /** Empty when `tooLarge`. */
  bytes: Buffer;
  tooLarge: boolean;
}

export interface ShasUpload {
  files: ShasUploadFile[];
  serviceIdentifier?: string;
}

const tooLarge = () =>
  new ApiProblem('PAYLOAD_TOO_LARGE', {
    detail: `Maksimal ${SHAS_FILES_LIMIT} file dan 100 MB per kiriman.`,
  });
const unreadable = (message: string) => checksFailed([{ path: PART, code: 'INVALID', message }]);

export function readShasUpload(req: IncomingMessage): Promise<ShasUpload> {
  return new Promise((resolve, reject) => {
    let parser: busboy.Busboy | undefined;
    let settled = false;
    // The rest of a refused body is read and dropped before answering, so the browser sees the answer.
    const fail = (error: ApiProblem) => {
      if (settled) return;
      settled = true;
      if (parser) req.unpipe(parser);
      if (req.readableEnded) {
        reject(error);
        return;
      }
      req.once('end', () => reject(error));
      req.once('close', () => reject(error));
      req.resume();
    };

    if (!/^multipart\/form-data\b/i.test(req.headers['content-type'] ?? '')) {
      fail(unreadable('Kiriman harus multipart/form-data.'));
      return;
    }
    // A little room for the multipart framing.
    if (Number(req.headers['content-length']) > SHAS_BODY_LIMIT + 64 * 1024) {
      fail(tooLarge());
      return;
    }
    try {
      parser = busboy({
        headers: req.headers,
        limits: { files: SHAS_FILES_LIMIT, fileSize: SHAS_PDF_LIMIT, fields: 5, parts: 20 },
      });
    } catch {
      fail(unreadable('Multipart tidak terbaca.'));
      return;
    }

    const files: ShasUploadFile[] = [];
    let serviceIdentifier: string | undefined;
    let total = 0;
    let pending = 0;
    let closed = false;
    const finish = () => {
      if (settled || !closed || pending > 0) return;
      settled = true;
      if (files.length === 0) reject(unreadable('Part file tidak ada.'));
      else resolve({ files, ...(serviceIdentifier === undefined ? {} : { serviceIdentifier }) });
    };

    parser.on('file', (name, stream, info) => {
      if (name !== PART) {
        stream.resume();
        return;
      }
      pending += 1;
      const file: ShasUploadFile = {
        name: basename((info.filename ?? '').replace(/\\/g, '/'))
          .trim()
          .normalize('NFC'),
        bytes: Buffer.alloc(0),
        tooLarge: false,
      };
      files.push(file);
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > SHAS_BODY_LIMIT) fail(tooLarge());
        else if (!file.tooLarge) chunks.push(chunk);
      });
      stream.on('limit', () => {
        file.tooLarge = true;
        chunks.length = 0;
      });
      stream.on('end', () => {
        if (!file.tooLarge) file.bytes = Buffer.concat(chunks);
        pending -= 1;
        finish();
      });
    });
    parser.on('field', (name, value) => {
      if (name === FIELD) serviceIdentifier = value.trim();
    });
    parser.on('filesLimit', () => fail(tooLarge()));
    parser.on('partsLimit', () => fail(tooLarge()));
    parser.on('error', () => fail(unreadable('Multipart tidak terbaca.')));
    parser.on('close', () => {
      closed = true;
      finish();
    });
    req.pipe(parser);
  });
}
