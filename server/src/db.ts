import bcrypt from 'bcrypt';
import { Pool, types as pgTypes } from 'pg';
import type { PoolClient, QueryResult } from 'pg';
import { localToIso, pgTimestampToCampusIso } from './time';

// The database is PostgreSQL, hosted on Supabase. The server talks to it directly with the
// `pg` library over DATABASE_URL. It does not use Supabase Auth or the Supabase client:
// login is our own (bcrypt and a token), so the Supabase keys are not needed here.

export type Role = 'coordinator' | 'staff';

export interface UserRow {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  password_hash: string;
  active: boolean;
}

// What the routes use to read and write. `$1`, `$2` ... mark the values.
export interface Queryable {
  all<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<number>; // rows changed
  exec(sql: string): Promise<void>; // several statements at once, no values
}

export interface Db extends Queryable {
  // Everything inside `fn` commits together, or none of it does if `fn` throws.
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Times come back as campus time stamps (see time.ts) and counts come back as numbers.
export const TIMESTAMPTZ_OID = 1184;
export const INT8_OID = 20;
pgTypes.setTypeParser(TIMESTAMPTZ_OID, pgTimestampToCampusIso);
pgTypes.setTypeParser(INT8_OID, (v: string) => Number(v));

function wrap(q: { query(text: string, values?: unknown[]): Promise<QueryResult> }): Queryable {
  return {
    async all(sql, params) {
      return (await q.query(sql, params)).rows;
    },
    async get(sql, params) {
      return (await q.query(sql, params)).rows[0];
    },
    async run(sql, params) {
      return (await q.query(sql, params)).rowCount ?? 0;
    },
    async exec(sql) {
      await q.query(sql); // no values, so Postgres accepts several statements
    },
  };
}

function isLocal(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function connect(url: string): Db {
  const pool = new Pool({
    connectionString: url,
    max: 10,
    // Supabase requires an encrypted connection. A local Postgres does not.
    ssl: isLocal(url) ? undefined : { rejectUnauthorized: false },
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const client: PoolClient = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(wrap(client));
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

// ---- Demo data. Every person, room and exam below is invented for development and the demo. ----

export const DEMO_USERS = [
  { username: 'coordinator', fullName: 'Demo Coordinator (invented)', role: 'coordinator' as Role, password: 'demo-coordinator-1' },
  { username: 'staff', fullName: 'Demo Staff Member (invented)', role: 'staff' as Role, password: 'demo-staff-1' },
];

export async function seedDemoUsers(db: Db, rounds = 10): Promise<void> {
  for (const u of DEMO_USERS) {
    await db.run(
      'INSERT INTO users (username, full_name, role, password_hash) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
      [u.username, u.fullName, u.role, bcrypt.hashSync(u.password, rounds)],
    );
  }
}

const DEMO_STAFF = [
  { username: 'staff', department: 'Software Engineering', designation: 'Lecturer', maxDuties: 4, maxHours: 12 },
  { username: 'demo-t1', fullName: 'Demo Teacher One (invented)', department: 'Software Engineering', designation: 'Lecturer', maxDuties: 5, maxHours: 15 },
  { username: 'demo-t2', fullName: 'Demo Teacher Two (invented)', department: 'Software Engineering', designation: 'Assistant Professor', maxDuties: 4, maxHours: 12 },
  { username: 'demo-t3', fullName: 'Demo Teacher Three (invented)', department: 'Computer Science', designation: 'Lecturer', maxDuties: 6, maxHours: null },
  { username: 'demo-t4', fullName: 'Demo Teacher Four (invented)', department: 'Computer Science', designation: 'Lab Engineer', maxDuties: 3, maxHours: 9 },
  { username: 'demo-t5', fullName: 'Demo Teacher Five (invented)', department: 'Software Engineering', designation: 'Lecturer', maxDuties: 5, maxHours: null },
];

// Fills an empty database with a few invented records so the app has something to show.
export async function seedDemoData(db: Db, rounds = 10): Promise<void> {
  const existing = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM staff');
  if (existing && existing.n > 0) return;
  const hash = bcrypt.hashSync('demo-staff-1', rounds);
  await db.transaction(async (tx) => {
    for (const s of DEMO_STAFF) {
      let user = await tx.get<{ id: number }>('SELECT id FROM users WHERE lower(username) = lower($1)', [s.username]);
      if (!user) {
        user = await tx.get<{ id: number }>(
          "INSERT INTO users (username, full_name, role, password_hash) VALUES ($1, $2, 'staff', $3) RETURNING id",
          [s.username, (s as { fullName?: string }).fullName, hash],
        );
      }
      await tx.run('INSERT INTO staff (user_id, department, designation, max_duties, max_hours) VALUES ($1, $2, $3, $4, $5)', [
        user!.id,
        s.department,
        s.designation,
        s.maxDuties,
        s.maxHours,
      ]);
    }
    const roomIds: number[] = [];
    for (const [name, cap] of [['Room A-101', 60], ['Room A-102', 60], ['Room B-201', 40], ['Hall 1', 120]] as const) {
      const r = await tx.get<{ id: number }>('INSERT INTO rooms (name, capacity) VALUES ($1, $2) RETURNING id', [name, cap]);
      roomIds.push(r!.id);
    }
    const date = '2026-12-14';
    const addSession = async (course: string, code: string, startsAt: string, endsAt: string, rooms: [number, number][]) => {
      const s = await tx.get<{ id: number }>(
        'INSERT INTO exam_sessions (course_name, course_code, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id',
        [course, code, startsAt, endsAt],
      );
      for (const [room, n] of rooms) {
        await tx.run('INSERT INTO session_rooms (session_id, room_id, invigilators_required) VALUES ($1, $2, $3)', [s!.id, room, n]);
      }
    };
    await addSession('Software Construction (invented exam)', 'XXX-000', localToIso(date, '09:00'), localToIso(date, '12:00'), [[roomIds[0], 2], [roomIds[1], 2]]);
    await addSession('Data Structures (invented exam)', 'XXX-001', localToIso(date, '11:00'), localToIso(date, '13:00'), [[roomIds[3], 3]]);
    await addSession('Operating Systems (invented exam)', 'XXX-002', localToIso('2026-12-15', '14:00'), localToIso('2026-12-15', '16:00'), [[roomIds[2], 2]]);
  });
}
