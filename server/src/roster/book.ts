import { DraftRoster } from './draft';
import { dutyChanges, type DutyChange } from './diff';
import { PublishedRosterError, RosterEditError } from './errors';
import { deepFreeze } from './freeze';
import type { ChangeEntry, ChangeOp, Duty, PublishedSnapshot, RosterData, Seat } from './types';

export interface Actor {
  userId: number;
  at: string; // when it happened, as an ISO time stamp
}

export interface Revision {
  snapshot: PublishedSnapshot;
  changes: DutyChange[]; // the people whose duties changed, to notify
}

// One roster through its life: an editable draft, then published versions.
//
// Draft: edit it freely through `draft`.
// Publish: the draft becomes version 1, a deep frozen snapshot, and the draft is sealed.
// After that nothing is edited in place. `revise` copies the latest version, applies the
// change, and publishes it as the next version, so every earlier version is kept as it was.
export class RosterBook {
  private working: DraftRoster | null;
  private readonly snapshots: PublishedSnapshot[] = [];
  private readonly log: ChangeEntry[] = [];

  constructor(draft: DraftRoster) {
    this.working = draft;
  }

  static start(seats: readonly Seat[], duties: readonly Duty[] = []): RosterBook {
    return new RosterBook(new DraftRoster(seats, duties));
  }

  get status(): 'draft' | 'published' {
    return this.working ? 'draft' : 'published';
  }

  // The draft to edit. Once published there is no draft, and asking for it is refused.
  get draft(): DraftRoster {
    if (!this.working) throw new PublishedRosterError();
    return this.working;
  }

  get latest(): PublishedSnapshot | null {
    return this.snapshots[this.snapshots.length - 1] ?? null;
  }

  get versions(): readonly PublishedSnapshot[] {
    return [...this.snapshots];
  }

  get changes(): readonly ChangeEntry[] {
    return [...this.log];
  }

  publish(actor: Actor): PublishedSnapshot {
    const draft = this.draft;
    const snapshot = freezeSnapshot(1, actor, draft.toData());
    draft.seal();
    this.working = null;
    this.snapshots.push(snapshot);
    this.record(1, actor, [{ kind: 'publish' }]);
    return snapshot;
  }

  // Applies `edit` to a copy of the latest version and publishes the result as the next version.
  // If the edit is refused, or changes nothing, no version and no log entry is made.
  revise(actor: Actor, edit: (draft: DraftRoster) => void): Revision {
    const prev = this.latest;
    if (!prev) throw new RosterEditError('Publish the roster first. A draft can be edited directly.');
    const copy = DraftRoster.from(prev);
    edit(copy);
    const ops = copy.changes;
    if (ops.length === 0) throw new RosterEditError('Nothing was changed.');
    const snapshot = freezeSnapshot(prev.version + 1, actor, copy.toData());
    copy.seal(); // the copy cannot be edited again after it was published
    this.snapshots.push(snapshot);
    this.record(snapshot.version, actor, ops);
    return { snapshot, changes: dutyChanges(prev, snapshot) };
  }

  private record(version: number, actor: Actor, ops: ChangeOp[]): void {
    for (const op of ops) {
      this.log.push(deepFreeze({ version, userId: actor.userId, at: actor.at, op: { ...op } }));
    }
  }
}

function freezeSnapshot(version: number, actor: Actor, data: RosterData): PublishedSnapshot {
  return deepFreeze({
    version,
    publishedBy: actor.userId,
    publishedAt: actor.at,
    seats: data.seats.map((s) => ({ ...s })),
    duties: data.duties.map((d) => ({ ...d })),
  });
}
