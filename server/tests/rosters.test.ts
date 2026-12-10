import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../src/app';
import type { Db } from '../src/db';
import { localToIso } from '../src/time';
import { addRoom, auth, coordinatorToken, login, setup, type App } from './helpers';

jest.setTimeout(30_000); // the first test of the file also starts the in-memory Postgres

// A small invented world: four staff, two rooms, three exams.
//   Exam 1: 2026-12-14 09:00 to 12:00, Room 1, needs 2
//   Exam 2: 2026-12-14 11:00 to 13:00, Room 2, needs 1   (overlaps exam 1 in time)
//   Exam 3: 2026-12-15 10:00 to 12:00, Room 1, needs 1
// Bilal may take only 1 duty. Everyone else may take 4.
let app: App;
let db: Db;
let coordinator: string;
let staff: { ayesha: number; bilal: number; chand: number; dilshad: number };
let seat: { one: number; two: number; three: number };
let rosterId: number;

const get = (path: string, token = coordinator) => request(app).get(path).set(auth(token));
const post = (path: string, body: object = {}, token = coordinator) => request(app).post(path).set(auth(token)).send(body);
const del = (path: string, token = coordinator) => request(app).delete(path).set(auth(token));
const assign = (staffId: number, sessionRoomId: number, id = rosterId) => post(`/rosters/${id}/duties`, { staffId, sessionRoomId });
const replace = (sessionRoomId: number, fromStaffId: number, toStaffId: number, id = rosterId) =>
  post(`/rosters/${id}/replace`, { sessionRoomId, fromStaffId, toStaffId });

// The world is written straight into the database with a cheap password hash, because it is not what these
// tests check. Everything the tests check goes through the API.
async function buildWorld() {
  const hash = bcrypt.hashSync('a-long-password', 4);
  const person = async (username: string, fullName: string, maxDuties = 4) => {
    const user = (await db.get<{ id: number }>("INSERT INTO users (username, full_name, role, password_hash) VALUES ($1, $2, 'staff', $3) RETURNING id", [username, fullName, hash]))!;
    return (await db.get<{ id: number }>("INSERT INTO staff (user_id, department, max_duties) VALUES ($1, 'Software Engineering', $2) RETURNING id", [user.id, maxDuties]))!.id;
  };
  staff = {
    ayesha: await person('ayesha', 'Ayesha Khan (invented)'),
    bilal: await person('bilal', 'Bilal Raza (invented)', 1),
    chand: await person('chand', 'Chand Ali (invented)'),
    dilshad: await person('dilshad', 'Dilshad Noor (invented)'),
  };
  const room = async (name: string) => (await db.get<{ id: number }>('INSERT INTO rooms (name, capacity) VALUES ($1, 40) RETURNING id', [name]))!.id;
  const r1 = await room('Room 1');
  const r2 = await room('Room 2');
  const exam = async (courseName: string, date: string, start: string, end: string, roomId: number, invigilators: number) => {
    const s = (await db.get<{ id: number }>('INSERT INTO exam_sessions (course_name, starts_at, ends_at) VALUES ($1, $2, $3) RETURNING id', [courseName, localToIso(date, start), localToIso(date, end)]))!;
    await db.run('INSERT INTO session_rooms (session_id, room_id, invigilators_required) VALUES ($1, $2, $3)', [s.id, roomId, invigilators]);
  };
  await exam('Course One (invented)', '2026-12-14', '09:00', '12:00', r1, 2);
  await exam('Course Two (invented)', '2026-12-14', '11:00', '13:00', r2, 1);
  await exam('Course Three (invented)', '2026-12-15', '10:00', '12:00', r1, 1);
  const made = await post('/rosters', { name: 'Final exams (invented)' });
  rosterId = made.body.id;
  const idOf = (course: string) => made.body.seats.find((s: { courseName: string }) => s.courseName === course).sessionRoomId as number;
  seat = { one: idOf('Course One (invented)'), two: idOf('Course Two (invented)'), three: idOf('Course Three (invented)') };
}

beforeEach(async () => {
  ({ app, db } = await setup());
  coordinator = await coordinatorToken(app);
  await buildWorld();
});

