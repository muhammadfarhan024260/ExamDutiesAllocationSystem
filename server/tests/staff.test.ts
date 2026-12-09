import request from 'supertest';
import type { Db } from '../src/db';
import { addStaff, auth, coordinatorToken, login, setup, staffBody, type App } from './helpers';

describe('staff records and their logins (FR-01, FR-02, FR-03)', () => {
  let db: Db;
  let app: App;
  beforeAll(async () => {
    ({ db, app } = await setup());
  });
  let coordinator: string;
  beforeAll(async () => {
    coordinator = await coordinatorToken(app);
  });

  it('creates the staff record and a login together, and the new person can sign in', async () => {
    const res = await addStaff(app, coordinator);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fullName: 'Test Teacher (invented)', maxDuties: 4, active: true });
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
    const token = await login(app, 'test-teacher', 'a-long-password');
    const me = await request(app).get('/me/staff').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(res.body.id);
  });

  it('stores only a hash of the password', async () => {
    const row = (await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE username = $1', ['test-teacher']))!;
    expect(row.password_hash).not.toBe('a-long-password');
    expect(row.password_hash).toMatch(/^\$2[aby]\$/);
  });

  it('refuses a duplicate username in any letter case', async () => {
    const res = await addStaff(app, coordinator, { username: 'TEST-TEACHER' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/taken/);
  });

  it('accepts a maximum of 0 duties (boundary) and refuses a negative one', async () => {
    const zero = await addStaff(app, coordinator, { username: 'zero-duties', maxDuties: 0 });
    expect(zero.status).toBe(201);
    const negative = await addStaff(app, coordinator, { username: 'negative-duties', maxDuties: -1 });
    expect(negative.status).toBe(400);
    expect(negative.body.error).toMatch(/negative/);
  });

  it('refuses a maximum above the limit, a fraction, and a non-number', async () => {
    const tooMany = await addStaff(app, coordinator, { username: 'many-duties', maxDuties: 51 });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toMatch(/more than 50/);
    const fraction = await addStaff(app, coordinator, { username: 'frac-duties', maxDuties: 2.5 });
    expect(fraction.status).toBe(400);
    expect(fraction.body.error).toMatch(/whole number/);
    const text = await addStaff(app, coordinator, { username: 'text-duties', maxDuties: '4' });
    expect(text.status).toBe(400);
    expect(text.body.error).toMatch(/must be a number/);
  });

  it('checks the hour limit: more than 0, or none', async () => {
    const zero = await addStaff(app, coordinator, { username: 'hours-zero', maxHours: 0 });
    expect(zero.status).toBe(400);
    expect(zero.body.error).toMatch(/more than 0/);
    expect((await addStaff(app, coordinator, { username: 'hours-neg', maxHours: -3 })).status).toBe(400);
    const ok = await addStaff(app, coordinator, { username: 'hours-ok', maxHours: 12.5 });
    expect(ok.status).toBe(201);
    expect(ok.body.maxHours).toBe(12.5);
    const none = await addStaff(app, coordinator, { username: 'hours-none', maxHours: null });
    expect(none.status).toBe(201);
    expect(none.body.maxHours).toBeNull();
  });

  it('refuses short passwords and bad usernames with a plain reason', async () => {
    const short = await addStaff(app, coordinator, { username: 'short-pass', password: '1234567' });
    expect(short.status).toBe(400);
    expect(short.body.error).toMatch(/8 characters/);
    expect((await addStaff(app, coordinator, { username: 'short-pass', password: '12345678' })).status).toBe(201); // 8 is allowed
    const tiny = await addStaff(app, coordinator, { username: 'ab' });
    expect(tiny.status).toBe(400);
    expect(tiny.body.error).toMatch(/at least 3/);
    const spaced = await addStaff(app, coordinator, { username: 'has space' });
    expect(spaced.status).toBe(400);
    expect(spaced.body.error).toMatch(/letters, numbers/);
    const blankName = await addStaff(app, coordinator, { fullName: '   ', username: 'blank-name' });
    expect(blankName.status).toBe(400);
    expect(blankName.body.error).toMatch(/full name/);
    const blankDept = await addStaff(app, coordinator, { department: '', username: 'blank-dept' });
    expect(blankDept.status).toBe(400);
    expect(blankDept.body.error).toMatch(/department/);
  });

  it('leaves no login behind when the staff record is refused', async () => {
    const bad = await addStaff(app, coordinator, { username: 'orphan-check', maxDuties: -5 });
    expect(bad.status).toBe(400);
    expect(await db.get('SELECT 1 FROM users WHERE username = $1', ['orphan-check'])).toBeUndefined();
    const retry = await addStaff(app, coordinator, { username: 'orphan-check' });
    expect(retry.status).toBe(201);
  });

  it('rolls back the login if the staff record cannot be written', async () => {
    await db.exec(`CREATE FUNCTION block_staff() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'blocked'; END $$ LANGUAGE plpgsql;
                   CREATE TRIGGER block_staff BEFORE INSERT ON staff FOR EACH ROW EXECUTE FUNCTION block_staff();`);
    const res = await addStaff(app, coordinator, { username: 'rolled-back' });
    await db.exec('DROP TRIGGER block_staff ON staff; DROP FUNCTION block_staff();');
    expect(res.status).toBe(500);
    expect(await db.get('SELECT 1 FROM users WHERE username = $1', ['rolled-back'])).toBeUndefined();
  });

  it('updates limits and details, and rejects an empty or invalid update', async () => {
    const created = await addStaff(app, coordinator, { username: 'to-update' });
    const id = created.body.id;
    const ok = await request(app).patch(`/staff/${id}`).set(auth(coordinator)).send({ maxDuties: 7, department: 'Computer Science' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ maxDuties: 7, department: 'Computer Science' });
    expect((await request(app).patch(`/staff/${id}`).set(auth(coordinator)).send({})).status).toBe(400);
    expect((await request(app).patch(`/staff/${id}`).set(auth(coordinator)).send({ maxDuties: -2 })).status).toBe(400);
    expect((await request(app).patch('/staff/99999').set(auth(coordinator)).send({ maxDuties: 1 })).status).toBe(404);
    expect((await request(app).patch('/staff/abc').set(auth(coordinator)).send({ maxDuties: 1 })).status).toBe(404);
  });

  it('lists staff for the coordinator only', async () => {
    const list = await request(app).get('/staff').set(auth(coordinator));
    expect(list.status).toBe(200);
    expect(list.body.length).toBeGreaterThan(3);
    const staffToken = await login(app, 'test-teacher', 'a-long-password');
    expect((await request(app).get('/staff').set(auth(staffToken))).status).toBe(403);
  });
});

