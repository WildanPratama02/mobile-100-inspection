import type { Po } from '@m100/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Fetch } from '../api/client';
import * as repo from '../db/repo';
import { createDb, type M100Db } from '../db/schema';
import { createShasChecker, shasOfPo } from './shasChecker';

const NOW = '2026-12-01T03:00:00.000Z';
const SCOPE = { username: 'DEWI CONTOH', factory: 'F 3', cell: 'F3-11' };
const OTHER_SCOPE = { username: 'BUDI CONTOH', factory: 'F 3', cell: 'F3-10' };
const USA = 'SHAS - 600000 - U.S.A.pdf';

/**
 * jsdom's Blob cannot be read, so a PDF's "SHA-256" in this test is named by its size: `pdfOf('v1')` is 2 bytes and
 * hashes to `'v1'` through the table below.
 */
const SIZES: Record<string, number> = { v1: 2, v2: 3, it33: 4, bad: 5 };
const NAMES = new Map(Object.entries(SIZES).map(([k, v]) => [v, k]));
const fakeHash = (blob: Blob) => Promise.resolve(NAMES.get(blob.size) ?? '?');
const pdfOf = (sha: string) => new Blob(['x'.repeat(SIZES[sha]!)], { type: 'application/pdf' });

const po = (number: string): Po => ({
  po: number,
  article: 'ART',
  model: 'MODEL',
  destination: 'USA',
  orderQty: 100,
  podd: null,
  crd: null,
});

/** What the API knows: the SHAS of each PO, and the PDF bytes (by SHA name) of each Service Identifier. */
interface World {
  shas: Record<string, { serviceIdentifier: string; fileName: string; sha256: string } | null>;
  pdfs: Record<string, string>;
  /** Paths that answer as if offline. */
  down?: string[];
}

let db: M100Db;
let requests: string[];
let world: World;
let changes: number;

const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ code, detail: 'x' }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });

const api: Fetch = (input) => {
  requests.push(input);
  if (world.down?.some((d) => input.includes(d))) return Promise.reject(new TypeError('offline'));
  const pdf = /^\/v1\/shas\/([^/]+)$/.exec(input);
  if (pdf) {
    const sha = world.pdfs[decodeURIComponent(pdf[1]!)];
    if (!sha) return Promise.resolve(problem(404, 'SHAS_NOT_FOUND'));
    // jsdom's `Response` cannot carry a jsdom `Blob`.
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      blob: () => Promise.resolve(pdfOf(sha)),
    } as unknown as Response);
  }
  const ofPo = /^\/v1\/pos\/([^/]+)\/shas$/.exec(input);
  const info = ofPo ? world.shas[decodeURIComponent(ofPo[1]!)] : undefined;
  if (!info) return Promise.resolve(problem(404, 'SHAS_NOT_FOUND'));
  return Promise.resolve(
    Response.json({
      po: decodeURIComponent(ofPo![1]!),
      ...info,
      sizeBytes: SIZES[info.sha256],
      uploadedAt: NOW,
    }),
  );
};

const listed = async () => (await db.poList.toArray()).filter((p) => p.username === SCOPE.username);

function checker(token: string | null = 'token-dewi') {
  return createShasChecker({
    db,
    deviceKey: () => 'device-key',
    token: () => token,
    pos: () => [],
    fetch: api,
    now: () => NOW,
    sha256: fakeHash,
    onChange: () => {
      changes += 1;
    },
  });
}

/** A checker over the logged-in PSI's current PO list. */
async function check() {
  const pos = (await listed()).map((p) => p.po);
  await createShasChecker({
    db,
    deviceKey: () => 'device-key',
    token: () => 'token-dewi',
    pos: () => pos,
    fetch: api,
    now: () => NOW,
    sha256: fakeHash,
    onChange: () => {
      changes += 1;
    },
  }).check();
}

beforeEach(async () => {
  db = createDb(`shas-${crypto.randomUUID()}`);
  requests = [];
  changes = 0;
  world = {
    shas: {
      '0903117961': { serviceIdentifier: '600000', fileName: USA, sha256: 'v1' },
      '0903113251': { serviceIdentifier: '600000', fileName: USA, sha256: 'v1' },
      '4502535275-1': {
        serviceIdentifier: 'IT33',
        fileName: 'SHAS - IT33 - X.pdf',
        sha256: 'it33',
      },
      '0903650077': null,
    },
    pdfs: { '600000': 'v1', IT33: 'it33' },
  };
  for (const n of ['0903117961', '0903113251', '0903650077']) {
    await repo.addPo(db, SCOPE, po(n), null, NOW);
  }
});
afterEach(async () => {
  await db.delete();
});

