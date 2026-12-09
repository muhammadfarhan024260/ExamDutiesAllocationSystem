import bcrypt from 'bcrypt';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { makeAuth } from '../auth';
import type { Db, Queryable } from '../db';
import { HttpError, idParam, parse } from '../http';
import { addDays, dayStart, isRealDate, isTime, localToIso, splitIso } from '../time';

type Auth = ReturnType<typeof makeAuth>;

const name = (what: string) => z.string({ error: `Enter ${what}.` }).trim().min(1, `Enter ${what}.`).max(100, `${what[0].toUpperCase()}${what.slice(1)} is too long.`);

const dutyLimit = z
  .number({ error: 'Maximum duties must be a number.' })
  .int('Maximum duties must be a whole number.')
  .min(0, 'Maximum duties cannot be negative.')
  .max(50, 'Maximum duties cannot be more than 50.');

const hourLimit = z
  .number({ error: 'Maximum hours must be a number.' })
  .gt(0, 'Maximum hours must be more than 0.')
  .max(200, 'Maximum hours cannot be more than 200.')
  .nullable();

const password = z.string({ error: 'Enter a password.' }).min(8, 'The password needs at least 8 characters.').max(128, 'The password is too long.');

const createBody = z.object({
  fullName: name('the full name'),
  username: z
    .string({ error: 'Enter a username.' })
    .trim()
    .min(3, 'The username needs at least 3 characters.')
    .max(32, 'The username is too long.')
    .regex(/^[A-Za-z0-9._-]+$/, 'Use only letters, numbers, dots, dashes and underscores in the username.'),
  password,
  department: name('the department'),
  designation: z.string().trim().max(100, 'The designation is too long.').optional(),
  maxDuties: dutyLimit,
  maxHours: hourLimit.optional(),
});

const updateBody = z.object({
  fullName: name('the full name').optional(),
  department: name('the department').optional(),
  designation: z.string().trim().max(100, 'The designation is too long.').nullable().optional(),
  maxDuties: dutyLimit.optional(),
  maxHours: hourLimit.optional(),
  active: z.boolean({ error: 'Active must be true or false.' }).optional(),
  password: password.optional(),
});

const dateField = z.string({ error: 'Enter a date.' }).refine(isRealDate, 'Enter a real date as YYYY-MM-DD.');
const timeField = z.string({ error: 'Enter a time.' }).refine(isTime, 'Enter the time as HH:MM on a 24-hour clock.');

// Either a stretch of one day (start and end) or whole days (allDay, optionally up to endDate inclusive).
const unavailabilityBody = z
  .object({
    date: dateField,
    endDate: dateField.optional(),
    allDay: z.boolean().optional(),
    start: timeField.optional(),
    end: timeField.optional(),
    note: z.string().trim().max(200, 'The note is too long.').optional(),
  })
  .superRefine((v, ctx) => {
    if (v.allDay) {
      if (v.endDate && v.endDate < v.date) ctx.addIssue({ code: 'custom', message: 'The last day cannot be before the first day.' });
      return;
    }
    if (v.endDate) ctx.addIssue({ code: 'custom', message: 'A last day is only for whole days.' });
    if (!v.start || !v.end) ctx.addIssue({ code: 'custom', message: 'Enter a start and an end time, or choose all day.' });
    else if (v.end <= v.start) ctx.addIssue({ code: 'custom', message: 'The end time must be after the start time.' });
  });

interface StaffRow {
  id: number;
  user_id: number;
  username: string;
  full_name: string;
  department: string;
  designation: string | null;
  max_duties: number;
  max_hours: number | null;
  active: boolean;
}

const STAFF_SELECT = `SELECT s.id, s.user_id, u.username, u.full_name, s.department, s.designation,
  s.max_duties, s.max_hours, u.active FROM staff s JOIN users u ON u.id = s.user_id`;

function present(r: StaffRow) {
  return {
    id: r.id,
    username: r.username,
    fullName: r.full_name,
    department: r.department,
    designation: r.designation,
    maxDuties: r.max_duties,
    maxHours: r.max_hours,
    active: r.active,
  };
}

function presentGap(r: { id: number; starts_at: string; ends_at: string; note: string | null }) {
  const from = splitIso(r.starts_at);
  const to = splitIso(r.ends_at);
  const allDay = from.time === '00:00' && to.time === '00:00';
  return {
    id: r.id,
    date: from.date,
    // A whole-day gap ends at midnight, so its last day is the day before the end.
    endDate: allDay ? addDays(to.date, -1) : from.date,
    allDay,
    start: from.time,
    end: to.time,
    note: r.note,
  };
}

