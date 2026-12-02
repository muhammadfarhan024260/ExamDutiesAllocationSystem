import { Router } from 'express';
import { z } from 'zod';
import type { makeAuth } from '../auth';
import type { Db } from '../db';
import { HttpError, idParam, parse } from '../http';

type Auth = ReturnType<typeof makeAuth>;

const roomName = z.string({ error: 'Enter the room name.' }).trim().min(1, 'Enter the room name.').max(50, 'The room name is too long.');
const capacity = z
  .number({ error: 'Capacity must be a number.' })
  .int('Capacity must be a whole number.')
  .min(1, 'Capacity must be at least 1.')
  .max(5000, 'Capacity is too large.')
  .nullable();

const createBody = z.object({ name: roomName, capacity: capacity.optional() });
const updateBody = z.object({ name: roomName.optional(), capacity: capacity.optional() });

interface RoomRow {
  id: number;
  name: string;
  capacity: number | null;
}

export function roomRoutes(db: Db, auth: Auth): Router {
  const router = Router();
  const guard = [auth.requireAuth, auth.requireRole('coordinator')];

  function find(id: number): RoomRow {
    const row = db.prepare('SELECT id, name, capacity FROM rooms WHERE id = ?').get(id) as RoomRow | undefined;
    if (!row) throw new HttpError(404, 'That room was not found.');
    return row;
  }

  function ensureNameFree(name: string, exceptId?: number): void {
    const clash = db.prepare('SELECT id FROM rooms WHERE name = ?').get(name) as { id: number } | undefined;
    if (clash && clash.id !== exceptId) throw new HttpError(409, 'A room with that name already exists.');
  }

  router.get('/rooms', ...guard, (_req, res) => {
    res.json(db.prepare('SELECT id, name, capacity FROM rooms ORDER BY name COLLATE NOCASE').all());
  });

  router.post('/rooms', ...guard, (req, res) => {
    const b = parse(createBody, req.body);
    ensureNameFree(b.name);
    const r = db.prepare('INSERT INTO rooms (name, capacity) VALUES (?, ?)').run(b.name, b.capacity ?? null);
    res.status(201).json(find(Number(r.lastInsertRowid)));
  });

  router.patch('/rooms/:id', ...guard, (req, res) => {
    const id = idParam(req.params.id, 'room');
    const current = find(id);
    const b = parse(updateBody, req.body);
    if (Object.keys(b).length === 0) throw new HttpError(400, 'There is nothing to change.');
    if (b.name !== undefined) ensureNameFree(b.name, id);
    db.prepare('UPDATE rooms SET name = ?, capacity = ? WHERE id = ?').run(
      b.name ?? current.name,
      b.capacity === undefined ? current.capacity : b.capacity,
      id,
    );
    res.json(find(id));
  });

  router.delete('/rooms/:id', ...guard, (req, res) => {
    const id = idParam(req.params.id, 'room');
    find(id);
    const used = db.prepare('SELECT COUNT(*) AS n FROM session_rooms WHERE room_id = ?').get(id) as { n: number };
    if (used.n > 0) throw new HttpError(409, 'This room is used by an exam. Take it out of those exams first.');
    db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