describe('the SHAS check (ADR-028, doc 03 §4.12)', () => {
  it('stores one PDF for two POs of one Service Identifier and marks a PO without SHAS', async () => {
    await check();
    expect(requests).toEqual([
      '/v1/pos/0903113251/shas',
      '/v1/shas/600000',
      '/v1/pos/0903117961/shas',
      '/v1/pos/0903650077/shas',
    ]);
    expect(await db.shasFiles.count()).toBe(1);
    expect(await db.shasFiles.get('600000')).toMatchObject({
      sha256: 'v1',
      sizeBytes: 2,
      fileName: USA,
      fetchedAt: NOW,
    });
    expect((await shasOfPo(db, '0903117961')).state).toBe('ready');
    expect((await shasOfPo(db, '0903113251')).state).toBe('ready');
    expect((await shasOfPo(db, '0903650077')).state).toBe('none');
    expect((await shasOfPo(db, '0999999999')).state).toBe('unknown');
    expect(changes).toBe(1);
  });

  it('fetches nothing new on the next check, and the new PDF after an admin replaced it (AC-18.4)', async () => {
    await check();
    requests = [];
    changes = 0;
    await check();
    expect(requests.filter((r) => r.startsWith('/v1/shas/'))).toEqual([]);
    expect(changes).toBe(0);

    world.shas['0903117961']!.sha256 = 'v2';
    world.shas['0903113251']!.sha256 = 'v2';
    world.pdfs['600000'] = 'v2';
    await check();
    expect(await db.shasFiles.get('600000')).toMatchObject({ sha256: 'v2', sizeBytes: 3 });
    expect(changes).toBe(1);
  });

  it('removes a PDF no listed PO uses any more, and the links of POs no list holds (AC-18.6)', async () => {
    await repo.addPo(db, SCOPE, po('4502535275-1'), null, NOW);
    await check();
    expect(await db.shasFiles.count()).toBe(2);

    await repo.removePo(db, SCOPE, '4502535275-1');
    await check();
    expect(await db.shasFiles.toCollection().primaryKeys()).toEqual(['600000']);
    expect(await db.shasLinks.get('4502535275-1')).toBeUndefined();
  });

  it('keeps a PDF another PSI on this tablet still lists', async () => {
    await repo.addPo(db, OTHER_SCOPE, po('4502535275-1'), null, NOW);
    await repo.addPo(db, SCOPE, po('4502535275-1'), null, NOW);
    await check();
    await repo.removePo(db, SCOPE, '4502535275-1');
    await check();
    expect(await db.shasFiles.get('IT33')).toBeDefined();
  });

  it('keeps what is stored when a request fails, and tries again next time', async () => {
    await check();
    world.shas['0903117961']!.sha256 = 'v2';
    world.pdfs['600000'] = 'v2';
    world.down = ['/v1/shas/'];
    await check();
    expect(await db.shasFiles.get('600000')).toMatchObject({ sha256: 'v1' });
    // The link still names v1's PDF as the one the PO shows, so the old one stays readable.
    expect((await shasOfPo(db, '0903113251')).state).toBe('ready');

    world.down = [];
    await check();
    expect(await db.shasFiles.get('600000')).toMatchObject({ sha256: 'v2' });
  });

  it('refuses a PDF whose bytes do not match its SHA-256', async () => {
    world.pdfs['600000'] = 'bad';
    await check();
    expect(await db.shasFiles.count()).toBe(0);
    expect((await shasOfPo(db, '0903117961')).state).toBe('unknown');
  });

  it('asks nothing without a token', async () => {
    await checker(null).checkPo('0903117961');
    expect(requests).toEqual([]);
  });

  it('checks one PO on demand and rejects when the API cannot be reached', async () => {
    await checker().checkPo('0903117961');
    expect((await shasOfPo(db, '0903117961')).state).toBe('ready');
    world.down = ['/v1/pos/'];
    await expect(checker().checkPo('0903113251')).rejects.toThrow();
  });
});
