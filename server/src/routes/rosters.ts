import { Router } from 'express';
import { z } from 'zod';
import type { makeAuth } from '../auth';
import type { Db } from '../db';
import { HttpError, idParam, parse } from '../http';
import { rosterCsv } from '../roster/csv';
import type { RulesFactory } from '../roster/interim-rules';
import { applyAllocation, createRoster, editRoster, publishRoster } from '../roster/service';
import { findRoster, listVersions, loadDraft, loadLatest, loadVersion, staffNames, type RosterRow } from '../roster/store';
import type { RosterData } from '../roster/types';
import { byDate, byRoom, byStaff, seatViews } from '../roster/views';
import { splitIso } from '../time';

type Auth = ReturnType<typeof makeAuth>;

const nameField = z.string({ error: 'Enter a name for the roster.' }).trim().min(1, 'Enter a name for the roster.').max(100, 'The roster name is too long.');
const id = (what: string) => z.number({ error: `Choose ${what}.` }).int(`Choose ${what}.`).min(1, `Choose ${what}.`);

const createBody = z.object({ name: nameField });
const dutyBody = z.object({ staffId: id('a staff member'), sessionRoomId: id('a room and exam') });
const allocationBody = z.object({ duties: z.array(dutyBody, { error: 'Send the duties as a list.' }).max(5000, 'That is too many duties.') });
const replaceBody = z.object({ sessionRoomId: id('a room and exam'), fromStaffId: id('the person to replace'), toStaffId: id('the new person') });
const viewQuery = z.object({
  by: z.enum(['staff', 'date', 'room'], { error: 'Choose staff, date or room.' }).default('staff'),
  version: z.coerce.number({ error: 'The version must be a number.' }).int('The version must be a whole number.').min(1, 'The version must be 1 or more.').optional(),
});
const versionQuery = viewQuery.pick({ version: true });

