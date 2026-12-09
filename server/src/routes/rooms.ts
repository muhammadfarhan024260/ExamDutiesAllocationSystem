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

  async function find(id: number): Promise<RoomRow> {
    const row = await db.get<RoomRow>('SELECT id, name, capacity FROM rooms WHERE id = $1', [id]);
    if (!row) throw new HttpError(404, 'That room was not found.');
    return row;
  }

  async function ensureNameFree(name: string, exceptId?: number): Promise<void> {
    const clash = await db.get<{ id: number }>('SELECT id FROM rooms WHERE lower(name) = lower($1)', [name]);
    if (clash && clash.id !== exceptId) throw new HttpError(409, 'A room with that name already exists.');
  }

  router.get('/rooms', ...guard, async (_req, res) => {
    res.json(await db.all<RoomRow>('SELECT id, name, capacity FROM rooms ORDER BY lower(name)'));
  });

  router.post('/rooms', ...guard, async (req, res) => {
    const b = parse(createBody, req.body);
    await ensureNameFree(b.name);
    const row = await db.get<{ id: number }>('INSERT INTO rooms (name, capacity) VALUES ($1, $2) RETURNING id', [b.name, b.capacity ?? null]);
    res.status(201).json(await find(row!.id));
  });

  router.patch('/rooms/:id', ...guard, async (req, res) => {
    const id = idParam(req.params.id, 'room');
    const current = await find(id);
    const b = parse(updateBody, req.body);
    if (Object.keys(b).length === 0) throw new HttpError(400, 'There is nothing to change.');
    if (b.name !== undefined) await ensureNameFree(b.name, id);
    await db.run('UPDATE rooms SET name = $1, capacity = $2 WHERE id = $3', [
      b.name ?? current.name,
      b.capacity === undefined ? current.capacity : b.capacity,
      id,
    ]);
    res.json(await find(id));
  });

  router.delete('/rooms/:id', ...guard, async (req, res) => {
    const id = idParam(req.params.id, 'room');
    await find(id);
    const used = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM session_rooms WHERE room_id = $1', [id]);
    if (used!.n > 0) throw new HttpError(409, 'This room is used by an exam. Take it out of those exams first.');
    await db.run('DELETE FROM rooms WHERE id = $1', [id]);
    res.status(204).end();
  });

  return router;
}
