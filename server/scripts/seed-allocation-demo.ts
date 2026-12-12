import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import path from 'node:path';
import { connect, type Db, type Queryable } from '../src/db';
import { currentSeats, createDraft } from '../src/roster/store';
import { localToIso } from '../src/time';

const DEMO_PASSWORD = 'DemoAlloc-2026!';
const ROSTER_NAME = 'DEMO Draft Roster';
const STAFF = Array.from({ length: 12 }, (_, index) => {
  const number = index + 1;
  return {
    username: `demo-staff-${String(number).padStart(2, '0')}`,
    fullName: `DEMO Staff ${String(number).padStart(2, '0')}`,
    active: number !== 12,
    maxDuties: 3 + (index % 4),
    maxHours: number <= 8 ? 2 : number <= 10 ? 4 : null,
  };
});
const ROOMS = [
  { name: 'DEMO Room A', capacity: 30, required: 1 },
  { name: 'DEMO Room B', capacity: 30, required: 2 },
  { name: 'DEMO Room C', capacity: 30, required: 2 },
] as const;
const EXAMS = [
  { name: 'DEMO Exam 01', code: 'DEMO-001', date: '2026-12-14', start: '09:00', end: '11:00' },
  { name: 'DEMO Exam 02', code: 'DEMO-002', date: '2026-12-14', start: '13:00', end: '15:00' },
  { name: 'DEMO Exam 03', code: 'DEMO-003', date: '2026-12-15', start: '09:00', end: '11:00' },
  { name: 'DEMO Exam 04', code: 'DEMO-004', date: '2026-12-15', start: '13:00', end: '15:00' },
] as const;
const UNAVAILABLE_STAFF = [1, 2] as const;

export type SeedResult =
  | { status: 'created'; rosterId: number; seatCount: number; staffUsernames: string[]; password: string }
  | { status: 'exists' };

export interface CleanResult {
  staffUsers: number;
  staffRecords: number;
  unavailability: number;
  roster: number;
  rosterSeats: number;
  rosterDuties: number;
  sessionRooms: number;
  examSessions: number;
  rooms: number;
}

async function count(q: Queryable, sql: string, params: unknown[] = []): Promise<number> {
  const row = await q.get<{ n: number }>(sql, params);
  return row?.n ?? 0;
}

async function hasSeedMarkers(q: Queryable): Promise<boolean> {
  const row = await q.get<{ users: number; rooms: number; exams: number; rosters: number }>(
    `SELECT
       (SELECT COUNT(*) FROM users WHERE lower(username) = ANY($1::text[])) AS users,
       (SELECT COUNT(*) FROM rooms WHERE lower(name) = ANY($2::text[])) AS rooms,
       (SELECT COUNT(*) FROM exam_sessions WHERE lower(course_name) = ANY($3::text[])) AS exams,
       (SELECT COUNT(*) FROM rosters WHERE lower(name) = lower($4)) AS rosters`,
    [
      STAFF.map((staff) => staff.username),
      ROOMS.map((room) => room.name.toLowerCase()),
      EXAMS.map((exam) => exam.name.toLowerCase()),
      ROSTER_NAME,
    ],
  );
  return Boolean(row && (row.users > 0 || row.rooms > 0 || row.exams > 0 || row.rosters > 0));
}

