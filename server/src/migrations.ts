import type { Db } from './db';

// Ordered schema changes for PostgreSQL (Supabase). Applied ones are listed in `schema_migrations`.
// Never edit a migration that has shipped: add a new one at the end.
//
// Supabase exposes every table in the `public` schema through its Data API, which anyone holding the
// public (anon) key can call. So EVERY new table must turn on row level security in the same migration.
// With no policies that means the Data API sees nothing. Our server connects as the database owner,
// which is not limited by row level security, so it is not affected.
export const MIGRATIONS: string[] = [
  // 1: logins
  `CREATE TABLE users (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     username TEXT NOT NULL,
     full_name TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('coordinator', 'staff')),
     password_hash TEXT NOT NULL
   );
   CREATE UNIQUE INDEX users_username_key ON users (lower(username));
   ALTER TABLE users ENABLE ROW LEVEL SECURITY;`,

  // 2: exam data. Staff and sessions are never deleted while in use; staff are deactivated instead.
  `ALTER TABLE users ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;

   CREATE TABLE staff (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
     department TEXT NOT NULL,
     designation TEXT,
     max_duties INTEGER NOT NULL CHECK (max_duties >= 0),
     max_hours DOUBLE PRECISION CHECK (max_hours IS NULL OR max_hours > 0)
   );

   CREATE TABLE staff_unavailability (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
     starts_at TIMESTAMPTZ NOT NULL,
     ends_at TIMESTAMPTZ NOT NULL,
     note TEXT,
     CHECK (ends_at > starts_at)
   );
   CREATE INDEX idx_unavailability_staff ON staff_unavailability(staff_id, starts_at);

   CREATE TABLE rooms (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     name TEXT NOT NULL,
     capacity INTEGER CHECK (capacity IS NULL OR capacity > 0)
   );
   CREATE UNIQUE INDEX rooms_name_key ON rooms (lower(name));

   CREATE TABLE exam_sessions (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     course_name TEXT NOT NULL,
     course_code TEXT,
     starts_at TIMESTAMPTZ NOT NULL,
     ends_at TIMESTAMPTZ NOT NULL,
     CHECK (ends_at > starts_at)
   );
   CREATE INDEX idx_exam_sessions_start ON exam_sessions(starts_at);

   -- One row per room used by an exam: this is the unit that gets invigilators.
   CREATE TABLE session_rooms (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
     room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
     invigilators_required INTEGER NOT NULL CHECK (invigilators_required >= 1),
     UNIQUE (session_id, room_id)
   );

   ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
   ALTER TABLE staff_unavailability ENABLE ROW LEVEL SECURITY;
   ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
   ALTER TABLE exam_sessions ENABLE ROW LEVEL SECURITY;
   ALTER TABLE session_rooms ENABLE ROW LEVEL SECURITY;`,
];

// Any fixed number will do: it makes two servers starting at the same moment take turns migrating.
const MIGRATION_LOCK = 727001;

export async function migrate(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await tx.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
    );
    await tx.exec('ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY');
    const done = new Set((await tx.all<{ version: number }>('SELECT version FROM schema_migrations')).map((r) => r.version));
    for (let i = 0; i < MIGRATIONS.length; i++) {
      const version = i + 1;
      if (done.has(version)) continue;
      await tx.exec(MIGRATIONS[i]);
      await tx.run('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
    }
  });
}
