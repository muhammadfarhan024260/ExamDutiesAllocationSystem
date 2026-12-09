import { Router } from 'express';
import { z } from 'zod';
import type { makeAuth } from '../auth';
import type { Db, Queryable } from '../db';
import { HttpError, idParam, parse } from '../http';
import { addDays, dayStart, isRealDate, isTime, localToIso, splitIso } from '../time';

type Auth = ReturnType<typeof makeAuth>;

const dateField = z.string({ error: 'Enter the exam date.' }).refine(isRealDate, 'Enter a real date as YYYY-MM-DD.');
const timeField = z.string({ error: 'Enter a time.' }).refine(isTime, 'Enter the time as HH:MM on a 24-hour clock.');

const roomLine = z.object({
  roomId: z.number({ error: 'Choose a room.' }).int('Choose a room.'),
  invigilators: z
    .number({ error: 'Enter how many invigilators are needed.' })
    .int('Invigilators must be a whole number.')
    .min(1, 'Each room needs at least 1 invigilator.')
    .max(20, 'A room cannot need more than 20 invigilators.'),
});

const fields = {
  courseName: z.string({ error: 'Enter the course name.' }).trim().min(1, 'Enter the course name.').max(120, 'The course name is too long.'),
  courseCode: z.string().trim().max(20, 'The course code is too long.').nullable().optional(),
  date: dateField,
  start: timeField,
  end: timeField,
  rooms: z.array(roomLine, { error: 'Add at least one room.' }).min(1, 'Add at least one room.').max(40, 'That is too many rooms.'),
};

const createBody = z.object(fields);
const updateBody = z.object({
  courseName: fields.courseName.optional(),
  courseCode: fields.courseCode,
  date: fields.date.optional(),
  start: fields.start.optional(),
  end: fields.end.optional(),
  rooms: fields.rooms.optional(),
});

interface SessionRow {
  id: number;
  course_name: string;
  course_code: string | null;
  starts_at: string;
  ends_at: string;
}

