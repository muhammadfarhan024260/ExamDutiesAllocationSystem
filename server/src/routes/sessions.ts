import { Router } from 'express';
import { z } from 'zod';
import type { makeAuth } from '../auth';
import type { Db } from '../db';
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

  function roomsOf(sessionId: number) {
    return db
      .prepare(
        `SELECT sr.room_id AS roomId, r.name AS roomName, sr.invigilators_required AS invigilators
         FROM session_rooms sr JOIN rooms r ON r.id = sr.room_id WHERE sr.session_id = ? ORDER BY r.name COLLATE NOCASE`,
      )
      .all(sessionId) as { roomId: number; roomName: string; invigilators: number }[];
  }

  function present(s: SessionRow) {
    const from = splitIso(s.starts_at);
    const to = splitIso(s.ends_at);
    const rooms = roomsOf(s.id);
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
  }

  function find(id: number): SessionRow {
    const row = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(id) as SessionRow | undefined;
    if (!row) throw new HttpError(404, 'That exam was not found.');
    return row;
  }

  // One room holds one exam at a time. A single exam may use many rooms.
  function checkRooms(rooms: { roomId: number; invigilators: number }[], startsAt: string, endsAt: string, exceptSession?: number): void {
    const seen = new Set<number>();
    for (const line of rooms) {
      if (seen.has(line.roomId)) throw new HttpError(400, 'A room can appear only once in an exam.');
      seen.add(line.roomId);
      const room = db.prepare('SELECT name FROM rooms WHERE id = ?').get(line.roomId) as { name: string } | undefined;
      if (!room) throw new HttpError(400, 'One of the chosen rooms does not exist.');
      const clash = db
        .prepare(
          `SELECT s.course_name, s.starts_at, s.ends_at FROM session_rooms sr JOIN exam_sessions s ON s.id = sr.session_id
           WHERE sr.room_id = ? AND s.id != ? AND s.starts_at < ? AND s.ends_at > ? LIMIT 1`,
        )
        .get(line.roomId, exceptSession ?? 0, endsAt, startsAt) as { course_name: string; starts_at: string; ends_at: string } | undefined;
      if (clash) {
        throw new HttpError(
          409,
          `${room.name} is already used by ${clash.course_name} from ${splitIso(clash.starts_at).time} to ${splitIso(clash.ends_at).time} on that day.`,
        );
      }
    }
  }

  function saveRooms(sessionId: number, rooms: { roomId: number; invigilators: number }[]): void {
    db.prepare('DELETE FROM session_rooms WHERE session_id = ?').run(sessionId);
    const insert = db.prepare('INSERT INTO session_rooms (session_id, room_id, invigilators_required) VALUES (?, ?, ?)');
    for (const r of rooms) insert.run(sessionId, r.roomId, r.invigilators);
  }

  router.get('/sessions', ...guard, (req, res) => {
    const date = req.query.date;
    let rows: SessionRow[];
    if (typeof date === 'string') {
      if (!isRealDate(date)) throw new HttpError(400, 'Enter a real date as YYYY-MM-DD.');
      rows = db
        .prepare('SELECT * FROM exam_sessions WHERE starts_at >= ? AND starts_at < ? ORDER BY starts_at, id')
        .all(dayStart(date), dayStart(addDays(date, 1))) as SessionRow[];
    } else {
      rows = db.prepare('SELECT * FROM exam_sessions ORDER BY starts_at, id').all() as SessionRow[];
    }
    res.json(rows.map(present));
  });

  router.get('/sessions/:id', ...guard, (req, res) => {
    res.json(present(find(idParam(req.params.id, 'exam'))));
  });

  router.post('/sessions', ...guard, (req, res) => {
    const b = parse(createBody, req.body);
    if (b.end <= b.start) throw new HttpError(400, 'The end time must be after the start time.');
    const startsAt = localToIso(b.date, b.start);
    const endsAt = localToIso(b.date, b.end);
    checkRooms(b.rooms, startsAt, endsAt);
    const id = db.transaction(() => {
      const r = db
        .prepare('INSERT INTO exam_sessions (course_name, course_code, starts_at, ends_at) VALUES (?, ?, ?, ?)')
        .run(b.courseName, b.courseCode || null, startsAt, endsAt);
      saveRooms(Number(r.lastInsertRowid), b.rooms);
      return Number(r.lastInsertRowid);
    })();
    res.status(201).json(present(find(id)));
  });

  router.patch('/sessions/:id', ...guard, (req, res) => {
    const id = idParam(req.params.id, 'exam');
    const current = find(id);
    const b = parse(updateBody, req.body);
    if (Object.keys(b).length === 0) throw new HttpError(400, 'There is nothing to change.');
    const now = splitIso(current.starts_at);
    const date = b.date ?? now.date;
    const start = b.start ?? now.time;
    const end = b.end ?? splitIso(current.ends_at).time;
    if (end <= start) throw new HttpError(400, 'The end time must be after the start time.');
    const startsAt = localToIso(date, start);
    const endsAt = localToIso(date, end);
    const rooms = b.rooms ?? roomsOf(id).map((r) => ({ roomId: r.roomId, invigilators: r.invigilators }));
    checkRooms(rooms, startsAt, endsAt, id);
    db.transaction(() => {
      db.prepare('UPDATE exam_sessions SET course_name = ?, course_code = ?, starts_at = ?, ends_at = ? WHERE id = ?').run(
        b.courseName ?? current.course_name,
        b.courseCode === undefined ? current.course_code : b.courseCode || null,
        startsAt,
        endsAt,
        id,
      );
      if (b.rooms) saveRooms(id, b.rooms);
    })();
    res.json(present(find(id)));
  });

  router.delete('/sessions/:id', ...guard, (req, res) => {
    const id = idParam(req.params.id, 'exam');
    find(id);
    db.prepare('DELETE FROM exam_sessions WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
