/**
 * `pnpm admin:create [--username <name>] [--reset]` (doc 03 §6, §7.4): the first admin, another one, or a new
 * password for an existing one (`--reset`, also clears a lock). The username defaults to `admin`; the password
 * (≥ 10 characters) is typed twice at a hidden prompt, or piped as the first line of standard input. There is no
 * built-in account: production's first admin is made with this command.
 *
 * `pnpm admin:create --dev-default` makes the development-only `admin` / `admin123`, and only when `NODE_ENV` is
 * `development` or `test` and the connected database is `m100_dev` or `m100_test_*`; otherwise it refuses and
 * writes nothing. Needs `DATABASE_URL`; writes an `audit_log` row (`script:admin:create`). Never prints a password.
 *
 * ADR-026: `--role super_admin` makes the new admin a Super Admin; `--username <name> --set-role super_admin|admin`
 * changes the role of an existing admin without touching the password (the way to name the first Super Admin).
 */
import type { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import {
  AdminAccountError,
  createAdmin,
  createDevDefaultAdmin,
  DEV_DEFAULT_ADMIN,
  pgAdminAccountRepositories,
  resetAdminPassword,
  setAdminRoleByUsername,
} from '../admin/admin-accounts';
import type { Database } from '../db/database';
import type { AdminRole } from '../repositories/admin.repository';
import { loadCliEnv, openDatabase } from './device-env';
import { type PasswordInput, readNewPassword } from './password-prompt';

/** `--username` when not given; the account still needs its own strong password. */
const DEFAULT_USERNAME = 'admin';

const USAGE = [
  'Usage: pnpm admin:create [--username <name>] [--reset] [--role admin|super_admin]',
  '       pnpm admin:create --username <name> --set-role admin|super_admin',
  '       pnpm admin:create --dev-default',
].join('\n');

export interface AdminCreateIo {
  env: Readonly<Record<string, string | undefined>>;
  input: PasswordInput;
  output: Writable;
  /** Where prompts go. */
  prompt: Writable;
  openDatabase: () => Database;
}

function roleOf(value: string | undefined, option: string): AdminRole | undefined {
  if (value === undefined) return undefined;
  if (value === 'admin' || value === 'super_admin') return value;
  throw new AdminAccountError('USERNAME_INVALID', `${option} is admin or super_admin\n${USAGE}`);
}

export async function runAdminCreate(args: string[], io: AdminCreateIo): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      username: { type: 'string' },
      reset: { type: 'boolean', default: false },
      'dev-default': { type: 'boolean', default: false },
      role: { type: 'string' },
      'set-role': { type: 'string' },
    },
  });
  const role = roleOf(values.role, '--role');
  const setRole = roleOf(values['set-role'], '--set-role');

  if (setRole !== undefined) {
    if (
      values.reset ||
      values['dev-default'] ||
      role !== undefined ||
      values.username === undefined
    ) {
      throw new AdminAccountError(
        'USERNAME_INVALID',
        `--set-role takes --username and nothing else\n${USAGE}`,
      );
    }
    const db = io.openDatabase();
    try {
      const admin = await setAdminRoleByUsername(db, pgAdminAccountRepositories(db), {
        username: values.username,
        role: setRole,
        actor: 'script:admin:create',
      });
      io.output.write(`Admin "${admin.username}" has the role ${admin.role}.\n`);
    } finally {
      await db.end();
    }
    return;
  }

  if (
    values['dev-default'] &&
    (values.username !== undefined || values.reset || role !== undefined)
  ) {
    throw new AdminAccountError(
      'USERNAME_INVALID',
      `--dev-default takes no other option\n${USAGE}`,
    );
  }
  if (role !== undefined && values.reset) {
    throw new AdminAccountError('USERNAME_INVALID', `--role is for a new admin\n${USAGE}`);
  }

  if (values['dev-default']) {
    const db = io.openDatabase();
    try {
      const { created, database } = await createDevDefaultAdmin(
        db,
        pgAdminAccountRepositories(db),
        {
          nodeEnv: io.env.NODE_ENV,
        },
      );
      io.output.write(
        created
          ? `Development admin "${DEV_DEFAULT_ADMIN.username}" created in ${database} with the development ` +
              'default password. Never use it outside development.\n'
          : `Admin "${DEV_DEFAULT_ADMIN.username}" already exists in ${database}; nothing changed.\n`,
      );
    } finally {
      await db.end();
    }
    return;
  }

  const username = values.username ?? DEFAULT_USERNAME;
  const password = await readNewPassword(io.input, io.prompt);
  const db = io.openDatabase();
  try {
    const repos = pgAdminAccountRepositories(db);
    const actor = 'script:admin:create' as const;
    if (values.reset) {
      const admin = await resetAdminPassword(db, repos, { username, password, actor });
      io.output.write(
        `New password set for admin "${admin.username}".` +
          (admin.active ? '\n' : ' The account is inactive; an admin can reactivate it.\n'),
      );
    } else {
      const admin = await createAdmin(db, repos, { username, password, actor, role });
      io.output.write(
        `Admin "${admin.username}" created${admin.role === 'super_admin' ? ' as Super Admin' : ''}.\n`,
      );
    }
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  loadCliEnv();
  runAdminCreate(process.argv.slice(2), {
    env: process.env,
    input: process.stdin,
    output: process.stdout,
    prompt: process.stderr,
    openDatabase: () => openDatabase('admin:create'),
  }).catch((error: unknown) => {
    process.stderr.write(`admin:create failed: ${(error as Error).message}\n`);
    process.exit(1);
  });
}
