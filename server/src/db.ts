import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { migrate } from './migrations';
import { localToIso } from './time';

export type Role = 'coordinator' | 'staff';

export interface UserRow {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  password_hash: string;
  active: number;
}

export type Db = Database.Database;

export function openDb(file: string = process.env.DB_FILE ?? 'exam-duties.sqlite'): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

// ---- Demo data. Every person, room and exam below is invented for development and the demo. ----

export const DEMO_USERS = [
  { username: 'coordinator', fullName: 'Demo Coordinator (invented)', role: 'coordinator' as Role, password: 'demo-coordinator-1' },
  { username: 'staff', fullName: 'Demo Staff Member (invented)', role: 'staff' as Role, password: 'demo-staff-1' },
];

export function seedDemoUsers(db: Db, rounds = 10): void {
  const insert = db.prepare(
    'INSERT OR IGNORE INTO users (username, full_name, role, password_hash) VALUES (?, ?, ?, ?)',
  );
  for (const u of DEMO_USERS) {
    insert.run(u.username, u.fullName, u.role, bcrypt.hashSync(u.password, rounds));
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
export function seedDemoData(db: Db, rounds = 10): void {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM staff').get() as { n: number };
  if (n > 0) return;
  const hash = bcrypt.hashSync('demo-staff-1', rounds);
  db.transaction(() => {
    for (const s of DEMO_STAFF) {
      let user = db.prepare('SELECT id FROM users WHERE username = ?').get(s.username) as { id: number } | undefined;
      if (!user) {
        const r = db
          .prepare("INSERT INTO users (username, full_name, role, password_hash) VALUES (?, ?, 'staff', ?)")
          .run(s.username, (s as { fullName?: string }).fullName, hash);
        user = { id: Number(r.lastInsertRowid) };
      }
      db.prepare('INSERT INTO staff (user_id, department, designation, max_duties, max_hours) VALUES (?, ?, ?, ?, ?)').run(
        user.id,
        s.department,
        s.designation,
        s.maxDuties,
        s.maxHours,
      );
    }
    const room = db.prepare('INSERT INTO rooms (name, capacity) VALUES (?, ?)');
    const roomIds = [['Room A-101', 60], ['Room A-102', 60], ['Room B-201', 40], ['Hall 1', 120]].map(
      ([name, cap]) => Number(room.run(name, cap).lastInsertRowid),
    );
    const date = '2026-12-14';
    const session = db.prepare('INSERT INTO exam_sessions (course_name, course_code, starts_at, ends_at) VALUES (?, ?, ?, ?)');
    const link = db.prepare('INSERT INTO session_rooms (session_id, room_id, invigilators_required) VALUES (?, ?, ?)');
    const s1 = Number(session.run('Software Construction (invented exam)', 'XXX-000', localToIso(date, '09:00'), localToIso(date, '12:00')).lastInsertRowid);
    link.run(s1, roomIds[0], 2);
    link.run(s1, roomIds[1], 2);
    const s2 = Number(session.run('Data Structures (invented exam)', 'XXX-001', localToIso(date, '11:00'), localToIso(date, '13:00')).lastInsertRowid);
    link.run(s2, roomIds[3], 3);
    const s3 = Number(session.run('Operating Systems (invented exam)', 'XXX-002', localToIso('2026-12-15', '14:00'), localToIso('2026-12-15', '16:00')).lastInsertRowid);
    link.run(s3, roomIds[2], 2);
  })();
}