describe('making a roster', () => {
  it('starts a draft from the timetable, with every vacancy showing', async () => {
    const res = await get(`/rosters/${rosterId}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Final exams (invented)', status: 'draft', version: null, vacancies: 4, complete: false });
    expect(res.body.seats.map((s: { courseName: string }) => s.courseName)).toEqual([
      'Course One (invented)',
      'Course Two (invented)',
      'Course Three (invented)',
    ]);
    expect(res.body.seats[0]).toMatchObject({ date: '2026-12-14', start: '09:00', end: '12:00', roomName: 'Room 1', required: 2, missing: 2 });
  });

  it('refuses a roster when there are no exams, and a blank name', async () => {
    ({ app, db } = await setup());
    coordinator = await coordinatorToken(app);
    const none = await post('/rosters', { name: 'Empty' });
    expect(none.status).toBe(400);
    expect(none.body.error).toBe('Add exam sessions before making a roster.');
    await buildWorld();
    expect((await post('/rosters', { name: '   ' })).status).toBe(400);
  });

  it('lists the rosters', async () => {
    const list = await get('/rosters');
    expect(list.body).toEqual([expect.objectContaining({ id: rosterId, status: 'draft', version: null })]);
  });

  it('keeps its own copy of the exams: editing the timetable later does not change it', async () => {
    const sessions = await get('/sessions');
    const one = sessions.body.find((s: { courseName: string }) => s.courseName === 'Course One (invented)');
    const edited = await request(app).patch(`/sessions/${one.id}`).set(auth(coordinator)).send({ start: '08:00' });
    expect(edited.status).toBe(200);
    const roster = await get(`/rosters/${rosterId}`);
    expect(roster.body.seats[0]).toMatchObject({ courseName: 'Course One (invented)', start: '09:00' });
  });
});

describe('permissions', () => {
  it('refuses staff and signed-out visitors on every roster route', async () => {
    const token = await login(app, 'ayesha', 'a-long-password');
    for (const [method, path] of [
      ['get', '/rosters'],
      ['get', `/rosters/${rosterId}`],
      ['get', `/rosters/${rosterId}/view`],
      ['get', `/rosters/${rosterId}/export.csv`],
      ['get', `/rosters/${rosterId}/history`],
    ] as const) {
      expect((await request(app)[method](path).set(auth(token))).status).toBe(403);
      expect((await request(app)[method](path)).status).toBe(401);
    }
    expect((await post('/rosters', { name: 'x' }, token)).status).toBe(403);
    expect((await post(`/rosters/${rosterId}/duties`, { staffId: staff.ayesha, sessionRoomId: seat.one }, token)).status).toBe(403);
    expect((await post(`/rosters/${rosterId}/publish`, {}, token)).status).toBe(403);
  });

  it('says 404 for a roster that does not exist', async () => {
    expect((await get('/rosters/9999')).status).toBe(404);
    expect((await get('/rosters/abc')).status).toBe(404);
  });
});

describe('editing the draft: the rules decide', () => {
  it('adds people, and the vacancies go down', async () => {
    const res = await assign(staff.ayesha, seat.one);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'draft', version: null, notified: 0 });
    expect(res.body.roster).toMatchObject({ vacancies: 3 });
    expect(res.body.roster.seats[0].staff.map((p: { name: string }) => p.name)).toEqual(['Ayesha Khan (invented)']);
  });

  it('refuses an overlapping duty even though the start times differ, and saves nothing', async () => {
    await assign(staff.ayesha, seat.one); // 09:00 to 12:00
    const res = await assign(staff.ayesha, seat.two); // 11:00 to 13:00
    expect(res.status).toBe(409);
    expect(res.body.reasons).toEqual([expect.stringContaining('is already on duty for Course One (invented), Room 1, 09:00 to 12:00')]);
    expect(res.body.error).toBe(res.body.reasons.join(' '));
    expect((await get(`/rosters/${rosterId}`)).body.seats[1].staff).toEqual([]);
  });

  it('allows a duty that only touches another: one ends at 12:00, the next starts at 12:00', async () => {
    const r = await addRoom(app, coordinator, 'Room 9', 30);
    await post('/sessions', { courseName: 'Touching (invented)', date: '2026-12-14', start: '12:00', end: '13:00', rooms: [{ roomId: r.id, invigilators: 1 }] });
    const next = await post('/rosters', { name: 'With touching exam' });
    const touching = next.body.seats.find((s: { courseName: string }) => s.courseName === 'Touching (invented)').sessionRoomId;
    const one = next.body.seats.find((s: { courseName: string }) => s.courseName === 'Course One (invented)').sessionRoomId;
    expect((await assign(staff.ayesha, one, next.body.id)).status).toBe(201);
    expect((await assign(staff.ayesha, touching, next.body.id)).status).toBe(201);
  });

  it('refuses a person who is unavailable', async () => {
    await post(`/staff/${staff.chand}/unavailability`, { date: '2026-12-14', start: '08:00', end: '09:30' });
    const res = await assign(staff.chand, seat.one);
    expect(res.status).toBe(409);
    expect(res.body.reasons).toEqual(['Chand Ali (invented) is unavailable on 2026-12-14 from 08:00 to 09:30.']);
  });

  it('allows a person whose unavailable time ends exactly when the exam starts', async () => {
    await post(`/staff/${staff.chand}/unavailability`, { date: '2026-12-14', start: '07:00', end: '09:00' });
    expect((await assign(staff.chand, seat.one)).status).toBe(201);
  });

  it('refuses a person who has reached the maximum number of duties, and allows exactly the maximum', async () => {
    expect((await assign(staff.bilal, seat.three)).status).toBe(201); // Bilal may take 1: this is the limit
    const res = await assign(staff.bilal, seat.one);
    expect(res.status).toBe(409);
    expect(res.body.reasons).toEqual(['Bilal Raza (invented) already has the maximum of 1 duties.']);
  });

  it('refuses a person who would go over their maximum hours', async () => {
    await request(app).patch(`/staff/${staff.dilshad}`).set(auth(coordinator)).send({ maxHours: 4 });
    expect((await assign(staff.dilshad, seat.three)).status).toBe(201); // 2 hours
    const res = await assign(staff.dilshad, seat.one); // 3 more hours: 5 in all
    expect(res.status).toBe(409);
    expect(res.body.reasons).toEqual(['Dilshad Noor (invented) would go over the maximum of 4 hours.']);
  });

  it('refuses a person who is switched off', async () => {
    await request(app).patch(`/staff/${staff.chand}`).set(auth(coordinator)).send({ active: false });
    const res = await assign(staff.chand, seat.one);
    expect(res.status).toBe(409);
    expect(res.body.reasons).toEqual(['Chand Ali (invented) is switched off.']);
  });

  it('gives every reason at once', async () => {
    await post(`/staff/${staff.bilal}/unavailability`, { date: '2026-12-15', start: '09:00', end: '11:00' });
    await assign(staff.bilal, seat.one);
    const res = await assign(staff.bilal, seat.three);
    expect(res.status).toBe(409);
    expect(res.body.reasons).toHaveLength(2); // unavailable, and over the maximum
  });

  it('refuses nonsense with a plain message', async () => {
    await assign(staff.ayesha, seat.three);
    expect((await assign(staff.ayesha, seat.three)).body.error).toBe('That person is already on this duty.');
    expect((await assign(staff.chand, seat.three)).body.error).toBe('This room already has all its invigilators.');
    expect((await assign(staff.chand, 99999)).body.error).toBe('That room and exam are not in this roster.');
    expect((await assign(99999, seat.one)).body.error).toBe('That person is not on the staff list.');
    expect((await post(`/rosters/${rosterId}/duties`, { staffId: 'x', sessionRoomId: seat.one })).status).toBe(400);
    expect((await post(`/rosters/${rosterId}/duties`, {})).status).toBe(400);
  });

  it('removes a person from the draft', async () => {
    await assign(staff.ayesha, seat.one);
    const res = await del(`/rosters/${rosterId}/duties/${seat.one}/${staff.ayesha}`);
    expect(res.status).toBe(200);
    expect(res.body.roster.vacancies).toBe(4);
    expect((await del(`/rosters/${rosterId}/duties/${seat.one}/${staff.ayesha}`)).body.error).toBe('That person is not on this duty.');
  });

  it('replaces a person on the draft with a person who passes the rules, and refuses one who does not', async () => {
    await assign(staff.ayesha, seat.one);
    await assign(staff.chand, seat.two);
    const clash = await replace(seat.two, staff.chand, staff.ayesha); // Ayesha is on exam 1 at the same time
    expect(clash.status).toBe(409);
    expect(clash.body.reasons[0]).toContain('is already on duty');
    const ok = await replace(seat.two, staff.chand, staff.dilshad);
    expect(ok.status).toBe(200);
    expect(ok.body.roster.seats[1].staff.map((p: { name: string }) => p.name)).toEqual(['Dilshad Noor (invented)']);
  });

  it('lets another rule module plug in', async () => {
    const strict = createApp(db, 'test-secret', {
      rules: async () => ({ check: () => ({ allowed: false as const, reasons: ['Rule module says no.'] }) }),
    });
    const token = (await request(strict).post('/auth/login').send({ username: 'coordinator', password: 'demo-coordinator-1' })).body.token;
    const res = await request(strict).post(`/rosters/${rosterId}/duties`).set(auth(token)).send({ staffId: staff.ayesha, sessionRoomId: seat.one });
    expect(res.status).toBe(409);
    expect(res.body.reasons).toEqual(['Rule module says no.']);
  });
});

describe('publishing', () => {
  beforeEach(async () => {
    await assign(staff.ayesha, seat.one);
    await assign(staff.bilal, seat.one);
    await assign(staff.chand, seat.two);
    // exam 3 is left vacant on purpose
  });

  it('publishes the draft as version 1, with the vacancy still showing', async () => {
    const res = await post(`/rosters/${rosterId}/publish`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ version: 1 });
    expect(res.body.roster).toMatchObject({ status: 'published', version: 1, vacancies: 1, complete: false });
    const versions = await get(`/rosters/${rosterId}/versions`);
    expect(versions.body).toEqual([expect.objectContaining({ version: 1, publishedBy: 'Demo Coordinator (invented)' })]);
    const history = await get(`/rosters/${rosterId}/history`);
    expect(history.body.map((h: { text: string }) => h.text)).toEqual(['Published version 1.']);
  });

  it('cannot be published twice', async () => {
    await post(`/rosters/${rosterId}/publish`);
    const again = await post(`/rosters/${rosterId}/publish`);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('This roster is already published.');
    expect((await get(`/rosters/${rosterId}/versions`)).body).toHaveLength(1);
  });

  it('removes the draft working rows once published', async () => {
    await post(`/rosters/${rosterId}/publish`);
    expect(await db.get('SELECT 1 FROM roster_seats WHERE roster_id = $1', [rosterId])).toBeUndefined();
    expect(await db.get('SELECT 1 FROM roster_duties WHERE roster_id = $1', [rosterId])).toBeUndefined();
  });
});

describe('a published roster is read-only', () => {
  beforeEach(async () => {
    await assign(staff.ayesha, seat.one);
    await assign(staff.bilal, seat.one);
    await assign(staff.chand, seat.two);
    await post(`/rosters/${rosterId}/publish`);
  });

  it('is refused by the database itself if anything tries to change a version or the log', async () => {
    await expect(db.run('UPDATE roster_versions SET version = 9')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('DELETE FROM roster_versions')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('UPDATE roster_version_duties SET staff_id = staff_id')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('DELETE FROM roster_version_duties')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('UPDATE roster_version_seats SET required = 9')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('DELETE FROM roster_version_seats')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run("UPDATE roster_changes SET kind = 'assign'")).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('DELETE FROM roster_changes')).rejects.toThrow('A published roster cannot be changed');
    await expect(db.run('DELETE FROM rosters WHERE id = $1', [rosterId])).rejects.toThrow(); // versions still point at it
    expect((await get(`/rosters/${rosterId}/versions/1`)).body.seats[0].staff).toHaveLength(2);
  });

  it('a replacement makes version 2 and leaves version 1 exactly as it was', async () => {
    const res = await replace(seat.two, staff.chand, staff.dilshad);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'published', version: 2, notified: 2 });
    expect(res.body.roster).toMatchObject({ version: 2 });

    const v1 = (await get(`/rosters/${rosterId}/versions/1`)).body;
    const v2 = (await get(`/rosters/${rosterId}/versions/2`)).body;
    expect(v1.seats[1].staff.map((p: { name: string }) => p.name)).toEqual(['Chand Ali (invented)']);
    expect(v2.seats[1].staff.map((p: { name: string }) => p.name)).toEqual(['Dilshad Noor (invented)']);
    expect((await get(`/rosters/${rosterId}/versions`)).body.map((v: { version: number }) => v.version)).toEqual([1, 2]);
    expect((await get(`/rosters/${rosterId}/versions/3`)).status).toBe(404);
  });

  it('refuses a replacement who would clash, and makes no version, no log line and no notice', async () => {
    const clash = await replace(seat.two, staff.chand, staff.ayesha); // Ayesha is on exam 1 at the same time
    expect(clash.status).toBe(409);
    expect(clash.body.reasons[0]).toContain('is already on duty');
    expect((await get(`/rosters/${rosterId}/versions`)).body).toHaveLength(1);
    expect((await get(`/rosters/${rosterId}/history`)).body).toHaveLength(1);
    expect(await db.get('SELECT 1 FROM notifications')).toBeUndefined();
    expect((await get(`/rosters/${rosterId}`)).body.version).toBe(1);
  });

  it('adding and removing a person after publishing also make new versions', async () => {
    const added = await assign(staff.dilshad, seat.three);
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ version: 2, notified: 1 });
    const removed = await del(`/rosters/${rosterId}/duties/${seat.three}/${staff.dilshad}`);
    expect(removed.body).toMatchObject({ version: 3, notified: 1 });
    expect((await get(`/rosters/${rosterId}/versions`)).body).toHaveLength(3);
  });

  it('records who changed what and when', async () => {
    await replace(seat.two, staff.chand, staff.dilshad);
    await assign(staff.chand, seat.three);
    const history = (await get(`/rosters/${rosterId}/history`)).body;
    expect(history.map((h: { version: number; kind: string; text: string }) => [h.version, h.kind, h.text])).toEqual([
      [1, 'publish', 'Published version 1.'],
      [2, 'replace', 'Replaced Chand Ali (invented) with Dilshad Noor (invented) on Course Two (invented), Room 2.'],
      [3, 'assign', 'Added Chand Ali (invented) to Course Three (invented), Room 1.'],
    ]);
    expect(history[1].by).toBe('Demo Coordinator (invented)');
    expect(typeof history[1].at).toBe('string');
  });

  it('serialises two replacements made at the same moment, so each gets its own version number', async () => {
    const [a, b] = await Promise.all([replace(seat.two, staff.chand, staff.dilshad), assign(staff.dilshad, seat.three)]);
    expect([a.status, b.status].sort()).not.toContain(500);
    const versions = (await get(`/rosters/${rosterId}/versions`)).body.map((v: { version: number }) => v.version);
    expect(versions).toEqual([1, 2, 3].slice(0, versions.length));
  });
});

describe('notifications (FR-19)', () => {
  beforeEach(async () => {
    await assign(staff.ayesha, seat.one);
    await assign(staff.chand, seat.two);
    await post(`/rosters/${rosterId}/publish`);
  });

  it('tells the person who left and the person who arrived, and nobody else', async () => {
    await replace(seat.two, staff.chand, staff.dilshad);
    const chand = await login(app, 'chand', 'a-long-password');
    const dilshad = await login(app, 'dilshad', 'a-long-password');
    const ayesha = await login(app, 'ayesha', 'a-long-password');

    const left = (await get('/me/notifications', chand)).body;
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ version: 2, read: false });
    expect(left[0].message).toBe('Final exams (invented), version 2: Duty removed: Course Two (invented), Room 2, 2026-12-14 11:00 to 13:00.');

    const arrived = (await get('/me/notifications', dilshad)).body;
    expect(arrived[0].message).toBe('Final exams (invented), version 2: New duty: Course Two (invented), Room 2, 2026-12-14 11:00 to 13:00.');

    expect((await get('/me/notifications', ayesha)).body).toEqual([]);
  });

  it('marks a notice read, only for its owner', async () => {
    await replace(seat.two, staff.chand, staff.dilshad);
    const chand = await login(app, 'chand', 'a-long-password');
    const dilshad = await login(app, 'dilshad', 'a-long-password');
    const notice = (await get('/me/notifications', chand)).body[0];

    expect((await post(`/me/notifications/${notice.id}/read`, {}, dilshad)).status).toBe(404); // not theirs
    expect((await get('/me/notifications', chand)).body[0].read).toBe(false);
    expect((await post(`/me/notifications/${notice.id}/read`, {}, chand)).status).toBe(204);
    expect((await get('/me/notifications', chand)).body[0].read).toBe(true);
    expect((await post('/me/notifications/99999/read', {}, chand)).status).toBe(404);
  });

  it('needs a login', async () => {
    expect((await request(app).get('/me/notifications')).status).toBe(401);
  });

  it('does not tell anyone about changes to a draft', async () => {
    const draft = await post('/rosters', { name: 'Second draft' });
    const first = draft.body.seats[0].sessionRoomId;
    await assign(staff.dilshad, first, draft.body.id);
    expect(await db.get('SELECT 1 FROM notifications')).toBeUndefined();
  });
});

describe('views and export (FR-10, FR-11)', () => {
  beforeEach(async () => {
    await assign(staff.ayesha, seat.one); // 3 h
    await assign(staff.bilal, seat.one); // 3 h
    await assign(staff.ayesha, seat.three); // 2 h
    // exam 2 left vacant
  });

  it('by staff: each person with duty count and total hours', async () => {
    const res = await get(`/rosters/${rosterId}/view?by=staff`);
    expect(res.status).toBe(200);
    expect(res.body.map((p: { name: string; duties: number; hours: number }) => [p.name, p.duties, p.hours])).toEqual([
      ['Ayesha Khan (invented)', 2, 5],
      ['Bilal Raza (invented)', 1, 3],
    ]);
    expect((await get(`/rosters/${rosterId}/view`)).body).toEqual(res.body); // staff is the default
  });

  it('by date and by room, with the vacancy visible', async () => {
    const days = (await get(`/rosters/${rosterId}/view?by=date`)).body;
    expect(days.map((d: { date: string }) => d.date)).toEqual(['2026-12-14', '2026-12-15']);
    expect(days[0].seats[1]).toMatchObject({ courseName: 'Course Two (invented)', staff: [], missing: 1 });
    const rooms = (await get(`/rosters/${rosterId}/view?by=room`)).body;
    expect(rooms.map((r: { roomName: string; seats: unknown[] }) => [r.roomName, r.seats.length])).toEqual([
      ['Room 1', 2],
      ['Room 2', 1],
    ]);
  });

  it('can show an older published version', async () => {
    await post(`/rosters/${rosterId}/publish`);
    await replace(seat.one, staff.bilal, staff.dilshad);
    const now = (await get(`/rosters/${rosterId}/view?by=staff`)).body.map((p: { name: string }) => p.name);
    const then = (await get(`/rosters/${rosterId}/view?by=staff&version=1`)).body.map((p: { name: string }) => p.name);
    expect(now).toContain('Dilshad Noor (invented)');
    expect(then).not.toContain('Dilshad Noor (invented)');
    expect(then).toContain('Bilal Raza (invented)');
  });

  it('refuses a bad view, and a version that does not exist', async () => {
    expect((await get(`/rosters/${rosterId}/view?by=colour`)).status).toBe(400);
    expect((await get(`/rosters/${rosterId}/view?version=abc`)).status).toBe(400);
    expect((await get(`/rosters/${rosterId}/view?version=1`)).status).toBe(404); // a draft has no versions
  });

  it('exports CSV with a row for each duty and a VACANT row for each missing person', async () => {
    const res = await get(`/rosters/${rosterId}/export.csv`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="roster-${rosterId}.csv"`);
    const lines = res.text.split('\r\n');
    expect(lines[0]).toBe('Date,Start,End,Course code,Course,Room,Invigilator,Hours');
    expect(lines.filter((l) => l.includes(',Ayesha Khan (invented),'))).toHaveLength(2);
    expect(lines.filter((l) => l.includes(',VACANT,'))).toHaveLength(1);
  });
});