export function sessionRoutes(db: Db, auth: Auth): Router {
  const router = Router();
  const guard = [auth.requireAuth, auth.requireRole('coordinator')];

  interface RoomLine {
    roomId: number;
    roomName: string;
    invigilators: number;
  }

  // The rooms of many exams in one query. One round trip matters because the database is remote.
  async function roomsFor(ids: number[]): Promise<Map<number, RoomLine[]>> {
    const byExam = new Map<number, RoomLine[]>(ids.map((id) => [id, []]));
    if (ids.length === 0) return byExam;
    const rows = await db.all<RoomLine & { sessionId: number }>(
      `SELECT sr.session_id AS "sessionId", sr.room_id AS "roomId", r.name AS "roomName", sr.invigilators_required AS invigilators
       FROM session_rooms sr JOIN rooms r ON r.id = sr.room_id WHERE sr.session_id = ANY($1::int[]) ORDER BY lower(r.name)`,
      [ids],
    );
    for (const { sessionId, ...line } of rows) byExam.get(sessionId)!.push(line);
    return byExam;
  }

  async function roomsOf(sessionId: number): Promise<RoomLine[]> {
    return (await roomsFor([sessionId])).get(sessionId)!;
  }

  async function presentAll(rows: SessionRow[]) {
    const roomsByExam = await roomsFor(rows.map((r) => r.id));
    return rows.map((s) => {
      const from = splitIso(s.starts_at);
      const to = splitIso(s.ends_at);
      const rooms = roomsByExam.get(s.id)!;
      return {
        id: s.id,
        courseName: s.course_name,
        courseCode: s.course_code,
        date: from.date,
        start: from.time,
        end: to.time,
        rooms,
        invigilatorsRequired: rooms.reduce((sum, r) => sum + r.invigilators, 0),
      };
    });
  }

  async function present(s: SessionRow) {
    return (await presentAll([s]))[0];
  }

  async function find(id: number, q: Queryable = db): Promise<SessionRow> {
    const row = await q.get<SessionRow>('SELECT * FROM exam_sessions WHERE id = $1', [id]);
    if (!row) throw new HttpError(404, 'That exam was not found.');
    return row;
  }

  // One room holds one exam at a time. A single exam may use many rooms.
  async function checkRooms(rooms: { roomId: number; invigilators: number }[], startsAt: string, endsAt: string, exceptSession?: number): Promise<void> {
    const seen = new Set<number>();
    for (const line of rooms) {
      if (seen.has(line.roomId)) throw new HttpError(400, 'A room can appear only once in an exam.');
      seen.add(line.roomId);
      const room = await db.get<{ name: string }>('SELECT name FROM rooms WHERE id = $1', [line.roomId]);
      if (!room) throw new HttpError(400, 'One of the chosen rooms does not exist.');
      const clash = await db.get<{ course_name: string; starts_at: string; ends_at: string }>(
        `SELECT s.course_name, s.starts_at, s.ends_at FROM session_rooms sr JOIN exam_sessions s ON s.id = sr.session_id
         WHERE sr.room_id = $1 AND s.id != $2 AND s.starts_at < $3 AND s.ends_at > $4 LIMIT 1`,
        [line.roomId, exceptSession ?? 0, endsAt, startsAt],
      );
      if (clash) {
        throw new HttpError(
          409,
          `${room.name} is already used by ${clash.course_name} from ${splitIso(clash.starts_at).time} to ${splitIso(clash.ends_at).time} on that day.`,
        );
      }
    }
  }

  async function saveRooms(tx: Queryable, sessionId: number, rooms: { roomId: number; invigilators: number }[]): Promise<void> {
    await tx.run('DELETE FROM session_rooms WHERE session_id = $1', [sessionId]);
    for (const r of rooms) {
      await tx.run('INSERT INTO session_rooms (session_id, room_id, invigilators_required) VALUES ($1, $2, $3)', [sessionId, r.roomId, r.invigilators]);
    }
  }

  router.get('/sessions', ...guard, async (req, res) => {
    const date = req.query.date;
    let rows: SessionRow[];
    if (typeof date === 'string') {
      if (!isRealDate(date)) throw new HttpError(400, 'Enter a real date as YYYY-MM-DD.');
      rows = await db.all<SessionRow>('SELECT * FROM exam_sessions WHERE starts_at >= $1 AND starts_at < $2 ORDER BY starts_at, id', [
        dayStart(date),
        dayStart(addDays(date, 1)),
      ]);
    } else {
      rows = await db.all<SessionRow>('SELECT * FROM exam_sessions ORDER BY starts_at, id');
    }
    res.json(await presentAll(rows));
  });

  router.get('/sessions/:id', ...guard, async (req, res) => {
    res.json(await present(await find(idParam(req.params.id, 'exam'))));
  });

  router.post('/sessions', ...guard, async (req, res) => {
    const b = parse(createBody, req.body);
    if (b.end <= b.start) throw new HttpError(400, 'The end time must be after the start time.');
    const startsAt = localToIso(b.date, b.start);
    const endsAt = localToIso(b.date, b.end);
    await checkRooms(b.rooms, startsAt, endsAt);
    const id = await db.transaction(async (tx) => {
      const r = await tx.get<{ id: number }>(
        'INSERT INTO exam_sessions (course_name, course_code, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id',
        [b.courseName, b.courseCode || null, startsAt, endsAt],
      );
      await saveRooms(tx, r!.id, b.rooms);
      return r!.id;
    });
    res.status(201).json(await present(await find(id)));
  });

  router.patch('/sessions/:id', ...guard, async (req, res) => {
    const id = idParam(req.params.id, 'exam');
    const current = await find(id);
    const b = parse(updateBody, req.body);
    if (Object.keys(b).length === 0) throw new HttpError(400, 'There is nothing to change.');
    const now = splitIso(current.starts_at);
    const date = b.date ?? now.date;
    const start = b.start ?? now.time;
    const end = b.end ?? splitIso(current.ends_at).time;
    if (end <= start) throw new HttpError(400, 'The end time must be after the start time.');
    const startsAt = localToIso(date, start);
    const endsAt = localToIso(date, end);
    const rooms = b.rooms ?? (await roomsOf(id)).map((r) => ({ roomId: r.roomId, invigilators: r.invigilators }));
    await checkRooms(rooms, startsAt, endsAt, id);
    await db.transaction(async (tx) => {
      await tx.run('UPDATE exam_sessions SET course_name = $1, course_code = $2, starts_at = $3, ends_at = $4 WHERE id = $5', [
        b.courseName ?? current.course_name,
        b.courseCode === undefined ? current.course_code : b.courseCode || null,
        startsAt,
        endsAt,
        id,
      ]);
      if (b.rooms) await saveRooms(tx, id, b.rooms);
    });
    res.json(await present(await find(id)));
  });

  router.delete('/sessions/:id', ...guard, async (req, res) => {
    const id = idParam(req.params.id, 'exam');
    await find(id);
    await db.run('DELETE FROM exam_sessions WHERE id = $1', [id]);
    res.status(204).end();
  });

  return router;
}
