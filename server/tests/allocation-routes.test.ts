import request from 'supertest';
import type { Db } from '../src/db';
import { addRoom, addStaff, auth, closeShared, coordinatorToken, login, setup, type App } from './helpers';

jest.setTimeout(30_000);

let app: App;
let db: Db;
let coordinator: string;
let rosterId: number;
let staffId: number;
let sessionRoomId: number;

const compare = (id = rosterId) =>
  request(app).post(`/rosters/${id}/allocation/compare`).set(auth(coordinator));
const whatIf = (id = rosterId) =>
  request(app).post(`/rosters/${id}/allocation/what-if`).set(auth(coordinator));

beforeEach(async () => {
  ({ app, db } = await setup());
  coordinator = await coordinatorToken(app);
  const member = await addStaff(app, coordinator, {
    fullName: 'Comparison Staff (invented)',
    username: 'comparison-staff',
    maxDuties: 3,
  });
  staffId = member.body.id as number;

  const room = await addRoom(app, coordinator, 'Comparison Room');
  const exam = await request(app).post('/sessions').set(auth(coordinator)).send({
    courseName: 'Comparison Exam (invented)',
    date: '2026-12-14',
    start: '09:00',
    end: '10:00',
    rooms: [{ roomId: room.id, invigilators: 1 }],
  });
  expect(exam.status).toBe(201);

  const roster = await request(app).post('/rosters').set(auth(coordinator)).send({ name: 'Comparison roster (invented)' });
  expect(roster.status).toBe(201);
  rosterId = roster.body.id as number;
  sessionRoomId = roster.body.seats[0].sessionRoomId as number;
});

afterAll(closeShared);

describe('allocation comparison route', () => {
  it('lets the coordinator compare both default strategies', async () => {
    const response = await compare();

    expect(response.status).toBe(200);
    expect(response.body.results.map((result: { strategyName: string }) => result.strategyName)).toEqual([
      'Fair Distribution',
      'Least Duties First',
    ]);
    expect(response.body.recommended).toBeDefined();
    expect(response.body.recommendedReason).toBeTruthy();
  });

  it('refuses a staff user', async () => {
    const staffToken = await login(app, 'comparison-staff', 'a-long-password');
    const response = await request(app)
      .post(`/rosters/${rosterId}/allocation/compare`)
      .set(auth(staffToken));

    expect(response.status).toBe(403);
  });

  it('returns 400 for an unknown strategy name', async () => {
    const response = await compare().send({ strategies: ['Not a strategy'] });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Unknown allocation strategy');
  });

  it('refuses a published roster', async () => {
    const published = await request(app)
      .post(`/rosters/${rosterId}/publish`)
      .set(auth(coordinator))
      .send({});
    expect(published.status).toBe(200);

    const response = await compare();
    expect(response.status).toBe(409);
    expect(response.body.error).toContain('only available for draft rosters');
  });

  it('returns 404 for an unknown roster', async () => {
    const response = await compare(999999);

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('That roster was not found.');
  });

  it('leaves roster duties unchanged', async () => {
    const assigned = await request(app)
      .post(`/rosters/${rosterId}/duties`)
      .set(auth(coordinator))
      .send({ staffId, sessionRoomId });
    expect(assigned.status).toBe(201);

    const dutiesBefore = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
      [rosterId],
    );
    const response = await compare();
    const dutiesAfter = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
      [rosterId],
    );

    expect(response.status).toBe(200);
    expect(dutiesAfter).toEqual(dutiesBefore);
  });
});

describe('allocation what-if route', () => {
  it('lets the coordinator simulate temporary unavailability', async () => {
    const response = await whatIf().send({
      temporaryUnavailability: [{
        staffId,
        startsAt: '2026-12-14T09:00:00+05:00',
        endsAt: '2026-12-14T10:00:00+05:00',
      }],
    });

    expect(response.status).toBe(200);
    expect(response.body.baseline.strategyName).toBe('Fair Distribution');
    expect(response.body.scenario.strategyName).toBe('Fair Distribution');
    expect(response.body.proposedDuties).toEqual([]);
  });

  it('refuses a staff user', async () => {
    const staffToken = await login(app, 'comparison-staff', 'a-long-password');
    const response = await request(app)
      .post(`/rosters/${rosterId}/allocation/what-if`)
      .set(auth(staffToken))
      .send({ temporaryUnavailability: [] });

    expect(response.status).toBe(403);
  });

  it('returns 400 for an unknown strategy name', async () => {
    const response = await whatIf().send({
      strategy: 'Not a strategy',
      temporaryUnavailability: [],
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Unknown allocation strategy');
  });

  it('returns 400 for an invalid body', async () => {
    const response = await whatIf().send({
      temporaryUnavailability: [{ staffId, startsAt: 'bad', endsAt: 'bad' }],
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('valid start timestamp');
  });

  it('refuses a published roster without changing its published duties', async () => {
    const assigned = await request(app)
      .post(`/rosters/${rosterId}/duties`)
      .set(auth(coordinator))
      .send({ staffId, sessionRoomId });
    expect(assigned.status).toBe(201);
    const published = await request(app)
      .post(`/rosters/${rosterId}/publish`)
      .set(auth(coordinator))
      .send({});
    expect(published.status).toBe(200);

    const dutiesBefore = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_version_duties WHERE version_id = (SELECT id FROM roster_versions WHERE roster_id = $1 ORDER BY version DESC LIMIT 1) ORDER BY session_room_id, staff_id',
      [rosterId],
    );
    const response = await whatIf().send({ temporaryUnavailability: [] });
    const dutiesAfter = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_version_duties WHERE version_id = (SELECT id FROM roster_versions WHERE roster_id = $1 ORDER BY version DESC LIMIT 1) ORDER BY session_room_id, staff_id',
      [rosterId],
    );

    expect(response.status).toBe(409);
    expect(response.body.error).toContain('only available for draft rosters');
    expect(dutiesAfter).toEqual(dutiesBefore);
  });

  it('returns 404 for an unknown roster', async () => {
    const response = await whatIf(999999).send({ temporaryUnavailability: [] });

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('That roster was not found.');
  });

  it('leaves draft duties unchanged after simulation', async () => {
    const assigned = await request(app)
      .post(`/rosters/${rosterId}/duties`)
      .set(auth(coordinator))
      .send({ staffId, sessionRoomId });
    expect(assigned.status).toBe(201);
    const dutiesBefore = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
      [rosterId],
    );

    const response = await whatIf().send({
      temporaryUnavailability: [{
        staffId,
        startsAt: '2026-12-14T09:00:00+05:00',
        endsAt: '2026-12-14T10:00:00+05:00',
      }],
    });
    const dutiesAfter = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
      [rosterId],
    );

    expect(response.status).toBe(200);
    expect(dutiesAfter).toEqual(dutiesBefore);
  });

  it('accepts proposed duties through the existing allocation endpoint', async () => {
    const simulation = await whatIf().send({ temporaryUnavailability: [] });
    expect(simulation.status).toBe(200);
    expect(simulation.body.proposedDuties).toEqual([{ staffId, sessionRoomId }]);

    const accepted = await request(app)
      .put(`/rosters/${rosterId}/allocation`)
      .set(auth(coordinator))
      .send({ duties: simulation.body.proposedDuties });

    expect(accepted.status).toBe(200);
    expect(accepted.body.roster.seats[0].staff).toContainEqual({ staffId, name: 'Comparison Staff (invented)' });
  });
});