describe("a staff member's own duties (FR-10)", () => {
  it('shows only their own duties, only from published rosters', async () => {
    await assign(staff.ayesha, seat.one);
    await assign(staff.chand, seat.two);
    const ayesha = await login(app, 'ayesha', 'a-long-password');
    const chand = await login(app, 'chand', 'a-long-password');
    expect((await get('/me/duties', ayesha)).body).toEqual([]); // still a draft

    await post(`/rosters/${rosterId}/publish`);
    const mine = (await get('/me/duties', ayesha)).body;
    expect(mine).toEqual([
      {
        rosterId,
        rosterName: 'Final exams (invented)',
        version: 1,
        courseName: 'Course One (invented)',
        courseCode: null,
        roomName: 'Room 1',
        date: '2026-12-14',
        start: '09:00',
        end: '12:00',
      },
    ]);
    expect((await get('/me/duties', chand)).body.map((d: { courseName: string }) => d.courseName)).toEqual(['Course Two (invented)']);
  });

  it('follows the latest version', async () => {
    await assign(staff.chand, seat.two);
    await post(`/rosters/${rosterId}/publish`);
    await replace(seat.two, staff.chand, staff.dilshad);
    expect((await get('/me/duties', await login(app, 'chand', 'a-long-password'))).body).toEqual([]);
    expect((await get('/me/duties', await login(app, 'dilshad', 'a-long-password'))).body).toHaveLength(1);
  });

  it('needs a staff login', async () => {
    expect((await request(app).get('/me/duties')).status).toBe(401);
    expect((await get('/me/duties')).status).toBe(404); // the coordinator has no staff record
  });
});

