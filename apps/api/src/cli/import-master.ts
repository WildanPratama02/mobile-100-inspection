/**
 * `pnpm import-master --dir <folder> [--mapping <file>] [--dry-run]` (doc 02 §5.1, doc 03 §7.5): imports the
 * exported old sheets and the mapping workbook with `DATABASE_URL` (role `m100_app`). Reads `.env` from the working
 * directory, like the API. Relative paths are taken from the folder the command was started in. The report shows
 * counts, PO numbers and row numbers only, never a person's name.
 *
 * `pnpm import-master --mapping <file> [--archive-missing] [--dry-run]` without `--dir` imports the adidas CTQ / FTW
 * catalogue (ADR-026, doc 02 §5.1a): sheet `Defects` and the optional `Legacy Map`; `--archive-missing` archives
 * every catalogue row that is not in the file.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createPool, Database } from '../db/database';
import {
  type CatalogueImportResult,
  importCatalogue,
  loadStoredCatalogue,
} from '../import/import-catalogue';
import {
  IMPORT_ACTOR,
  importMaster,
  type ImportResult,
  pgImportRepositories,
} from '../import/import-master';
import {
  CATALOGUE_COLUMNS,
  LEGACY_COLUMNS,
  parseCatalogue,
  SOILING_COLUMNS,
} from '../import/parse-catalogue';
import { type ImportProblem, ImportInvalid, parseMaster } from '../import/parse-master';
import { problemLines, reportLines } from '../import/report';
import {
  findSources,
  readCatalogue,
  readSources,
  SourceError,
  type SourceFiles,
} from '../import/sources';

const USAGE =
  'Usage: pnpm import-master --dir <folder> [--mapping <file>] [--dry-run]\n' +
  '       pnpm import-master --mapping <catalogue file> [--archive-missing] [--dry-run]';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      mapping: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'archive-missing': { type: 'boolean', default: false },
    },
  });
  // pnpm runs the script in apps/api; INIT_CWD is where the person typed the command.
  const base = process.env.INIT_CWD ?? process.cwd();
  const dryRun = values['dry-run'];
  if (!values.dir && values.mapping) {
    await catalogue(resolve(base, values.mapping), dryRun, values['archive-missing']);
    return;
  }
  if (values['archive-missing']) {
    throw new SourceError(
      `--archive-missing is for a catalogue import (--mapping without --dir)\n${USAGE}`,
    );
  }
  if (!values.dir) throw new SourceError(`--dir is missing\n${USAGE}`);
  const sources = findSources(
    resolve(base, values.dir),
    values.mapping ? resolve(base, values.mapping) : undefined,
  );
  const url = databaseUrl();

  const out = (line = '') => process.stdout.write(`${line}\n`);
  out(`${dryRun ? 'DRY RUN, nothing is written. ' : ''}Reading ${describe(sources)}`);
  const parsed = parseMaster(await readSources(sources));
  for (const line of reportLines(parsed.report)) out(line);

  const db = new Database(createPool(url, 'm100 import-master'));
  try {
    const result = await importMaster(db, pgImportRepositories(db), parsed, { dryRun });
    printResult(result, out);
  } finally {
    await db.end();
  }
}

function databaseUrl(): string {
  const envFile = resolve(process.cwd(), '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is missing');
  return url;
}

/** The catalogue import (ADR-026): read, check against what is stored, write. */
async function catalogue(file: string, dryRun: boolean, archiveMissing: boolean): Promise<void> {
  const out = (line = '') => process.stdout.write(`${line}\n`);
  out(`${dryRun ? 'DRY RUN, nothing is written. ' : ''}Reading catalogue ${file}`);
  const sheets = await readCatalogue(file, CATALOGUE_COLUMNS, LEGACY_COLUMNS, SOILING_COLUMNS);
  const db = new Database(createPool(databaseUrl(), 'm100 import-master'));
  try {
    const problems: ImportProblem[] = [];
    const parsed = parseCatalogue(sheets, await loadStoredCatalogue(db), (table, message, line) =>
      problems.push({ sheet: table.sheet, ...(line === undefined ? {} : { line }), message }),
    );
    if (problems.length > 0) throw new ImportInvalid(problems);
    const r = parsed.report;
    out();
    out(
      `Defects        ${r.rows} rows: ${r.areas} areas, ${r.subAreas} sub-areas (+${r.implicitSubAreas} implicit), ` +
        `${r.ctq} CTQ, ${r.defects} defects (${r.withoutCategory} without category)`,
    );
    out(`Legacy Map     ${r.legacyRows} rows`);
    out(
      r.soilingAreas === null
        ? 'Soiling Areas  no sheet: soiling data left as it is'
        : `Soiling Areas  ${r.soilingAreas} soiling areas, ${r.soilingMapRows} map rows`,
    );
    const result = await importCatalogue(db, pgImportRepositories(db), parsed, {
      dryRun,
      archiveMissing,
      actor: IMPORT_ACTOR,
      file,
    });
    printCatalogueResult(result, out);
  } finally {
    await db.end();
  }
}

function printCatalogueResult(result: CatalogueImportResult, out: (line?: string) => void): void {
  out();
  out(result.dryRun ? 'Would write (rolled back):' : 'Written:');
  for (const [table, c] of Object.entries(result.tables)) {
    out(
      `  ${table.padEnd(18)} ${c.inserted} inserted, ${c.updated} updated, ${c.unchanged} unchanged`,
    );
  }
  for (const [table, ids] of Object.entries(result.archived)) {
    if (ids.length === 0) continue;
    const shown =
      ids.length > 20
        ? `${ids.slice(0, 20).join(', ')}, … (${ids.length - 20} more)`
        : ids.join(', ');
    out(`  ${result.dryRun ? 'would archive' : 'archived'} ${ids.length} ${table}: ${shown}`);
  }
  out(
    result.dryRun
      ? `master_version stays ${result.masterVersion}.`
      : result.changed
        ? `master_version is now ${result.masterVersion}.`
        : `Nothing changed; master_version stays ${result.masterVersion}.`,
  );
}

function describe(sources: SourceFiles): string {
  const old =
    sources.old.kind === 'xlsx' ? sources.old.file : Object.values(sources.old.files).join(', ');
  return `${old} and ${sources.mapping}`;
}

function printResult(result: ImportResult, out: (line?: string) => void): void {
  out();
  out(result.dryRun ? 'Would write (rolled back):' : 'Written:');
  for (const [table, c] of Object.entries(result.tables)) {
    out(
      `  ${table.padEnd(10)} ${c.inserted} inserted, ${c.updated} updated, ${c.unchanged} unchanged`,
    );
  }
  out(
    result.dryRun
      ? `master_version stays ${result.masterVersion}.`
      : result.changed
        ? `master_version is now ${result.masterVersion}.`
        : `Nothing changed; master_version stays ${result.masterVersion}.`,
  );
}

main().catch((error: unknown) => {
  if (error instanceof ImportInvalid) {
    process.stderr.write(`import-master stopped: ${error.message}\n`);
    for (const line of problemLines(error.problems)) process.stderr.write(`${line}\n`);
  } else {
    process.stderr.write(`import-master failed: ${(error as Error).message}\n`);
  }
  process.exit(1);
});