describe('staff permissions are enforced on the server', () => {
  let app: App;
  beforeAll(async () => {
    ({ app } = await setup());
  });
  let coordinator: string;
  let teacher: string;
  let otherId: number;
  let ownId: number;

  beforeAll(async () => {
    coordinator = await coordinatorToken(app);
    ownId = (await addStaff(app, coordinator, { username: 'teacher-a' })).body.id;
    otherId = (await addStaff(app, coordinator, { username: 'teacher-b' })).body.id;
    teacher = await login(app, 'teacher-a', 'a-long-password');
  });

  it('gives staff a 403 on every write', async () => {
    const t = auth(teacher);
    expect((await request(app).post('/staff').set(t).send(staffBody({ username: 'x1' }))).status).toBe(403);
    expect((await request(app).patch(`/staff/${ownId}`).set(t).send({ maxDuties: 40 })).status).toBe(403);
    expect((await request(app).post(`/staff/${ownId}/unavailability`).set(t).send({ date: '2026-12-14', allDay: true })).status).toBe(403);
    expect((await request(app).delete(`/staff/${ownId}/unavailability/1`).set(t)).status).toBe(403);
    expect((await request(app).post('/rooms').set(t).send({ name: 'R' })).status).toBe(403);
    expect((await request(app).post('/sessions').set(t).send({})).status).toBe(403);
  });

  it('lets staff read their own record but not another person\'s', async () => {
    expect((await request(app).get(`/staff/${ownId}`).set(auth(teacher))).status).toBe(200);
    const other = await request(app).get(`/staff/${otherId}`).set(auth(teacher));
    expect(other.status).toBe(403);
    expect((await request(app).get(`/staff/${otherId}/unavailability`).set(auth(teacher))).status).toBe(403);
  });

  it('gives staff the same refusal for another id as for an id that does not exist', async () => {
    const other = await request(app).get(`/staff/${otherId}`).set(auth(teacher));
    const missing = await request(app).get('/staff/99999').set(auth(teacher));
    expect(missing.status).toBe(403);
    expect(missing.body).toEqual(other.body);
    expect((await request(app).get('/staff/99999/unavailability').set(auth(teacher))).status).toBe(403);
  });

  it('asks for a token on every route', async () => {
    expect((await request(app).get('/staff')).status).toBe(401);
    expect((await request(app).get('/rooms')).status).toBe(401);
    expect((await request(app).get('/sessions')).status).toBe(401);
  });
});

