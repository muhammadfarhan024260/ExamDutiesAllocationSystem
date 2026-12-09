import request from 'supertest';
import { addRoom, auth, coordinatorToken, setup, type App } from './helpers';

describe('rooms (FR-04)', () => {
  let app: App;
  beforeAll(async () => {
    ({ app } = await setup());
  });
  let coordinator: string;
  beforeAll(async () => {
    coordinator = await coordinatorToken(app);
  });

  it('adds, lists and renames rooms', async () => {
    const room = await request(app).post('/rooms').set(auth(coordinator)).send({ name: 'Room 1', capacity: 40 });
    expect(room.status).toBe(201);
    const renamed = await request(app).patch(`/rooms/${room.body.id}`).set(auth(coordinator)).send({ name: 'Room One' });
    expect(renamed.body).toMatchObject({ name: 'Room One', capacity: 40 });
    const list = await request(app).get('/rooms').set(auth(coordinator));
    expect(list.body).toHaveLength(1);
  });

  it('refuses a duplicate name in any letter case', async () => {
    await addRoom(app, coordinator, 'Hall X');
    const dup = await request(app).post('/rooms').set(auth(coordinator)).send({ name: 'hall x' });
    expect(dup.status).toBe(409);
  });

  it('checks the name and capacity, with 1 as the smallest capacity', async () => {
    expect((await request(app).post('/rooms').set(auth(coordinator)).send({ name: '  ' })).status).toBe(400);
    expect((await request(app).post('/rooms').set(auth(coordinator)).send({ name: 'Zero', capacity: 0 })).status).toBe(400);
    expect((await request(app).post('/rooms').set(auth(coordinator)).send({ name: 'One', capacity: 1 })).status).toBe(201);
    expect((await request(app).post('/rooms').set(auth(coordinator)).send({ name: 'Frac', capacity: 1.5 })).status).toBe(400);
  });

  it('will not delete a room that an exam uses', async () => {
    const room = await addRoom(app, coordinator, 'Used room');
    const s = await request(app).post('/sessions').set(auth(coordinator)).send({
      courseName: 'Course', date: '2026-12-14', start: '09:00', end: '11:00', rooms: [{ roomId: room.id, invigilators: 1 }],
    });
    const refused = await request(app).delete(`/rooms/${room.id}`).set(auth(coordinator));
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/used by an exam/);
    await request(app).delete(`/sessions/${s.body.id}`).set(auth(coordinator));
    expect((await request(app).delete(`/rooms/${room.id}`).set(auth(coordinator))).status).toBe(204);
  });
});

