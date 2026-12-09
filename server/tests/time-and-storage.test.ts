import { seedDemoData, seedDemoUsers } from '../src/db';
import { MIGRATIONS, migrate } from '../src/migrations';
import { addDays, intervalsOverlap, isRealDate, isTime, localToIso, pgTimestampToCampusIso, splitIso } from '../src/time';
import { openEmptyDb, openMemoryDb } from './pglite-db';

describe('time helpers', () => {
  it('accepts real dates only', () => {
    expect(isRealDate('2026-12-14')).toBe(true);
    expect(isRealDate('2028-02-29')).toBe(true); // leap year
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(isRealDate('2026-13-01')).toBe(false);
    expect(isRealDate('2026-1-1')).toBe(false);
  });

  it('accepts a 24-hour clock', () => {
    expect(isTime('00:00')).toBe(true);
    expect(isTime('23:59')).toBe(true);
    expect(isTime('24:00')).toBe(false);
    expect(isTime('9:00')).toBe(false);
    expect(isTime('12:60')).toBe(false);
  });

  it('builds campus time stamps and reads them back', () => {
    const iso = localToIso('2026-12-14', '09:30');
    expect(iso).toBe('2026-12-14T09:30:00+05:00');
    expect(splitIso(iso)).toEqual({ date: '2026-12-14', time: '09:30' });
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('compares intervals, not start times', () => {
    const t = (h: string) => localToIso('2026-12-14', h);
    expect(intervalsOverlap(t('09:00'), t('12:00'), t('11:00'), t('13:00'))).toBe(true); // different starts, partial overlap
    expect(intervalsOverlap(t('09:00'), t('12:00'), t('10:00'), t('11:00'))).toBe(true); // contained
    expect(intervalsOverlap(t('09:00'), t('12:00'), t('12:00'), t('14:00'))).toBe(false); // touching
    expect(intervalsOverlap(t('09:00'), t('10:00'), t('13:00'), t('14:00'))).toBe(false);
  });
});

describe('reading time stamps from Postgres', () => {
  it('turns any offset into the campus time stamp', () => {
    expect(pgTimestampToCampusIso('2026-12-14 04:00:00+00')).toBe('2026-12-14T09:00:00+05:00');
    expect(pgTimestampToCampusIso('2026-12-14 09:00:00+05')).toBe('2026-12-14T09:00:00+05:00');
    expect(pgTimestampToCampusIso('2026-12-14 09:00:00+05:00')).toBe('2026-12-14T09:00:00+05:00');
    expect(pgTimestampToCampusIso('2026-12-13 23:30:00-05')).toBe('2026-12-14T09:30:00+05:00');
  });

  it('crosses midnight correctly', () => {
    expect(pgTimestampToCampusIso('2026-12-14 20:00:00+00')).toBe('2026-12-15T01:00:00+05:00'); // next campus day
    expect(pgTimestampToCampusIso('2026-12-14 00:00:00+05')).toBe('2026-12-14T00:00:00+05:00');
  });

  it('ignores fractions of a second and refuses text it does not understand', () => {
    expect(pgTimestampToCampusIso('2026-12-14 04:00:00.123456+00')).toBe('2026-12-14T09:00:00+05:00');
    expect(() => pgTimestampToCampusIso('infinity')).toThrow();
  });
});

describe('storage (PostgreSQL)', () => {
  it('applies each migration once, and again does nothing', async () => {
    const db = openEmptyDb();
    try {
      await migrate(db);
      await migrate(db);
      const done = await db.all<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version');
      expect(done.map((r) => r.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
    } finally {
      await db.close();
    }
  });

  it('seeds the demo data once and not twice', async () => {
    const db = await openMemoryDb();
    try {
      await seedDemoUsers(db, 4);
      await seedDemoData(db, 4);
      const first = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM staff'))!.n;
      expect(first).toBeGreaterThan(0);
      await seedDemoUsers(db, 4);
      await seedDemoData(db, 4); // must not add the demo data twice
      expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM staff'))!.n).toBe(first);
    } finally {
      await db.close();
    }
  });

  it('upgrades a database that only has the step 1 login table', async () => {
    const db = openEmptyDb();
    try {
      await db.exec(MIGRATIONS[0]);
      await db.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
        INSERT INTO schema_migrations (version) VALUES (1);
        INSERT INTO users (username, full_name, role, password_hash) VALUES ('keep', 'Kept User', 'staff', 'x');`);
      await migrate(db);
      expect(await db.get('SELECT username, active FROM users')).toEqual({ username: 'keep', active: true });
    } finally {
      await db.close();
    }
  });

  it('refuses inconsistent rows at the database level', async () => {
    const db = await openMemoryDb();
    try {
      await expect(
        db.run("INSERT INTO exam_sessions (course_name, starts_at, ends_at) VALUES ('x', '2026-12-14T10:00:00+05:00', '2026-12-14T10:00:00+05:00')"),
      ).rejects.toThrow();
      await expect(db.run("INSERT INTO rooms (name, capacity) VALUES ('r', 0)")).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it('keeps a user name and a room name unique whatever the letter case', async () => {
    const db = await openMemoryDb();
    try {
      await db.run("INSERT INTO users (username, full_name, role, password_hash) VALUES ('Ali', 'A', 'staff', 'x')");
      await expect(db.run("INSERT INTO users (username, full_name, role, password_hash) VALUES ('ALI', 'B', 'staff', 'x')")).rejects.toThrow();
      await db.run("INSERT INTO rooms (name) VALUES ('Hall 1')");
      await expect(db.run("INSERT INTO rooms (name) VALUES ('hall 1')")).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it('turns on row level security for every table, so Supabase\'s public Data API sees nothing', async () => {
    const db = await openMemoryDb();
    try {
      const tables = await db.all<{ relname: string; relrowsecurity: boolean }>(
        `SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
      );
      expect(tables.length).toBeGreaterThanOrEqual(7);
      expect(tables.filter((t) => !t.relrowsecurity).map((t) => t.relname)).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('keeps a time stamp as the same moment and returns it as campus time', async () => {
    const db = await openMemoryDb();
    try {
      await db.run("INSERT INTO exam_sessions (course_name, starts_at, ends_at) VALUES ('x', $1, $2)", [
        localToIso('2026-12-14', '09:00'),
        localToIso('2026-12-14', '12:00'),
      ]);
      const row = (await db.get<{ starts_at: string; ends_at: string }>('SELECT starts_at, ends_at FROM exam_sessions'))!;
      expect(row.starts_at).toBe('2026-12-14T09:00:00+05:00');
      expect(row.ends_at).toBe('2026-12-14T12:00:00+05:00');
    } finally {
      await db.close();
    }
  });
});
