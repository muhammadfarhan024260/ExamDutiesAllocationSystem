import type { Db } from '../db';
import { HttpError } from '../http';
import { publishDraft, reviseFrom } from './book';
import { noticeLines } from './diff';
import { DraftRoster } from './draft';
import type { RulesFactory } from '../allocation/rules';
import {
  createDraft,
  currentSeats,
  findRoster,
  insertChanges,
  insertNotifications,
  insertVersion,
  loadDraft,
  loadLatest,
  saveDraft,
  userIdsOfStaff,
} from './store';
import type { Duty, RuleChecker } from './types';

export interface EditResult {
  status: 'draft' | 'published';
  version: number | null; // the version this edit made, when the roster was published
  notified: number; // how many staff were told
}

export async function createRoster(db: Db, name: string, userId: number): Promise<number> {
  return db.transaction(async (tx) => {
    const seats = await currentSeats(tx);
    if (seats.length === 0) throw new HttpError(400, 'Add exam sessions before making a roster.');
    return createDraft(tx, name, userId, seats);
  });
}

// One edit, all or nothing. A draft is edited in place. A published roster is never edited in place:
// the edit is applied to a copy of its latest version, which becomes the next version, with a change log
// entry for each step and a notice for each person whose duties changed.
export async function editRoster(
  db: Db,
  rosterId: number,
  userId: number,
  rulesFor: RulesFactory,
  edit: (draft: DraftRoster, rules: RuleChecker) => void,
): Promise<EditResult> {
  return db.transaction(async (tx) => {
    // Lock the roster row, so two edits at the same moment cannot both make the same version number.
    const roster = await findRoster(tx, rosterId, true);
    if (roster.status === 'draft') {
      const draft = await loadDraft(tx, rosterId);
      edit(draft, await rulesFor(tx, draft.seats));
      await saveDraft(tx, rosterId, draft);
      return { status: 'draft', version: null, notified: 0 };
    }

    const prev = await loadLatest(tx, rosterId);
    const rules = await rulesFor(tx, prev.seats);
    const revision = reviseFrom(prev, { userId, at: new Date().toISOString() }, (copy) => edit(copy, rules));
    await insertVersion(tx, rosterId, revision.snapshot);
    await insertChanges(tx, rosterId, revision.entries);

    const users = await userIdsOfStaff(tx, revision.changes.map((c) => c.staffId));
    const notices = revision.changes.flatMap((c) => {
      const to = users.get(c.staffId);
      if (to === undefined) return [];
      return [{ userId: to, message: `${roster.name}, version ${revision.snapshot.version}: ${noticeLines(c).join(' ')}` }];
    });
    await insertNotifications(tx, rosterId, revision.snapshot.version, notices);
    return { status: 'published', version: revision.snapshot.version, notified: notices.length };
  });
}

// Publishes the draft as version 1. The draft rows are removed: from now on the version is the roster.
export async function publishRoster(db: Db, rosterId: number, userId: number): Promise<number> {
  return db.transaction(async (tx) => {
    const roster = await findRoster(tx, rosterId, true);
    if (roster.status !== 'draft') throw new HttpError(409, 'This roster is already published.');
    const draft = await loadDraft(tx, rosterId);
    const { snapshot, entries } = publishDraft(draft, { userId, at: new Date().toISOString() });
    await insertVersion(tx, rosterId, snapshot);
    await insertChanges(tx, rosterId, entries);
    await tx.run("UPDATE rosters SET status = 'published' WHERE id = $1", [rosterId]);
    await tx.run('DELETE FROM roster_seats WHERE roster_id = $1', [rosterId]); // its duties go with it
    return snapshot.version;
  });
}

// For the allocation engine (Module 2). Loads a whole allocation into a draft in one go, replacing the duties
// that were there. Every duty goes through the same RuleChecker as a manual edit, in the order given, so an
// allocation can never save what a person could not have saved by hand. If one duty is refused, nothing is
// saved and the refusal's reasons come back. Seats that get no one stay as visible vacancies.
// Only a draft is loaded this way. A published roster changes one duty at a time, so every change is logged.
export async function applyAllocation(db: Db, rosterId: number, rulesFor: RulesFactory, duties: readonly Duty[]): Promise<void> {
  await db.transaction(async (tx) => {
    const roster = await findRoster(tx, rosterId, true);
    if (roster.status !== 'draft') {
      throw new HttpError(409, 'An allocation can only be loaded into a draft. Change a published roster one duty at a time.');
    }
    const fresh = new DraftRoster((await loadDraft(tx, rosterId)).seats);
    const rules = await rulesFor(tx, fresh.seats);
    for (const duty of duties) fresh.assign(duty.staffId, duty.sessionRoomId, rules);
    await saveDraft(tx, rosterId, fresh);
  });
}
