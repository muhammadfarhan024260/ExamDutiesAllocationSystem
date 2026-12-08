import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { openDb, seedDemoData, seedDemoUsers } from '../src/db';
import { MIGRATIONS } from '../src/migrations';
import { addDays, intervalsOverlap, isRealDate, isTime, localToIso, splitIso } from '../src/time';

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

describe('storage', () => {
  it('keeps data across a restart and applies each migration once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'exam-duties-'));
    const file = join(dir, 'test.sqlite');
    try {
      const first = openDb(file);
      seedDemoUsers(first, 4);
      seedDemoData(first, 4);
      const staffCount = (first.prepare('SELECT COUNT(*) AS n FROM staff').get() as { n: number }).n;
      expect(staffCount).toBeGreaterThan(0);
      expect(first.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
      first.close();

      const second = openDb(file);
      seedDemoData(second, 4); // must not add the demo data twice
      expect((second.prepare('SELECT COUNT(*) AS n FROM staff').get() as { n: number }).n).toBe(staffCount);
      expect(second.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('upgrades a database that only has the step 1 login table', () => {
    const dir = mkdtempSync(join(tmpdir(), 'exam-duties-'));
    const file = join(dir, 'old.sqlite');
    try {
      const Database = require('better-sqlite3');
      const old = new Database(file);
      old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        full_name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('coordinator','staff')), password_hash TEXT NOT NULL);
        INSERT INTO users (username, full_name, role, password_hash) VALUES ('keep', 'Kept User', 'staff', 'x');`);
      old.close();
      const db = openDb(file);
      const row = db.prepare('SELECT username, active FROM users').get() as { username: string; active: number };
      expect(row).toEqual({ username: 'keep', active: 1 });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses inconsistent rows at the database level', () => {
    const db = openDb(':memory:');
    expect(() => db.prepare("INSERT INTO exam_sessions (course_name, starts_at, ends_at) VALUES ('x', '2026-12-14T10:00:00+05:00', '2026-12-14T10:00:00+05:00')").run()).toThrow();
    expect(() => db.prepare("INSERT INTO rooms (name, capacity) VALUES ('r', 0)").run()).toThrow();
    db.close();
  });
});
