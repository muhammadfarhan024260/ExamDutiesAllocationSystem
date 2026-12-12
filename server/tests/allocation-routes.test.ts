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
const suggestReplacement = (id = rosterId) =>
  request(app).post(`/rosters/${id}/replacements/suggest`).set(auth(coordinator));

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

  it('returns full proposed duties for each strategy and accepts one through the real checker', async () => {
    const assigned = await request(app)
      .post(`/rosters/${rosterId}/duties`)
      .set(auth(coordinator))
      .send({ staffId, sessionRoomId });
    expect(assigned.status).toBe(201);

    const additionalStaff = await addStaff(app, coordinator, {
      fullName: 'Compare Additional Staff (invented)',
      username: 'compare-additional',
      maxDuties: 3,
    });
    const additionalRoom = await addRoom(app, coordinator, 'Compare Additional Room');
    const additionalExam = await request(app).post('/sessions').set(auth(coordinator)).send({
      courseName: 'Compare Additional Exam (invented)',
      date: '2026-12-14',
      start: '11:00',
      end: '12:00',
      rooms: [{ roomId: additionalRoom.id, invigilators: 1 }],
    });
    expect(additionalExam.status).toBe(201);

    const additionalSessionRoom = await db.get<{ id: number }>(
      'SELECT id FROM session_rooms WHERE session_id = $1',
      [additionalExam.body.id],
    );
    expect(additionalSessionRoom).toBeDefined();
    await db.run(
      `INSERT INTO roster_seats (roster_id, session_room_id, session_id, course_name, course_code, room_name, starts_at, ends_at, required)
       SELECT $1, sr.id, s.id, s.course_name, s.course_code, r.name, s.starts_at, s.ends_at, sr.invigilators_required
       FROM session_rooms sr JOIN exam_sessions s ON s.id = sr.session_id JOIN rooms r ON r.id = sr.room_id
       WHERE sr.id = $2`,
      [rosterId, additionalSessionRoom!.id],
    );

    const dutiesBeforeCompare = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
      [rosterId],
    );
    const response = await compare();
    const dutiesAfterCompare = await db.all(
      'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
      [rosterId],
    );

    expect(response.status).toBe(200);
    expect(response.body.results).toHaveLength(2);
    for (const result of response.body.results) {
      expect(result.proposedDuties[0]).toEqual({ staffId, sessionRoomId });
      expect(result.proposedDuties).toHaveLength(2);
      expect(result.proposedDuties[1].sessionRoomId).toBe(additionalSessionRoom!.id);
      expect([staffId, additionalStaff.body.id]).toContain(result.proposedDuties[1].staffId);
    }
    expect(dutiesAfterCompare).toEqual(dutiesBeforeCompare);

    const recommended = response.body.results.find(
      (result: { strategyName: string }) => result.strategyName === response.body.recommended,
    );
    expect(recommended).toBeDefined();
    const accepted = await request(app)
      .put(`/rosters/${rosterId}/allocation`)
      .set(auth(coordinator))
      .send({ duties: recommended.proposedDuties });

    expect(accepted.status).toBe(200);
    expect(accepted.body.roster.seats[0].staff).toContainEqual({
      staffId,
      name: 'Comparison Staff (invented)',
    });
    expect(accepted.body.roster.seats[1].staff).toHaveLength(1);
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
    const assigned = await request(app)
      .post(`/rosters/${rosterId}/duties`)
      .set(auth(coordinator))
      .send({ staffId, sessionRoomId });
    expect(assigned.status).toBe(201);

    const secondStaff = await addStaff(app, coordinator, {
      fullName: 'What-if Additional Staff (invented)',
      username: 'what-if-additional',
      maxDuties: 3,
    });
    const extraRoom = await addRoom(app, coordinator, 'What-if Additional Room');
    const extraExam = await request(app).post('/sessions').set(auth(coordinator)).send({
      courseName: 'What-if Additional Exam (invented)',
      date: '2026-12-14',
      start: '11:00',
      end: '12:00',
      rooms: [{ roomId: extraRoom.id, invigilators: 1 }],
    });
    expect(extraExam.status).toBe(201);
    const extraSessionRoom = await db.get<{ id: number }>(
      'SELECT id FROM session_rooms WHERE session_id = $1',
      [extraExam.body.id],
    );
    await db.run(
      `INSERT INTO roster_seats (roster_id, session_room_id, session_id, course_name, course_code, room_name, starts_at, ends_at, required)
       SELECT $1, sr.id, s.id, s.course_name, s.course_code, r.name, s.starts_at, s.ends_at, sr.invigilators_required
       FROM session_rooms sr JOIN exam_sessions s ON s.id = sr.session_id JOIN rooms r ON r.id = sr.room_id
       WHERE sr.id = $2`,
      [rosterId, extraSessionRoom!.id],
    );

    const simulation = await whatIf().send({ temporaryUnavailability: [] });
    expect(simulation.status).toBe(200);
    expect(simulation.body.proposedDuties).toEqual([
      { staffId, sessionRoomId },
      { staffId: secondStaff.body.id, sessionRoomId: extraSessionRoom!.id },
    ]);

    const accepted = await request(app)
      .put(`/rosters/${rosterId}/allocation`)
      .set(auth(coordinator))
      .send({ duties: simulation.body.proposedDuties });

    expect(accepted.status).toBe(200);
    expect(accepted.body.roster.seats[0].staff).toContainEqual({ staffId, name: 'Comparison Staff (invented)' });
    expect(accepted.body.roster.seats[1].staff).toContainEqual({
      staffId: secondStaff.body.id,
      name: 'What-if Additional Staff (invented)',
    });
  });

  describe('replacement suggestion route', () => {
    const body = (leavingStaffId = staffId, seatId = sessionRoomId) => ({
      sessionRoomId: seatId,
      leavingStaffId,
    });

    it('lets the coordinator request suggestions for a draft roster', async () => {
      const assigned = await request(app)
        .post(`/rosters/${rosterId}/duties`)
        .set(auth(coordinator))
        .send({ staffId, sessionRoomId });
      expect(assigned.status).toBe(201);

      const response = await suggestReplacement().send(body());

      expect(response.status).toBe(200);
      expect(response.body.eligible).toEqual([]);
      expect(response.body.message).toBe('No eligible replacement found');
    });

    it('lets the coordinator request suggestions for a published roster', async () => {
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

      const response = await suggestReplacement().send(body());

      expect(response.status).toBe(200);
      expect(response.body.eligible).toEqual([]);
      expect(response.body.message).toBe('No eligible replacement found');
    });

    it('refuses a staff user', async () => {
      const staffToken = await login(app, 'comparison-staff', 'a-long-password');
      const response = await request(app)
        .post(`/rosters/${rosterId}/replacements/suggest`)
        .set(auth(staffToken))
        .send(body());

      expect(response.status).toBe(403);
    });

    it('returns 400 for an invalid body', async () => {
      const response = await suggestReplacement().send({ sessionRoomId: 'invalid', leavingStaffId: staffId });

      expect(response.status).toBe(400);
    });

    it('returns 404 for an unknown roster', async () => {
      const response = await suggestReplacement(999999).send(body());

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('That roster was not found.');
    });

    it('refuses a leaver who is not assigned to the requested seat', async () => {
      const response = await suggestReplacement().send(body(999999));

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('That person is not assigned to this duty.');
    });

    it('does not change duties or create notifications', async () => {
      const assigned = await request(app)
        .post(`/rosters/${rosterId}/duties`)
        .set(auth(coordinator))
        .send({ staffId, sessionRoomId });
      expect(assigned.status).toBe(201);

      const dutiesBefore = await db.all(
        'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
        [rosterId],
      );
      const notificationsBefore = await db.get<{ count: number }>(
        'SELECT COUNT(*) AS count FROM notifications WHERE roster_id = $1',
        [rosterId],
      );

      const response = await suggestReplacement().send(body());

      const dutiesAfter = await db.all(
        'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
        [rosterId],
      );
      const notificationsAfter = await db.get<{ count: number }>(
        'SELECT COUNT(*) AS count FROM notifications WHERE roster_id = $1',
        [rosterId],
      );

      expect(response.status).toBe(200);
      expect(dutiesAfter).toEqual(dutiesBefore);
      expect(notificationsAfter).toEqual(notificationsBefore);
    });

    it('agrees with the existing replace route for eligible and rejected candidates', async () => {
      const assigned = await request(app)
        .post(`/rosters/${rosterId}/duties`)
        .set(auth(coordinator))
        .send({ staffId, sessionRoomId });
      expect(assigned.status).toBe(201);
      const eligibleCandidate = await addStaff(app, coordinator, {
        fullName: 'Eligible Replacement (invented)',
        username: 'eligible-replacement',
        maxDuties: 3,
      });
      const rejectedCandidate = await addStaff(app, coordinator, {
        fullName: 'Rejected Replacement (invented)',
        username: 'rejected-replacement',
        maxDuties: 0,
      });

      const dutiesBefore = await db.all(
        'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
        [rosterId],
      );
      const suggestion = await suggestReplacement().send(body());
      const dutiesAfterSuggestion = await db.all(
        'SELECT staff_id AS "staffId", session_room_id AS "sessionRoomId" FROM roster_duties WHERE roster_id = $1 ORDER BY session_room_id, staff_id',
        [rosterId],
      );

      expect(suggestion.status).toBe(200);
      expect(suggestion.body.eligible[0].staffId).toBe(eligibleCandidate.body.id);
      expect(suggestion.body.rejected).toContainEqual(expect.objectContaining({
        staffId: rejectedCandidate.body.id,
        reasons: expect.arrayContaining([expect.stringContaining('maximum of 0 duties')]),
      }));
      expect(dutiesAfterSuggestion).toEqual(dutiesBefore);

      const accepted = await request(app)
        .post(`/rosters/${rosterId}/replace`)
        .set(auth(coordinator))
        .send({
          sessionRoomId,
          fromStaffId: staffId,
          toStaffId: suggestion.body.eligible[0].staffId,
        });
      expect(accepted.status).toBe(200);

      const refused = await request(app)
        .post(`/rosters/${rosterId}/replace`)
        .set(auth(coordinator))
        .send({
          sessionRoomId,
          fromStaffId: eligibleCandidate.body.id,
          toStaffId: suggestion.body.rejected[0].staffId,
        });
      expect(refused.status).toBe(409);
      expect(refused.body.reasons.join(' ')).toContain('maximum of 0 duties');
    });
  });
});
