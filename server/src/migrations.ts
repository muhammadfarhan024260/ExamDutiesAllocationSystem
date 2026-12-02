import type Database from 'better-sqlite3';

// Ordered schema changes. The database remembers how many have run in PRAGMA user_version.
// Never edit a migration that has shipped: add a new one at the end.
export const MIGRATIONS: string[] = [
  // 1: logins
  `CREATE TABLE IF NOT EXISTS users (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     username TEXT NOT NULL UNIQUE COLLATE NOCASE,
     full_name TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('coordinator', 'staff')),
     password_hash TEXT NOT NULL
   );`,

  // 2: exam data. Staff and sessions are never deleted while in use; staff are deactivated instead.
  `ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1));

   CREATE TABLE staff (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
     department TEXT NOT NULL,
     designation TEXT,
     max_duties INTEGER NOT NULL CHECK (max_duties >= 0),
     max_hours REAL CHECK (max_hours IS NULL OR max_hours > 0)
   );

   CREATE TABLE staff_unavailability (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
     starts_at TEXT NOT NULL,
     ends_at TEXT NOT NULL,
     note TEXT,
     CHECK (ends_at > starts_at)
   );
   CREATE INDEX idx_unavailability_staff ON staff_unavailability(staff_id, starts_at);

   CREATE TABLE rooms (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     capacity INTEGER CHECK (capacity IS NULL OR capacity > 0)
   );

   CREATE TABLE exam_sessions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     course_name TEXT NOT NULL,
     course_code TEXT,
     starts_at TEXT NOT NULL,
     ends_at TEXT NOT NULL,
     CHECK (ends_at > starts_at)
   );
   CREATE INDEX idx_exam_sessions_start ON exam_sessions(starts_at);

   -- One row per room used by an exam: this is the unit that gets invigilators.
   CREATE TABLE session_rooms (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
     room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
     invigilators_required INTEGER NOT NULL CHECK (invigilators_required >= 1),
     UNIQUE (session_id, room_id)
   );`,
];

export function migrate(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let i = current; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]);
      db.pragma(`user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}