export function rosterRoutes(db: Db, auth: Auth, rulesFor: RulesFactory): Router {
  const router = Router();
  const { requireAuth, requireRole } = auth;
  const coordinatorOnly = [requireAuth, requireRole('coordinator')];

  // The roster as it stands: the draft, or the latest published version.
  async function current(roster: RosterRow): Promise<{ data: RosterData; version: number | null; publishedAt: string | null }> {
    if (roster.status === 'draft') return { data: (await loadDraft(db, roster.id)).toData(), version: null, publishedAt: null };
    const latest = await loadLatest(db, roster.id);
    return { data: latest, version: latest.version, publishedAt: latest.publishedAt };
  }

  // The data for a view or an export: a chosen published version, or the roster as it stands.
  async function dataFor(roster: RosterRow, version: number | undefined): Promise<RosterData> {
    if (version === undefined) return (await current(roster)).data;
    const snapshot = await loadVersion(db, roster.id, version);
    if (!snapshot) throw new HttpError(404, 'That version was not found.');
    return snapshot;
  }

  async function present(roster: RosterRow) {
    const [{ data, version, publishedAt }, names] = await Promise.all([current(roster), staffNames(db)]);
    const seats = seatViews(data, names);
    const vacancies = seats.reduce((n, s) => n + s.missing, 0);
    return { id: roster.id, name: roster.name, status: roster.status, version, publishedAt, createdAt: roster.created_at, seats, vacancies, complete: vacancies === 0 };
  }

  async function respond(rosterId: number, result: object) {
    return { ...result, roster: await present(await findRoster(db, rosterId)) };
  }

  router.post('/rosters', ...coordinatorOnly, async (req, res) => {
    const b = parse(createBody, req.body);
    const rosterId = await createRoster(db, b.name, req.user!.id);
    res.status(201).json(await present(await findRoster(db, rosterId)));
  });

  router.get('/rosters', ...coordinatorOnly, async (_req, res) => {
    res.json(
      await db.all(
        `SELECT r.id, r.name, r.status, r.created_at AS "createdAt",
                (SELECT MAX(v.version) FROM roster_versions v WHERE v.roster_id = r.id) AS version
         FROM rosters r ORDER BY r.id DESC`,
      ),
    );
  });

  router.get('/rosters/:id', ...coordinatorOnly, async (req, res) => {
    res.json(await present(await findRoster(db, idParam(req.params.id, 'roster'))));
  });

  // Add a person. On a draft this edits it. On a published roster it makes a new version.
  router.post('/rosters/:id/duties', ...coordinatorOnly, async (req, res) => {
    const rosterId = idParam(req.params.id, 'roster');
    const b = parse(dutyBody, req.body);
    const result = await editRoster(db, rosterId, req.user!.id, rulesFor, (draft, rules) => draft.assign(b.staffId, b.sessionRoomId, rules));
    res.status(201).json(await respond(rosterId, result));
  });

  // Load a whole allocation into a draft (what the allocation engine produces). Replaces the draft's duties.
  // Every duty is rule checked like a manual one. One refusal and nothing is saved.
  router.put('/rosters/:id/allocation', ...coordinatorOnly, async (req, res) => {
    const rosterId = idParam(req.params.id, 'roster');
    const b = parse(allocationBody, req.body);
    await applyAllocation(db, rosterId, rulesFor, b.duties);
    res.json(await respond(rosterId, {}));
  });

  router.delete('/rosters/:id/duties/:sessionRoomId/:staffId', ...coordinatorOnly, async (req, res) => {
    const rosterId = idParam(req.params.id, 'roster');
    const sessionRoomId = idParam(req.params.sessionRoomId, 'room and exam');
    const staffId = idParam(req.params.staffId, 'staff member');
    const result = await editRoster(db, rosterId, req.user!.id, rulesFor, (draft) => draft.unassign(staffId, sessionRoomId));
    res.json(await respond(rosterId, result));
  });

  // The new person must pass the same rules as an automatic allocation, or nothing is saved.
  router.post('/rosters/:id/replace', ...coordinatorOnly, async (req, res) => {
    const rosterId = idParam(req.params.id, 'roster');
    const b = parse(replaceBody, req.body);
    const result = await editRoster(db, rosterId, req.user!.id, rulesFor, (draft, rules) =>
      draft.replace(b.sessionRoomId, b.fromStaffId, b.toStaffId, rules),
    );
    res.json(await respond(rosterId, result));
  });

  router.post('/rosters/:id/publish', ...coordinatorOnly, async (req, res) => {
    const rosterId = idParam(req.params.id, 'roster');
    const version = await publishRoster(db, rosterId, req.user!.id);
    res.json(await respond(rosterId, { version }));
  });

  router.get('/rosters/:id/versions', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    res.json(await listVersions(db, roster.id));
  });

  router.get('/rosters/:id/versions/:version', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    const snapshot = await loadVersion(db, roster.id, idParam(req.params.version, 'version'));
    if (!snapshot) throw new HttpError(404, 'That version was not found.');
    res.json({ version: snapshot.version, publishedAt: snapshot.publishedAt, seats: seatViews(snapshot, await staffNames(db)) });
  });

  // Who changed what and when, after publishing.
  router.get('/rosters/:id/history', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    const names = await staffNames(db);
    const rows = await db.all<{
      version: number;
      at: string;
      kind: 'publish' | 'assign' | 'unassign' | 'replace';
      userName: string;
      sessionRoomId: number | null;
      staffId: number | null;
      fromStaffId: number | null;
      toStaffId: number | null;
      courseName: string | null;
      roomName: string | null;
    }>(
      `SELECT c.version, c.at, c.kind, u.full_name AS "userName", c.session_room_id AS "sessionRoomId", c.staff_id AS "staffId",
              c.from_staff_id AS "fromStaffId", c.to_staff_id AS "toStaffId", vs.course_name AS "courseName", vs.room_name AS "roomName"
       FROM roster_changes c
       JOIN users u ON u.id = c.user_id
       JOIN roster_versions v ON v.roster_id = c.roster_id AND v.version = c.version
       LEFT JOIN roster_version_seats vs ON vs.version_id = v.id AND vs.session_room_id = c.session_room_id
       WHERE c.roster_id = $1 ORDER BY c.id`,
      [roster.id],
    );
    const who = (n: number | null) => (n === null ? 'someone' : (names.get(n) ?? `staff ${n}`));
    res.json(
      rows.map((r) => {
        const duty = r.courseName ? `${r.courseName}, ${r.roomName}` : '';
        const text =
          r.kind === 'publish'
            ? `Published version ${r.version}.`
            : r.kind === 'assign'
              ? `Added ${who(r.staffId)} to ${duty}.`
              : r.kind === 'unassign'
                ? `Removed ${who(r.staffId)} from ${duty}.`
                : `Replaced ${who(r.fromStaffId)} with ${who(r.toStaffId)} on ${duty}.`;
        return { version: r.version, at: r.at, by: r.userName, kind: r.kind, text };
      }),
    );
  });

  // Duty count and hours by person, or the roster by date, or by room.
  router.get('/rosters/:id/view', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    const q = parse(viewQuery, req.query);
    const [data, names] = await Promise.all([dataFor(roster, q.version), staffNames(db)]);
    res.json(q.by === 'staff' ? byStaff(data, names) : q.by === 'date' ? byDate(data, names) : byRoom(data, names));
  });

  router.get('/rosters/:id/export.csv', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    const q = parse(versionQuery, req.query);
    const [data, names] = await Promise.all([dataFor(roster, q.version), staffNames(db)]);
    res.type('text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="roster-${roster.id}.csv"`).send(rosterCsv(data, names));
  });

  // ---- A signed in staff member's own duties and notices. Never anyone else's. ----

  router.get('/me/duties', requireAuth, async (req, res) => {
    const own = await db.get<{ id: number }>('SELECT id FROM staff WHERE user_id = $1', [req.user!.id]);
    if (!own) throw new HttpError(404, 'There is no staff record for this account.');
    const rows = await db.all<{ rosterId: number; rosterName: string; version: number; sessionRoomId: number; courseName: string; courseCode: string | null; roomName: string; startsAt: string; endsAt: string }>(
      `SELECT r.id AS "rosterId", r.name AS "rosterName", v.version, s.session_room_id AS "sessionRoomId", s.course_name AS "courseName",
              s.course_code AS "courseCode", s.room_name AS "roomName", s.starts_at AS "startsAt", s.ends_at AS "endsAt"
       FROM rosters r
       JOIN LATERAL (SELECT id, version FROM roster_versions WHERE roster_id = r.id ORDER BY version DESC LIMIT 1) v ON TRUE
       JOIN roster_version_duties d ON d.version_id = v.id AND d.staff_id = $1
       JOIN roster_version_seats s ON s.version_id = v.id AND s.session_room_id = d.session_room_id
       WHERE r.status = 'published' ORDER BY s.starts_at, s.room_name`,
      [own.id],
    );
    res.json(
      rows.map((r) => {
        const from = splitIso(r.startsAt);
        return {
          rosterId: r.rosterId,
          rosterName: r.rosterName,
          version: r.version,
          courseName: r.courseName,
          courseCode: r.courseCode,
          roomName: r.roomName,
          date: from.date,
          start: from.time,
          end: splitIso(r.endsAt).time,
        };
      }),
    );
  });

  router.get('/me/notifications', requireAuth, async (req, res) => {
    const rows = await db.all<{ id: number; rosterId: number; version: number; message: string; createdAt: string; readAt: string | null }>(
      `SELECT id, roster_id AS "rosterId", version, message, created_at AS "createdAt", read_at AS "readAt"
       FROM notifications WHERE user_id = $1 ORDER BY id DESC`,
      [req.user!.id],
    );
    res.json(rows.map(({ readAt, ...n }) => ({ ...n, read: readAt !== null })));
  });

  router.post('/me/notifications/:id/read', requireAuth, async (req, res) => {
    const changed = await db.run('UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2', [
      idParam(req.params.id, 'notice'),
      req.user!.id,
    ]);
    if (changed === 0) throw new HttpError(404, 'That notice was not found.');
    res.status(204).end();
  });

  return router;
}