describe('exam sessions with rooms and required invigilators (FR-04, FR-05)', () => {
  let app: App;
  beforeAll(async () => {
    ({ app } = await setup());
  });
  let coordinator: string;
  let a: number;
  let b: number;

  beforeAll(async () => {
    coordinator = await coordinatorToken(app);
    a = (await addRoom(app, coordinator, 'Room A')).id;
    b = (await addRoom(app, coordinator, 'Room B')).id;
  });

  const body = (over: Record<string, unknown> = {}) => ({
    courseName: 'Software Construction (invented)',
    courseCode: 'XXX-000',
    date: '2026-12-14',
    start: '09:00',
    end: '12:00',
    rooms: [{ roomId: a, invigilators: 2 }],
    ...over,
  });
  const create = (over: Record<string, unknown> = {}) => request(app).post('/sessions').set(auth(coordinator)).send(body(over));

  it('records an exam across two rooms and totals the invigilators', async () => {
    const res = await create({ date: '2026-12-10', rooms: [{ roomId: a, invigilators: 2 }, { roomId: b, invigilators: 3 }] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ date: '2026-12-10', start: '09:00', end: '12:00', invigilatorsRequired: 5 });
    expect(res.body.rooms).toHaveLength(2);
  });

  it('refuses an end at or before the start', async () => {
    const equal = await create({ date: '2026-12-11', start: '10:00', end: '10:00' });
    expect(equal.status).toBe(400);
    expect(equal.body.error).toMatch(/after the start/);
    expect((await create({ date: '2026-12-11', start: '12:00', end: '09:00' })).status).toBe(400);
    expect((await create({ date: '2026-12-11', start: '10:00', end: '10:01' })).status).toBe(201);
  });

  it('needs at least 1 invigilator per room, and at least one room', async () => {
    const zero = await create({ date: '2026-12-12', rooms: [{ roomId: a, invigilators: 0 }] });
    expect(zero.status).toBe(400);
    expect(zero.body.error).toMatch(/at least 1/);
    expect((await create({ date: '2026-12-12', rooms: [{ roomId: a, invigilators: 21 }] })).status).toBe(400);
    expect((await create({ date: '2026-12-12', rooms: [] })).status).toBe(400);
    expect((await create({ date: '2026-12-12', rooms: [{ roomId: a, invigilators: 1 }] })).status).toBe(201);
  });

  it('refuses unknown rooms, repeated rooms and bad dates or times', async () => {
    expect((await create({ date: '2026-12-13', rooms: [{ roomId: 9999, invigilators: 1 }] })).status).toBe(400);
    expect((await create({ date: '2026-12-13', rooms: [{ roomId: a, invigilators: 1 }, { roomId: a, invigilators: 1 }] })).status).toBe(400);
    expect((await create({ date: '2026-02-30' })).status).toBe(400);
    expect((await create({ date: '2026-12-13', start: '9:00' })).status).toBe(400);
    expect((await create({ date: '2026-12-13', end: '24:00' })).status).toBe(400);
    expect((await create({ courseName: '  ' })).status).toBe(400);
  });

  it('refuses a room used by another exam at the same time, even when the starts differ', async () => {
    await create({ date: '2026-12-20', rooms: [{ roomId: b, invigilators: 1 }] }); // 09:00 to 12:00
    const overlap = await create({ date: '2026-12-20', start: '11:00', end: '13:00', rooms: [{ roomId: b, invigilators: 1 }] });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error).toMatch(/Room B is already used.*09:00 to 12:00/);
    const inside = await create({ date: '2026-12-20', start: '10:00', end: '11:00', rooms: [{ roomId: b, invigilators: 1 }] });
    expect(inside.status).toBe(409);
  });

  it('allows back to back exams in one room (touching is not overlapping) and other rooms at the same time', async () => {
    const after = await create({ date: '2026-12-20', start: '12:00', end: '14:00', rooms: [{ roomId: b, invigilators: 1 }] });
    expect(after.status).toBe(201);
    const otherRoom = await create({ date: '2026-12-20', rooms: [{ roomId: a, invigilators: 1 }] });
    expect(otherRoom.status).toBe(201);
  });

  it('applies the same room rule when an exam is edited, and lets an exam keep its own room', async () => {
    const one = await create({ date: '2026-12-21', rooms: [{ roomId: a, invigilators: 1 }] });
    const two = await create({ date: '2026-12-21', start: '13:00', end: '15:00', rooms: [{ roomId: a, invigilators: 1 }] });
    const keep = await request(app).patch(`/sessions/${one.body.id}`).set(auth(coordinator)).send({ end: '11:00' });
    expect(keep.status).toBe(200);
    expect(keep.body.end).toBe('11:00');
    const clash = await request(app).patch(`/sessions/${two.body.id}`).set(auth(coordinator)).send({ start: '10:00' });
    expect(clash.status).toBe(409);
    const bad = await request(app).patch(`/sessions/${two.body.id}`).set(auth(coordinator)).send({ start: '16:00' });
    expect(bad.status).toBe(400);
  });

  it('replaces the rooms of an exam on update and rolls back a refused update', async () => {
    const s = await create({ date: '2026-12-22', rooms: [{ roomId: a, invigilators: 2 }] });
    const swapped = await request(app).patch(`/sessions/${s.body.id}`).set(auth(coordinator)).send({ rooms: [{ roomId: b, invigilators: 4 }] });
    expect(swapped.body.rooms).toEqual([{ roomId: b, roomName: 'Room B', invigilators: 4 }]);
    const refused = await request(app).patch(`/sessions/${s.body.id}`).set(auth(coordinator)).send({ courseName: 'Changed', rooms: [{ roomId: 9999, invigilators: 1 }] });
    expect(refused.status).toBe(400);
    const after = await request(app).get(`/sessions/${s.body.id}`).set(auth(coordinator));
    expect(after.body.courseName).toBe('Software Construction (invented)');
    expect(after.body.rooms).toHaveLength(1);
  });

  it('lists in time order and filters by date', async () => {
    const all = await request(app).get('/sessions').set(auth(coordinator));
    const starts = all.body.map((s: { date: string; start: string }) => `${s.date} ${s.start}`);
    expect(starts).toEqual([...starts].sort());
    const day = await request(app).get('/sessions?date=2026-12-20').set(auth(coordinator));
    expect(day.body.length).toBeGreaterThan(1);
    expect(day.body.every((s: { date: string }) => s.date === '2026-12-20')).toBe(true);
    expect((await request(app).get('/sessions?date=nope').set(auth(coordinator))).status).toBe(400);
  });

  it('answers 404 for an exam that does not exist', async () => {
    expect((await request(app).get('/sessions/99999').set(auth(coordinator))).status).toBe(404);
    expect((await request(app).delete('/sessions/99999').set(auth(coordinator))).status).toBe(404);
  });
});