describe('deactivating a staff member', () => {
  let app: App;
  beforeAll(async () => {
    ({ app } = await setup());
  });

  it('stops them signing in and cuts off a token they already hold', async () => {
    const coordinator = await coordinatorToken(app);
    const id = (await addStaff(app, coordinator, { username: 'leaving' })).body.id;
    const token = await login(app, 'leaving', 'a-long-password');
    expect((await request(app).get('/me/staff').set(auth(token))).status).toBe(200);

    const off = await request(app).patch(`/staff/${id}`).set(auth(coordinator)).send({ active: false });
    expect(off.body.active).toBe(false);

    expect((await request(app).get('/me/staff').set(auth(token))).status).toBe(401);
    const again = await request(app).post('/auth/login').send({ username: 'leaving', password: 'a-long-password' });
    expect(again.status).toBe(403);
    expect(again.body.error).toMatch(/switched off/);
    const wrong = await request(app).post('/auth/login').send({ username: 'leaving', password: 'wrong-wrong' });
    expect(wrong.status).toBe(401); // a wrong password still reveals nothing about the account

    await request(app).patch(`/staff/${id}`).set(auth(coordinator)).send({ active: true });
    expect((await request(app).post('/auth/login').send({ username: 'leaving', password: 'a-long-password' })).status).toBe(200);
  });

  it('lets the coordinator reset a password', async () => {
    const coordinator = await coordinatorToken(app);
    const id = (await addStaff(app, coordinator, { username: 'forgot' })).body.id;
    await request(app).patch(`/staff/${id}`).set(auth(coordinator)).send({ password: 'brand-new-password' });
    expect((await request(app).post('/auth/login').send({ username: 'forgot', password: 'a-long-password' })).status).toBe(401);
    expect((await request(app).post('/auth/login').send({ username: 'forgot', password: 'brand-new-password' })).status).toBe(200);
  });
});

describe('availability (FR-02)', () => {
  let app: App;
  beforeAll(async () => {
    ({ app } = await setup());
  });
  let coordinator: string;
  let id: number;

  beforeAll(async () => {
    coordinator = await coordinatorToken(app);
    id = (await addStaff(app, coordinator)).body.id;
  });

  const add = (body: Record<string, unknown>) => request(app).post(`/staff/${id}/unavailability`).set(auth(coordinator)).send(body);

  it('records a stretch of one day', async () => {
    const res = await add({ date: '2026-12-14', start: '09:00', end: '12:00', note: 'Meeting' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ date: '2026-12-14', start: '09:00', end: '12:00', allDay: false, note: 'Meeting' });
  });

  it('records whole days, including a run of days', async () => {
    const one = await add({ date: '2026-12-15', allDay: true });
    expect(one.body).toMatchObject({ allDay: true, date: '2026-12-15', endDate: '2026-12-15' });
    const run = await add({ date: '2026-12-16', endDate: '2026-12-18', allDay: true });
    expect(run.body).toMatchObject({ allDay: true, date: '2026-12-16', endDate: '2026-12-18' });
  });

  it('refuses an end that is not after the start, including equal times', async () => {
    expect((await add({ date: '2026-12-14', start: '12:00', end: '09:00' })).status).toBe(400);
    const equal = await add({ date: '2026-12-14', start: '10:00', end: '10:00' });
    expect(equal.status).toBe(400);
    expect(equal.body.error).toMatch(/after the start/);
  });

  it('refuses missing, malformed and impossible input', async () => {
    expect((await add({ date: '2026-12-14' })).status).toBe(400);
    expect((await add({ date: '2026-12-14', start: '9:00', end: '10:00' })).status).toBe(400);
    expect((await add({ date: '2026-12-14', start: '09:00', end: '24:00' })).status).toBe(400);
    expect((await add({ date: '2026-02-30', allDay: true })).status).toBe(400);
    expect((await add({ date: '14/12/2026', allDay: true })).status).toBe(400);
    expect((await add({ date: '2026-12-18', endDate: '2026-12-16', allDay: true })).status).toBe(400);
    expect((await add({ date: '2026-12-14', endDate: '2026-12-15', start: '09:00', end: '10:00' })).status).toBe(400);
  });

  it('lists in date order and deletes an entry', async () => {
    const list = await request(app).get(`/staff/${id}/unavailability`).set(auth(coordinator));
    expect(list.status).toBe(200);
    const dates = list.body.map((g: { date: string }) => g.date);
    expect(dates).toEqual([...dates].sort());
    const first = list.body[0].id;
    expect((await request(app).delete(`/staff/${id}/unavailability/${first}`).set(auth(coordinator))).status).toBe(204);
    expect((await request(app).delete(`/staff/${id}/unavailability/${first}`).set(auth(coordinator))).status).toBe(404);
  });

  it('lets staff see their own availability', async () => {
    const token = await login(app, 'test-teacher', 'a-long-password');
    const res = await request(app).get(`/staff/${id}/unavailability`).set(auth(token));
    expect(res.status).toBe(200);
  });
});
