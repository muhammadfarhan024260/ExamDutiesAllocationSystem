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

  // 3: rosters (Module 3). A roster is first an editable draft, then published as numbered, read-only versions.
  `CREATE TABLE rosters (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     name TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
     created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );

   -- The draft. Each seat is a copy of one room of one exam as it was when the draft was made, so a later
   -- edit to the timetable does not silently change a roster. Both tables are editable until publishing.
   CREATE TABLE roster_seats (
     roster_id INTEGER NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
     session_room_id INTEGER NOT NULL,
     session_id INTEGER NOT NULL,
     course_name TEXT NOT NULL,
     course_code TEXT,
     room_name TEXT NOT NULL,
     starts_at TIMESTAMPTZ NOT NULL,
     ends_at TIMESTAMPTZ NOT NULL,
     required INTEGER NOT NULL CHECK (required >= 1),
     CHECK (ends_at > starts_at),
     PRIMARY KEY (roster_id, session_room_id)
   );
   CREATE TABLE roster_duties (
     roster_id INTEGER NOT NULL,
     session_room_id INTEGER NOT NULL,
     staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
     PRIMARY KEY (roster_id, session_room_id, staff_id),
     FOREIGN KEY (roster_id, session_room_id) REFERENCES roster_seats(roster_id, session_room_id) ON DELETE CASCADE
   );

   -- Published versions. Rows here are never updated or deleted (see the trigger below). A change makes a new version.
   CREATE TABLE roster_versions (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     roster_id INTEGER NOT NULL REFERENCES rosters(id) ON DELETE RESTRICT,
     version INTEGER NOT NULL CHECK (version >= 1),
     published_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
     published_at TIMESTAMPTZ NOT NULL,
     UNIQUE (roster_id, version)
   );
   CREATE TABLE roster_version_seats (
     version_id INTEGER NOT NULL REFERENCES roster_versions(id) ON DELETE RESTRICT,
     session_room_id INTEGER NOT NULL,
     session_id INTEGER NOT NULL,
     course_name TEXT NOT NULL,
     course_code TEXT,
     room_name TEXT NOT NULL,
     starts_at TIMESTAMPTZ NOT NULL,
     ends_at TIMESTAMPTZ NOT NULL,
     required INTEGER NOT NULL CHECK (required >= 1),
     PRIMARY KEY (version_id, session_room_id)
   );
   CREATE TABLE roster_version_duties (
     version_id INTEGER NOT NULL,
     session_room_id INTEGER NOT NULL,
     staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
     PRIMARY KEY (version_id, session_room_id, staff_id),
     FOREIGN KEY (version_id, session_room_id) REFERENCES roster_version_seats(version_id, session_room_id) ON DELETE RESTRICT
   );
   CREATE INDEX idx_version_duties_staff ON roster_version_duties(staff_id);

   -- Who changed what and when, after publishing.
   CREATE TABLE roster_changes (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     roster_id INTEGER NOT NULL REFERENCES rosters(id) ON DELETE RESTRICT,
     version INTEGER NOT NULL,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
     at TIMESTAMPTZ NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('publish', 'assign', 'unassign', 'replace')),
     session_room_id INTEGER,
     staff_id INTEGER REFERENCES staff(id) ON DELETE RESTRICT,
     from_staff_id INTEGER REFERENCES staff(id) ON DELETE RESTRICT,
     to_staff_id INTEGER REFERENCES staff(id) ON DELETE RESTRICT
   );
   CREATE INDEX idx_roster_changes_roster ON roster_changes(roster_id, id);

   -- A staff member is told when their published duties change. Only read_at ever changes.
   CREATE TABLE notifications (
     id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
     roster_id INTEGER NOT NULL REFERENCES rosters(id) ON DELETE RESTRICT,
     version INTEGER NOT NULL,
     message TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     read_at TIMESTAMPTZ
   );
   CREATE INDEX idx_notifications_user ON notifications(user_id, id);

   -- Published rosters are read-only in the database itself, not only in the code.
   CREATE FUNCTION reject_published_change() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     RAISE EXCEPTION 'A published roster cannot be changed. Make a new version instead.';
   END;
   $$;
   CREATE TRIGGER roster_versions_read_only BEFORE UPDATE OR DELETE ON roster_versions
     FOR EACH ROW EXECUTE FUNCTION reject_published_change();
   CREATE TRIGGER roster_version_seats_read_only BEFORE UPDATE OR DELETE ON roster_version_seats
     FOR EACH ROW EXECUTE FUNCTION reject_published_change();
   CREATE TRIGGER roster_version_duties_read_only BEFORE UPDATE OR DELETE ON roster_version_duties
     FOR EACH ROW EXECUTE FUNCTION reject_published_change();
   CREATE TRIGGER roster_changes_read_only BEFORE UPDATE OR DELETE ON roster_changes
     FOR EACH ROW EXECUTE FUNCTION reject_published_change();

   ALTER TABLE rosters ENABLE ROW LEVEL SECURITY;
   ALTER TABLE roster_seats ENABLE ROW LEVEL SECURITY;
   ALTER TABLE roster_duties ENABLE ROW LEVEL SECURITY;
   ALTER TABLE roster_versions ENABLE ROW LEVEL SECURITY;
   ALTER TABLE roster_version_seats ENABLE ROW LEVEL SECURITY;
   ALTER TABLE roster_version_duties ENABLE ROW LEVEL SECURITY;
   ALTER TABLE roster_changes ENABLE ROW LEVEL SECURITY;
   ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;`,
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
