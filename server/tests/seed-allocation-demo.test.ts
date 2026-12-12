import bcrypt from 'bcrypt';
import { cleanAllocationDemo, seedAllocationDemo } from '../scripts/seed-allocation-demo';
import { closeShared, setup } from './helpers';
import type { Db } from '../src/db';

describe('allocation demo seed', () => {
  let db: Db;

  beforeEach(async () => {
    ({ db } = await setup());
  });

  afterAll(async () => {
    await closeShared();
  });

  it('creates the demo records once, with a vacant draft roster', async () => {
    const first = await seedAllocationDemo(db);
    const second = await seedAllocationDemo(db);

    expect(first.status).toBe('created');
    expect(second).toEqual({ status: 'exists' });

    const counts = await db.get<{ staff: number; sessions: number; rosters: number; seats: number; duties: number }>(
      `SELECT
         (SELECT COUNT(*) FROM staff s JOIN users u ON u.id = s.user_id WHERE u.username LIKE 'demo-staff-%') AS staff,
         (SELECT COUNT(*) FROM exam_sessions WHERE course_name LIKE 'DEMO Exam %') AS sessions,
         (SELECT COUNT(*) FROM rosters WHERE name = 'DEMO Draft Roster') AS rosters,
         (SELECT COUNT(*) FROM roster_seats rs JOIN rosters r ON r.id = rs.roster_id WHERE r.name = 'DEMO Draft Roster') AS seats,
         (SELECT COUNT(*) FROM roster_duties rd JOIN rosters r ON r.id = rd.roster_id WHERE r.name = 'DEMO Draft Roster') AS duties`,
    );
    expect(counts).toEqual({ staff: 12, sessions: 4, rosters: 1, seats: 12, duties: 0 });

    const workload = await db.get<{ min_duties: number; max_duties: number; no_hours_cap: number }>(
      `SELECT MIN(s.max_duties) AS min_duties, MAX(s.max_duties) AS max_duties,
              COUNT(*) FILTER (WHERE s.max_hours IS NULL) AS no_hours_cap
       FROM staff s JOIN users u ON u.id = s.user_id WHERE u.username LIKE 'demo-staff-%'`,
    );
    expect(workload).toEqual({ min_duties: 3, max_duties: 6, no_hours_cap: 2 });

    const inactive = await db.get<{ active: boolean }>(
      "SELECT active FROM users WHERE username = 'demo-staff-12'",
    );
    expect(inactive?.active).toBe(false);

    const capacity = await db.get<{ places: number; maximum_assignments: number }>(
      `SELECT
         (SELECT SUM(invigilators_required) FROM session_rooms sr
          JOIN exam_sessions es ON es.id = sr.session_id WHERE es.course_name LIKE 'DEMO Exam %') AS places,
         (SELECT SUM(CASE WHEN s.max_hours IS NULL THEN s.max_duties
                          ELSE LEAST(s.max_duties, FLOOR(s.max_hours / 2)::int) END)
          FROM staff s JOIN users u ON u.id = s.user_id
          WHERE u.username LIKE 'demo-staff-%' AND u.active) AS maximum_assignments`,
    );
    expect(capacity?.places).toBe(20);
    expect(capacity!.maximum_assignments).toBeLessThan(capacity!.places);
    expect(capacity!.maximum_assignments).toBeGreaterThanOrEqual(15);

    const unavailability = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM staff_unavailability su
       JOIN staff s ON s.id = su.staff_id JOIN users u ON u.id = s.user_id
       WHERE u.username IN ('demo-staff-02', 'demo-staff-03')
         AND su.starts_at < '2026-12-14T11:00:00+05:00'
         AND su.ends_at > '2026-12-14T09:00:00+05:00'`,
    );
    expect(unavailability?.n).toBe(2);

    const passwordHash = await db.get<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE username = 'demo-staff-01'",
    );
    expect(await bcrypt.compare('DemoAlloc-2026!', passwordHash!.password_hash)).toBe(true);
  });

  it('cleans only its demo rows and preserves unrelated data', async () => {
    await seedAllocationDemo(db);
    await db.run('INSERT INTO rooms (name, capacity) VALUES ($1, $2)', ['KEEP Existing Room', 20]);

    const removed = await cleanAllocationDemo(db);
    expect(removed).toEqual({
      staffUsers: 12,
      staffRecords: 12,
      unavailability: 2,
      roster: 1,
      rosterSeats: 12,
      rosterDuties: 0,
      sessionRooms: 12,
      examSessions: 4,
      rooms: 3,
    });

    const remaining = await db.get<{ users: number; staff: number; demoRooms: number; keepRoom: number; coordinator: number }>(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users,
         (SELECT COUNT(*) FROM staff) AS staff,
         (SELECT COUNT(*) FROM rooms WHERE name LIKE 'DEMO Room %') AS "demoRooms",
         (SELECT COUNT(*) FROM rooms WHERE name = 'KEEP Existing Room') AS "keepRoom",
         (SELECT COUNT(*) FROM users WHERE username = 'coordinator') AS coordinator`,
    );
    expect(remaining).toEqual({ users: 2, staff: 0, demoRooms: 0, keepRoom: 1, coordinator: 1 });
    expect(await cleanAllocationDemo(db)).toEqual({
      staffUsers: 0,
      staffRecords: 0,
      unavailability: 0,
      roster: 0,
      rosterSeats: 0,
      rosterDuties: 0,
      sessionRooms: 0,
      examSessions: 0,
      rooms: 0,
    });
  });

  it('refuses to clean a published roster without changing its records', async () => {
    await seedAllocationDemo(db);
    await db.run("UPDATE rosters SET status = 'published' WHERE name = 'DEMO Draft Roster'");

    await expect(cleanAllocationDemo(db)).rejects.toThrow('the DEMO roster is published');
    expect(await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE username LIKE 'demo-staff-%'")).toEqual({
      n: 12,
    });
    expect(await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM rosters WHERE name = 'DEMO Draft Roster'")).toEqual({
      n: 1,
    });
  });
});
