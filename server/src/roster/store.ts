import type { Queryable } from '../db';
import { HttpError } from '../http';
import { DraftRoster } from './draft';
import { deepFreeze } from './freeze';
import type { ChangeEntry, PublishedSnapshot, Seat } from './types';

export interface RosterRow {
  id: number;
  name: string;
  status: 'draft' | 'published';
  created_by: number;
  created_at: string;
}

// The same seven columns in the draft table and in the version table, named the way Seat names them.
const SEAT_COLUMNS = `session_room_id AS "sessionRoomId", session_id AS "sessionId", course_name AS "courseName",
  course_code AS "courseCode", room_name AS "roomName", starts_at AS "startsAt", ends_at AS "endsAt", required`;

export async function findRoster(q: Queryable, id: number, lock = false): Promise<RosterRow> {
  const row = await q.get<RosterRow>(`SELECT id, name, status, created_by, created_at FROM rosters WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!row) throw new HttpError(404, 'That roster was not found.');
  return row;
}

export async function staffNames(q: Queryable): Promise<Map<number, string>> {
  const rows = await q.all<{ id: number; full_name: string }>('SELECT s.id, u.full_name FROM staff s JOIN users u ON u.id = s.user_id');
  return new Map(rows.map((r) => [r.id, r.full_name]));
}

// ---- Draft ----

// The rooms of every exam in the timetable right now, as seats.
export async function currentSeats(q: Queryable): Promise<Seat[]> {
  return q.all<Seat>(
    `SELECT sr.id AS "sessionRoomId", s.id AS "sessionId", s.course_name AS "courseName", s.course_code AS "courseCode",
            r.name AS "roomName", s.starts_at AS "startsAt", s.ends_at AS "endsAt", sr.invigilators_required AS required
     FROM session_rooms sr JOIN exam_sessions s ON s.id = sr.session_id JOIN rooms r ON r.id = sr.room_id
     ORDER BY s.starts_at, r.name, sr.id`,
  );
}

export async function createDraft(tx: Queryable, name: string, userId: number, seats: readonly Seat[]): Promise<number> {
  const roster = (await tx.get<{ id: number }>('INSERT INTO rosters (name, created_by) VALUES ($1, $2) RETURNING id', [name, userId]))!;
  await tx.run(
    `INSERT INTO roster_seats (roster_id, session_room_id, session_id, course_name, course_code, room_name, starts_at, ends_at, required)
     SELECT $1::int, * FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::timestamptz[], $8::timestamptz[], $9::int[])`,
    [
      roster.id,
      seats.map((s) => s.sessionRoomId),
      seats.map((s) => s.sessionId),
      seats.map((s) => s.courseName),
      seats.map((s) => s.courseCode),
      seats.map((s) => s.roomName),
      seats.map((s) => s.startsAt),
      seats.map((s) => s.endsAt),
      seats.map((s) => s.required),
    ],
  );
  return roster.id;
}

export async function loadDraft(q: Queryable, rosterId: number): Promise<DraftRoster> {
  const seats = await q.all<Seat>(`SELECT ${SEAT_COLUMNS} FROM roster_seats WHERE roster_id = $1 ORDER BY starts_at, session_room_id`, [rosterId]);
  const duties = await q.all<{ staffId: number; sessionRoomId: number }>(
    'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
    [rosterId],
  );
  return new DraftRoster(seats, duties);
}

// The draft's people are rewritten as they now stand. The seats do not change.
export async function saveDraft(tx: Queryable, rosterId: number, draft: DraftRoster): Promise<void> {
  const duties = draft.duties;
  await tx.run('DELETE FROM roster_duties WHERE roster_id = $1', [rosterId]);
  if (duties.length === 0) return;
  await tx.run(
    'INSERT INTO roster_duties (roster_id, session_room_id, staff_id) SELECT $1::int, * FROM unnest($2::int[], $3::int[])',
    [rosterId, duties.map((d) => d.sessionRoomId), duties.map((d) => d.staffId)],
  );
}

// ---- Published versions ----

export async function insertVersion(tx: Queryable, rosterId: number, snapshot: PublishedSnapshot): Promise<void> {
  const version = (await tx.get<{ id: number }>(
    'INSERT INTO roster_versions (roster_id, version, published_by, published_at) VALUES ($1, $2, $3, $4) RETURNING id',
    [rosterId, snapshot.version, snapshot.publishedBy, snapshot.publishedAt],
  ))!;
  const seats = snapshot.seats;
  await tx.run(
    `INSERT INTO roster_version_seats (version_id, session_room_id, session_id, course_name, course_code, room_name, starts_at, ends_at, required)
     SELECT $1::int, * FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::timestamptz[], $8::timestamptz[], $9::int[])`,
    [
      version.id,
      seats.map((s) => s.sessionRoomId),
      seats.map((s) => s.sessionId),
      seats.map((s) => s.courseName),
      seats.map((s) => s.courseCode),
      seats.map((s) => s.roomName),
      seats.map((s) => s.startsAt),
      seats.map((s) => s.endsAt),
      seats.map((s) => s.required),
    ],
  );
  const duties = snapshot.duties;
  if (duties.length > 0) {
    await tx.run(
      'INSERT INTO roster_version_duties (version_id, session_room_id, staff_id) SELECT $1::int, * FROM unnest($2::int[], $3::int[])',
      [version.id, duties.map((d) => d.sessionRoomId), duties.map((d) => d.staffId)],
    );
  }
}

export async function loadVersion(q: Queryable, rosterId: number, version: number): Promise<PublishedSnapshot | undefined> {
  const head = await q.get<{ id: number; version: number; published_by: number; published_at: string }>(
    'SELECT id, version, published_by, published_at FROM roster_versions WHERE roster_id = $1 AND version = $2',
    [rosterId, version],
  );
  return head && (await readVersion(q, head));
}

export async function loadLatest(q: Queryable, rosterId: number): Promise<PublishedSnapshot> {
  const head = await q.get<{ id: number; version: number; published_by: number; published_at: string }>(
    'SELECT id, version, published_by, published_at FROM roster_versions WHERE roster_id = $1 ORDER BY version DESC LIMIT 1',
    [rosterId],
  );
  if (!head) throw new HttpError(404, 'That roster has no published version.');
  return readVersion(q, head);
}

async function readVersion(q: Queryable, head: { id: number; version: number; published_by: number; published_at: string }): Promise<PublishedSnapshot> {
  const seats = await q.all<Seat>(`SELECT ${SEAT_COLUMNS} FROM roster_version_seats WHERE version_id = $1 ORDER BY starts_at, session_room_id`, [head.id]);
  const duties = await q.all<{ staffId: number; sessionRoomId: number }>(
    'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_version_duties WHERE version_id = $1 ORDER BY session_room_id, staff_id',
    [head.id],
  );
  return deepFreeze({ version: head.version, publishedBy: head.published_by, publishedAt: head.published_at, seats, duties });
}

export async function listVersions(q: Queryable, rosterId: number) {
  return q.all<{ version: number; publishedAt: string; publishedBy: string }>(
    `SELECT v.version, v.published_at AS "publishedAt", u.full_name AS "publishedBy"
     FROM roster_versions v JOIN users u ON u.id = v.published_by WHERE v.roster_id = $1 ORDER BY v.version`,
    [rosterId],
  );
}

// ---- Change log and notifications ----

export async function insertChanges(tx: Queryable, rosterId: number, entries: readonly ChangeEntry[]): Promise<void> {
  for (const e of entries) {
    const op = e.op;
    await tx.run(
      `INSERT INTO roster_changes (roster_id, version, user_id, at, kind, session_room_id, staff_id, from_staff_id, to_staff_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        rosterId,
        e.version,
        e.userId,
        e.at,
        op.kind,
        'sessionRoomId' in op ? op.sessionRoomId : null,
        'staffId' in op ? op.staffId : null,
        'fromStaffId' in op ? op.fromStaffId : null,
        'toStaffId' in op ? op.toStaffId : null,
      ],
    );
  }
}

export async function insertNotifications(
  tx: Queryable,
  rosterId: number,
  version: number,
  items: readonly { userId: number; message: string }[],
): Promise<void> {
  if (items.length === 0) return;
  await tx.run(
    'INSERT INTO notifications (user_id, roster_id, version, message) SELECT t.u, $1::int, $2::int, t.m FROM unnest($3::int[], $4::text[]) AS t(u, m)',
    [rosterId, version, items.map((i) => i.userId), items.map((i) => i.message)],
  );
}

export async function userIdsOfStaff(q: Queryable, staffIds: readonly number[]): Promise<Map<number, number>> {
  if (staffIds.length === 0) return new Map();
  const rows = await q.all<{ id: number; user_id: number }>('SELECT id, user_id FROM staff WHERE id = ANY($1::int[])', [staffIds]);
  return new Map(rows.map((r) => [r.id, r.user_id]));
}