// What Module 2's allocation engine will call to save its result.
describe('loading an allocation into a draft', () => {
  const put = (duties: unknown, id = rosterId, token = coordinator) => request(app).put(`/rosters/${id}/allocation`).set(auth(token)).send({ duties });
  const names = async () => (await get(`/rosters/${rosterId}`)).body.seats.map((s: { staff: { name: string }[] }) => s.staff.length);

  it('saves a full allocation in one call and the roster is complete', async () => {
    const res = await put([
      { staffId: staff.ayesha, sessionRoomId: seat.one },
      { staffId: staff.chand, sessionRoomId: seat.one },
      { staffId: staff.dilshad, sessionRoomId: seat.two },
      { staffId: staff.bilal, sessionRoomId: seat.three },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.roster).toMatchObject({ status: 'draft', vacancies: 0, complete: true });
  });

  it('replaces what was there, and leaves unfilled seats as vacancies', async () => {
    await assign(staff.ayesha, seat.one);
    await assign(staff.bilal, seat.three);
    const res = await put([{ staffId: staff.chand, sessionRoomId: seat.two }]);
    expect(res.status).toBe(200);
    expect(res.body.roster.vacancies).toBe(3);
    expect(await names()).toEqual([0, 1, 0]);
  });

  it('an empty allocation clears the draft', async () => {
    await assign(staff.ayesha, seat.one);
    expect((await put([])).body.roster.vacancies).toBe(4);
  });

  it('refuses an allocation that breaks a rule, with the reasons, and saves nothing', async () => {
    await assign(staff.dilshad, seat.three);
    // Ayesha on exam 1 and exam 2 overlap (11:00 to 12:00)
    const res = await put([
      { staffId: staff.chand, sessionRoomId: seat.one },
      { staffId: staff.ayesha, sessionRoomId: seat.one },
      { staffId: staff.ayesha, sessionRoomId: seat.two },
    ]);
    expect(res.status).toBe(409);
    expect(res.body.reasons.join(' ')).toMatch(/Ayesha Khan \(invented\) is already on duty .* at the same time/);
    expect(await names()).toEqual([0, 0, 1]); // the earlier duty is untouched
  });

  it('refuses a person over their maximum duties', async () => {
    const res = await put([
      { staffId: staff.bilal, sessionRoomId: seat.one },
      { staffId: staff.bilal, sessionRoomId: seat.three },
    ]);
    expect(res.status).toBe(409);
    expect(res.body.reasons.join(' ')).toMatch(/maximum of 1 duties/);
  });

  it('refuses the same person twice on one duty, a room that is full, and unknown seats', async () => {
    const twice = await put([{ staffId: staff.ayesha, sessionRoomId: seat.three }, { staffId: staff.ayesha, sessionRoomId: seat.three }]);
    expect(twice.status).toBe(400);
    const full = await put([{ staffId: staff.ayesha, sessionRoomId: seat.three }, { staffId: staff.chand, sessionRoomId: seat.three }]);
    expect(full.status).toBe(400);
    expect((await put([{ staffId: staff.ayesha, sessionRoomId: 99999 }])).status).toBe(400);
  });

  it('refuses a bad body', async () => {
    expect((await request(app).put(`/rosters/${rosterId}/allocation`).set(auth(coordinator)).send({})).status).toBe(400);
    expect((await put([{ staffId: 'x', sessionRoomId: seat.one }])).status).toBe(400);
  });

  it('only loads into a draft: a published roster is changed one duty at a time', async () => {
    await assign(staff.ayesha, seat.one);
    await post(`/rosters/${rosterId}/publish`);
    const res = await put([{ staffId: staff.chand, sessionRoomId: seat.one }]);
    expect(res.status).toBe(409);
    expect((await get(`/rosters/${rosterId}/versions`)).body).toHaveLength(1);
  });

  it('is for the coordinator only', async () => {
    const token = await login(app, 'ayesha', 'a-long-password');
    expect((await put([], rosterId, token)).status).toBe(403);
    expect((await request(app).put(`/rosters/${rosterId}/allocation`).send({ duties: [] })).status).toBe(401);
    expect((await put([], 9999)).status).toBe(404);
  });
});