export function staffRoutes(db: Db, auth: Auth): Router {
  const router = Router();
  const { requireAuth, requireRole } = auth;
  const coordinatorOnly = [requireAuth, requireRole('coordinator')];

  async function findStaff(id: number, q: Queryable = db): Promise<StaffRow> {
    const row = await q.get<StaffRow>(`${STAFF_SELECT} WHERE s.id = $1`, [id]);
    if (!row) throw new HttpError(404, 'That staff member was not found.');
    return row;
  }

  // A staff member may read only their own record. Ownership is checked before the record is looked up,
  // so asking for any other id gets the same refusal whether or not that id exists.
  async function readable(req: Request, id: number): Promise<StaffRow> {
    if (req.user!.role !== 'coordinator') {
      const own = await db.get<{ id: number }>('SELECT id FROM staff WHERE user_id = $1', [req.user!.id]);
      if (!own || own.id !== id) throw new HttpError(403, 'You do not have permission to do this.');
    }
    return findStaff(id);
  }

  router.get('/staff', ...coordinatorOnly, async (_req, res) => {
    const rows = await db.all<StaffRow>(`${STAFF_SELECT} ORDER BY lower(u.full_name)`);
    res.json(rows.map(present));
  });

  // The signed in staff member's own record.
  router.get('/me/staff', requireAuth, async (req, res) => {
    const row = await db.get<StaffRow>(`${STAFF_SELECT} WHERE s.user_id = $1`, [req.user!.id]);
    if (!row) throw new HttpError(404, 'There is no staff record for this account.');
    res.json(present(row));
  });

  // The staff record and its login are created together or not at all.
  router.post('/staff', ...coordinatorOnly, async (req, res) => {
    const b = parse(createBody, req.body);
    const taken = await db.get('SELECT 1 FROM users WHERE lower(username) = lower($1)', [b.username]);
    if (taken) throw new HttpError(409, 'That username is already taken.');
    const hash = await bcrypt.hash(b.password, 10);
    const id = await db.transaction(async (tx) => {
      const u = await tx.get<{ id: number }>(
        "INSERT INTO users (username, full_name, role, password_hash) VALUES ($1, $2, 'staff', $3) RETURNING id",
        [b.username, b.fullName, hash],
      );
      const s = await tx.get<{ id: number }>(
        'INSERT INTO staff (user_id, department, designation, max_duties, max_hours) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [u!.id, b.department, b.designation || null, b.maxDuties, b.maxHours ?? null],
      );
      return s!.id;
    });
    res.status(201).json(present(await findStaff(id)));
  });

  router.get('/staff/:id', requireAuth, async (req, res) => {
    res.json(present(await readable(req, idParam(req.params.id, 'staff member'))));
  });

  router.patch('/staff/:id', ...coordinatorOnly, async (req, res) => {
    const id = idParam(req.params.id, 'staff member');
    const row = await findStaff(id);
    const b = parse(updateBody, req.body);
    if (Object.keys(b).length === 0) throw new HttpError(400, 'There is nothing to change.');
    const newHash = b.password !== undefined ? await bcrypt.hash(b.password, 10) : undefined;
    await db.transaction(async (tx) => {
      if (b.fullName !== undefined) await tx.run('UPDATE users SET full_name = $1 WHERE id = $2', [b.fullName, row.user_id]);
      if (b.active !== undefined) await tx.run('UPDATE users SET active = $1 WHERE id = $2', [b.active, row.user_id]);
      if (newHash !== undefined) await tx.run('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, row.user_id]);
      if (b.department !== undefined) await tx.run('UPDATE staff SET department = $1 WHERE id = $2', [b.department, id]);
      if (b.designation !== undefined) await tx.run('UPDATE staff SET designation = $1 WHERE id = $2', [b.designation || null, id]);
      if (b.maxDuties !== undefined) await tx.run('UPDATE staff SET max_duties = $1 WHERE id = $2', [b.maxDuties, id]);
      if (b.maxHours !== undefined) await tx.run('UPDATE staff SET max_hours = $1 WHERE id = $2', [b.maxHours, id]);
    });
    res.json(present(await findStaff(id)));
  });

  router.get('/staff/:id/unavailability', requireAuth, async (req, res) => {
    const id = idParam(req.params.id, 'staff member');
    await readable(req, id);
    const rows = await db.all<{ id: number; starts_at: string; ends_at: string; note: string | null }>(
      'SELECT id, starts_at, ends_at, note FROM staff_unavailability WHERE staff_id = $1 ORDER BY starts_at',
      [id],
    );
    res.json(rows.map(presentGap));
  });

  router.post('/staff/:id/unavailability', ...coordinatorOnly, async (req, res) => {
    const id = idParam(req.params.id, 'staff member');
    await findStaff(id);
    const b = parse(unavailabilityBody, req.body);
    const startsAt = b.allDay ? dayStart(b.date) : localToIso(b.date, b.start!);
    const endsAt = b.allDay ? dayStart(addDays(b.endDate ?? b.date, 1)) : localToIso(b.date, b.end!);
    const r = await db.get<{ id: number }>(
      'INSERT INTO staff_unavailability (staff_id, starts_at, ends_at, note) VALUES ($1, $2, $3, $4) RETURNING id',
      [id, startsAt, endsAt, b.note || null],
    );
    res.status(201).json(presentGap({ id: r!.id, starts_at: startsAt, ends_at: endsAt, note: b.note || null }));
  });

  router.delete('/staff/:id/unavailability/:gapId', ...coordinatorOnly, async (req, res) => {
    const id = idParam(req.params.id, 'staff member');
    const gapId = idParam(req.params.gapId, 'entry');
    const changed = await db.run('DELETE FROM staff_unavailability WHERE id = $1 AND staff_id = $2', [gapId, id]);
    if (changed === 0) throw new HttpError(404, 'That entry was not found.');
    res.status(204).end();
  });

  return router;
}