export async function seedAllocationDemo(db: Db): Promise<SeedResult> {
  return db.transaction(async (tx) => {
    if (await hasSeedMarkers(tx)) return { status: 'exists' };

    const coordinator = await tx.get<{ id: number }>(
      "SELECT id FROM users WHERE lower(username) = 'coordinator' AND role = 'coordinator'",
    );
    if (!coordinator) {
      throw new Error('Coordinator demo account not found. Start the server once to seed the demo accounts, then retry.');
    }

    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const staffIds: number[] = [];
    for (const staff of STAFF) {
      const user = await tx.get<{ id: number }>(
        `INSERT INTO users (username, full_name, role, password_hash, active)
         VALUES ($1, $2, 'staff', $3, $4) RETURNING id`,
        [staff.username, staff.fullName, passwordHash, staff.active],
      );
      const record = await tx.get<{ id: number }>(
        `INSERT INTO staff (user_id, department, designation, max_duties, max_hours)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [user!.id, 'Software Engineering', 'Lecturer', staff.maxDuties, staff.maxHours],
      );
      staffIds.push(record!.id);
    }

    for (const index of UNAVAILABLE_STAFF) {
      await tx.run(
        'INSERT INTO staff_unavailability (staff_id, starts_at, ends_at, note) VALUES ($1, $2, $3, $4)',
        [
          staffIds[index],
          localToIso(EXAMS[0].date, '09:30'),
          localToIso(EXAMS[0].date, '10:30'),
          'DEMO unavailable during the first exam (invented).',
        ],
      );
    }

    const roomIds: number[] = [];
    for (const room of ROOMS) {
      const created = await tx.get<{ id: number }>(
        'INSERT INTO rooms (name, capacity) VALUES ($1, $2) RETURNING id',
        [room.name, room.capacity],
      );
      roomIds.push(created!.id);
    }

    const sessionIds: number[] = [];
    for (const exam of EXAMS) {
      const session = await tx.get<{ id: number }>(
        'INSERT INTO exam_sessions (course_name, course_code, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id',
        [exam.name, exam.code, localToIso(exam.date, exam.start), localToIso(exam.date, exam.end)],
      );
      sessionIds.push(session!.id);
      for (let index = 0; index < ROOMS.length; index += 1) {
        await tx.run(
          'INSERT INTO session_rooms (session_id, room_id, invigilators_required) VALUES ($1, $2, $3)',
          [session!.id, roomIds[index], ROOMS[index].required],
        );
      }
    }

    const sessionIdSet = new Set(sessionIds);
    const seats = (await currentSeats(tx)).filter((seat) => sessionIdSet.has(seat.sessionId));
    if (seats.length !== EXAMS.length * ROOMS.length) {
      throw new Error('The DEMO timetable did not produce the expected number of roster seats.');
    }
    const rosterId = await createDraft(tx, ROSTER_NAME, coordinator.id, seats);

    return {
      status: 'created',
      rosterId,
      seatCount: seats.length,
      staffUsernames: STAFF.map((staff) => staff.username),
      password: DEMO_PASSWORD,
    };
  });
}

export async function cleanAllocationDemo(db: Db): Promise<CleanResult> {
  return db.transaction(async (tx) => {
    const users = await tx.all<{ id: number; username: string }>(
      'SELECT id, username FROM users WHERE lower(username) = ANY($1::text[])',
      [STAFF.map((staff) => staff.username)],
    );
    const userIds = users.map((user) => user.id);
    const staff = userIds.length
      ? await tx.all<{ id: number }>('SELECT id FROM staff WHERE user_id = ANY($1::int[])', [userIds])
      : [];
    const staffIds = staff.map((record) => record.id);
    const rooms = await tx.all<{ id: number }>(
      'SELECT id FROM rooms WHERE lower(name) = ANY($1::text[])',
      [ROOMS.map((room) => room.name.toLowerCase())],
    );
    const roomIds = rooms.map((room) => room.id);
    const sessions = await tx.all<{ id: number }>(
      'SELECT id FROM exam_sessions WHERE lower(course_name) = ANY($1::text[])',
      [EXAMS.map((exam) => exam.name.toLowerCase())],
    );
    const sessionIds = sessions.map((session) => session.id);
    const rosters = await tx.all<{ id: number; status: string }>(
      'SELECT id, status FROM rosters WHERE lower(name) = lower($1)',
      [ROSTER_NAME],
    );
    if (rosters.length > 1) throw new Error('Cleanup stopped: more than one roster has the DEMO roster name.');
    const rosterId = rosters[0]?.id ?? -1;

    if (rosters[0]?.status !== undefined && rosters[0].status !== 'draft') {
      throw new Error('Cleanup stopped: the DEMO roster is published. Its version history is preserved.');
    }
    const historyCount = await count(
      tx,
      `SELECT
         (SELECT COUNT(*) FROM roster_versions WHERE roster_id = $1) +
         (SELECT COUNT(*) FROM roster_changes WHERE roster_id = $1) +
         (SELECT COUNT(*) FROM notifications WHERE roster_id = $1) AS n`,
      [rosterId],
    );
    if (historyCount > 0) {
      throw new Error('Cleanup stopped: the DEMO roster has published history that must be preserved.');
    }

    const externalRoomUses = await count(
      tx,
      `SELECT COUNT(*) AS n FROM session_rooms
       WHERE room_id = ANY($1::int[]) AND session_id <> ALL($2::int[])`,
      [roomIds, sessionIds],
    );
    if (externalRoomUses > 0) {
      throw new Error('Cleanup stopped: a DEMO room is also used by an exam outside this seed.');
    }

    const externalStaffReferences = await count(
      tx,
      `SELECT
         (SELECT COUNT(*) FROM roster_duties WHERE staff_id = ANY($1::int[]) AND roster_id <> $3) +
         (SELECT COUNT(*) FROM roster_version_duties WHERE staff_id = ANY($1::int[])) +
         (SELECT COUNT(*) FROM roster_changes
            WHERE roster_id <> $3 AND
              (staff_id = ANY($1::int[]) OR from_staff_id = ANY($1::int[]) OR to_staff_id = ANY($1::int[]))) +
         (SELECT COUNT(*) FROM rosters WHERE created_by = ANY($2::int[]) AND id <> $3) +
         (SELECT COUNT(*) FROM roster_versions WHERE published_by = ANY($2::int[])) +
         (SELECT COUNT(*) FROM roster_changes WHERE user_id = ANY($2::int[]) AND roster_id <> $3) +
         (SELECT COUNT(*) FROM notifications WHERE user_id = ANY($2::int[]) AND roster_id <> $3) AS n`,
      [staffIds, userIds, rosterId],
    );
    if (externalStaffReferences > 0) {
      throw new Error('Cleanup stopped: another roster or record refers to a DEMO staff member.');
    }

    const result: CleanResult = {
      staffUsers: users.length,
      staffRecords: staff.length,
      unavailability: await count(
        tx,
        'SELECT COUNT(*) AS n FROM staff_unavailability WHERE staff_id = ANY($1::int[])',
        [staffIds],
      ),
      roster: rosters.length,
      rosterSeats: rosterId > 0 ? await count(tx, 'SELECT COUNT(*) AS n FROM roster_seats WHERE roster_id = $1', [rosterId]) : 0,
      rosterDuties: rosterId > 0 ? await count(tx, 'SELECT COUNT(*) AS n FROM roster_duties WHERE roster_id = $1', [rosterId]) : 0,
      sessionRooms: sessionIds.length
        ? await count(tx, 'SELECT COUNT(*) AS n FROM session_rooms WHERE session_id = ANY($1::int[])', [sessionIds])
        : 0,
      examSessions: sessions.length,
      rooms: rooms.length,
    };

    if (rosterId > 0) {
      await tx.run('DELETE FROM roster_duties WHERE roster_id = $1', [rosterId]);
      await tx.run('DELETE FROM roster_seats WHERE roster_id = $1', [rosterId]);
      await tx.run('DELETE FROM rosters WHERE id = $1', [rosterId]);
    }
    if (staffIds.length) {
      await tx.run('DELETE FROM staff_unavailability WHERE staff_id = ANY($1::int[])', [staffIds]);
      await tx.run('DELETE FROM staff WHERE id = ANY($1::int[])', [staffIds]);
    }
    if (sessionIds.length) {
      await tx.run('DELETE FROM session_rooms WHERE session_id = ANY($1::int[])', [sessionIds]);
      await tx.run('DELETE FROM exam_sessions WHERE id = ANY($1::int[])', [sessionIds]);
    }
    if (roomIds.length) await tx.run('DELETE FROM rooms WHERE id = ANY($1::int[])', [roomIds]);
    if (userIds.length) await tx.run('DELETE FROM users WHERE id = ANY($1::int[])', [userIds]);

    return result;
  });
}

async function main(): Promise<void> {
  dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

  const mode = process.argv[2];
  if (mode !== 'seed' && mode !== 'clean') {
    throw new Error('Choose a command mode: seed or clean.');
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is missing.');

  let host: string;
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  console.log(`Target database host: ${host}`);
  if (process.env.CONFIRM_SEED !== 'yes') {
    throw new Error('Refusing to connect or write. Set CONFIRM_SEED=yes to confirm this database target.');
  }

  const db = connect(databaseUrl);
  try {
    if (mode === 'seed') {
      const result = await seedAllocationDemo(db);
      if (result.status === 'exists') {
        console.log('DEMO allocation data already exists. No changes were made.');
        return;
      }
      console.log(`DEMO allocation data was created in the database targeted by DATABASE_URL (host: ${host}).`);
      console.log(`Draft roster: ${ROSTER_NAME}, ${result.seatCount} seats, no duties assigned.`);
      console.log('Demo staff login usernames:');
      for (const username of result.staffUsernames) console.log(`  ${username}`);
      console.log(`Shared demo password: ${result.password}`);
    } else {
      const result = await cleanAllocationDemo(db);
      console.log(`Cleanup completed for the database targeted by DATABASE_URL (host: ${host}).`);
      console.log('Removed rows:', result);
    }
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'The DEMO allocation command failed.');
    process.exitCode = 1;
  });
}
