import { Database } from '../db/database';
import { createTestDatabase, sqlState, type TestDatabase } from '../testing/database';
import { PgAdminRepository } from './admin.repository';

let db: TestDatabase;
let repo: PgAdminRepository;

/** Not a real argon2id hash; the repository stores whatever it is given. */
const HASH = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA';

beforeAll(async () => {
  db = await createTestDatabase({ migrated: true });
  repo = new PgAdminRepository(new Database(db.pool('m100_app')));
});
afterAll(async () => {
  await db?.drop();
});

describe('PgAdminRepository (doc 02 §5.3)', () => {
  let id: number;

  it('adds an admin and finds it by username', async () => {
    const admin = await repo.insert('qip.digital', HASH);
    id = admin.id;
    expect(admin).toMatchObject({
      username: 'qip.digital',
      passwordHash: HASH,
      role: 'admin',
      active: true,
      lastLoginAt: null,
      failedLogins: 0,
      lockedUntil: null,
    });
    expect((await repo.findByUsername('qip.digital'))?.id).toBe(id);
    expect(await repo.findByUsername('nobody')).toBeNull();
    expect(await sqlState(repo.insert('qip.digital', HASH))).toBe('23505');
  });

  it('counts every concurrent failed login', async () => {
    const counts = await Promise.all(Array.from({ length: 5 }, () => repo.recordLoginFailure(id)));
    expect([...counts].sort()).toEqual([1, 2, 3, 4, 5]);
    expect((await repo.findByUsername('qip.digital'))?.failedLogins).toBe(5);
  });

  it('locks until a time and restarts the count; a successful login clears the lock', async () => {
    const until = new Date(Date.now() + 10 * 60_000);
    await repo.lockUntil(id, until);
    expect(await repo.findByUsername('qip.digital')).toMatchObject({
      lockedUntil: until,
      failedLogins: 0,
    });

    await repo.recordLoginFailure(id);
    await repo.recordLoginSuccess(id);
    const admin = await repo.findByUsername('qip.digital');
    expect(admin).toMatchObject({ failedLogins: 0, lockedUntil: null });
    expect(admin?.lastLoginAt).toBeInstanceOf(Date);
  });

  it('changes the password hash and clears the failure counter and the lock', async () => {
    await repo.recordLoginFailure(id);
    await repo.lockUntil(id, new Date(Date.now() + 60_000));
    expect(await repo.setPassword(id, `${HASH}2`)).toBe(true);
    expect(await repo.findById(id)).toMatchObject({
      passwordHash: `${HASH}2`,
      failedLogins: 0,
      lockedUntil: null,
    });
    expect(await repo.setPassword(99_999, HASH)).toBe(false);
    expect(await repo.findById(99_999)).toBeNull();
  });

  it('deactivates and counts the active admins', async () => {
    await repo.insert('second', HASH);
    expect(await repo.countActive()).toBe(2);
    expect(await repo.setActive(id, false)).toBe(true);
    expect(await repo.countActive()).toBe(1);
    expect((await repo.findByUsername('qip.digital'))?.active).toBe(false);
  });

  it('lists every admin, inactive included, by username', async () => {
    expect((await repo.list()).map((a) => [a.username, a.active])).toEqual([
      ['qip.digital', false],
      ['second', true],
    ]);
  });

  it('locks the active admins until the transaction ends', async () => {
    const database = new Database(db.pool('m100_app'));
    const second = (await repo.findByUsername('second'))!;
    let released = false;
    // The second transaction starts only once the holder has the lock: a fixed sleep raced on a busy machine.
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => (locked = resolve));
    const holder = database.transaction(async (tx) => {
      expect(await repo.lockActive(tx)).toEqual([second.id]);
      locked();
      await new Promise((r) => setTimeout(r, 300));
      released = true;
    });
    // A failing holder ends the wait with its own error instead of a timeout.
    await Promise.race([holding, holder]);
    await database.transaction(async (tx) => {
      await repo.lockActive(tx);
      expect(released).toBe(true);
    });
    await holder;
  });

  it('gives and removes the super_admin role (ADR-026 decision 6)', async () => {
    expect(await repo.setRole(id, 'super_admin')).toBe(true);
    expect((await repo.findById(id))?.role).toBe('super_admin');
    expect(await repo.setRole(id, 'admin')).toBe(true);
    expect((await repo.findById(id))?.role).toBe('admin');
    expect(await repo.setRole(99_999, 'admin')).toBe(false);
  });

  it('fails a failed-login count for an unknown admin', async () => {
    await expect(repo.recordLoginFailure(99_999)).rejects.toThrow('No admin with id 99999');
  });
});
