import {
  DraftRoster,
  PublishedRosterError,
  RosterBook,
  RosterEditError,
  RosterRuleError,
  type Duty,
  type PublishedSnapshot,
  type Seat,
} from '../src/roster';
import { allowAll, conflictRules, denyAll, seat } from './roster-helpers';

const seats = [seat(1, '09:00', '12:00', 2), seat(2, '11:00', '13:00', 1), seat(3, '14:00', '16:00', 1)];
const initial: Duty[] = [
  { staffId: 10, sessionRoomId: 1 },
  { staffId: 20, sessionRoomId: 1 },
  { staffId: 30, sessionRoomId: 2 },
];

const T1 = '2026-12-10T10:00:00+05:00';
const T2 = '2026-12-11T09:30:00+05:00';
const T3 = '2026-12-12T08:15:00+05:00';

function published(): { book: RosterBook; v1: PublishedSnapshot } {
  const book = RosterBook.start(seats, initial);
  const v1 = book.publish({ userId: 1, at: T1 });
  return { book, v1 };
}

describe('RosterBook: publishing', () => {
  it('starts as an editable draft', () => {
    const book = RosterBook.start(seats);
    expect(book.status).toBe('draft');
    expect(book.latest).toBeNull();
    book.draft.assign(10, 1, allowAll);
    expect(book.draft.duties).toHaveLength(1);
  });

  it('publishes the draft as version 1 with who and when', () => {
    const { book, v1 } = published();
    expect(book.status).toBe('published');
    expect(v1.version).toBe(1);
    expect(v1.publishedBy).toBe(1);
    expect(v1.publishedAt).toBe(T1);
    expect(v1.duties).toEqual(initial);
    expect(book.latest).toBe(v1);
  });

  it('may be published with vacancies: they stay visible, they do not block publishing', () => {
    const book = RosterBook.start(seats);
    expect(book.draft.isComplete()).toBe(false);
    expect(book.publish({ userId: 1, at: T1 }).duties).toEqual([]);
  });

  it('cannot be published twice', () => {
    const { book } = published();
    expect(() => book.publish({ userId: 1, at: T2 })).toThrow(PublishedRosterError);
  });

  it('has no draft to edit once published', () => {
    const { book } = published();
    expect(() => book.draft).toThrow(PublishedRosterError);
  });

  it('seals the draft object: a saved reference cannot edit it after publishing', () => {
    const draft = new DraftRoster(seats, initial);
    const book = new RosterBook(draft);
    book.publish({ userId: 1, at: T1 });
    expect(() => draft.assign(40, 3, allowAll)).toThrow(PublishedRosterError);
    expect(() => draft.unassign(10, 1)).toThrow(PublishedRosterError);
  });
});

describe('RosterBook: a published snapshot is read-only', () => {
  it('is deep frozen', () => {
    const { v1 } = published();
    expect(Object.isFrozen(v1)).toBe(true);
    expect(Object.isFrozen(v1.duties)).toBe(true);
    expect(Object.isFrozen(v1.duties[0])).toBe(true);
    expect(Object.isFrozen(v1.seats)).toBe(true);
    expect(Object.isFrozen(v1.seats[0])).toBe(true);
  });

  it('throws when someone tries to change it in place', () => {
    const { v1 } = published();
    expect(() => (v1.duties as unknown as Duty[]).push({ staffId: 99, sessionRoomId: 3 })).toThrow(TypeError);
    expect(() => ((v1.duties[0] as unknown) as { staffId: number }).staffId = 99).toThrow(TypeError);
    expect(() => ((v1 as unknown) as { version: number }).version = 7).toThrow(TypeError);
    expect(() => ((v1.seats[0] as unknown) as Seat).required = 9).toThrow(TypeError);
    expect(v1.duties).toEqual(initial);
  });

  it('does not change when the objects it was built from change afterwards', () => {
    const mine = seats.map((s) => ({ ...s }));
    const myDuties = initial.map((d) => ({ ...d }));
    const book = RosterBook.start(mine, myDuties);
    const v1 = book.publish({ userId: 1, at: T1 });
    mine[0].courseName = 'Edited later';
    myDuties[0].staffId = 999;
    expect(v1.seats[0].courseName).toBe('Course 1 (invented)');
    expect(v1.duties[0].staffId).toBe(10);
  });

  it('is a separate copy from the what-if: editing a copy of it does not touch it', () => {
    const { v1 } = published();
    const whatIf = DraftRoster.from(v1);
    whatIf.unassign(10, 1);
    expect(whatIf.duties).toHaveLength(2);
    expect(v1.duties).toEqual(initial);
  });
});

describe('RosterBook: revising a published roster makes a new version', () => {
  const rules = conflictRules(seats, [40]);

  it('keeps version 1 exactly as it was and publishes version 2', () => {
    const { book, v1 } = published();
    const before = JSON.parse(JSON.stringify(v1));
    const { snapshot: v2 } = book.revise({ userId: 2, at: T2 }, (d) => d.replace(2, 30, 50, rules));

    expect(v2.version).toBe(2);
    expect(v2.publishedBy).toBe(2);
    expect(v2.publishedAt).toBe(T2);
    expect(v2.duties).toContainEqual({ staffId: 50, sessionRoomId: 2 });
    expect(Object.isFrozen(v2)).toBe(true);
    expect(JSON.parse(JSON.stringify(v1))).toEqual(before);
    expect(Object.isFrozen(v1)).toBe(true);
    expect(book.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(book.latest).toBe(v2);
    expect(book.status).toBe('published');
  });

  it('numbers versions 1, 2, 3 in order, and each revision builds on the latest one', () => {
    const { book } = published();
    book.revise({ userId: 2, at: T2 }, (d) => d.replace(2, 30, 50, rules));
    book.revise({ userId: 2, at: T3 }, (d) => d.replace(2, 50, 60, rules));
    expect(book.versions.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(book.versions[2].duties).toContainEqual({ staffId: 60, sessionRoomId: 2 });
    expect(book.versions[1].duties).toContainEqual({ staffId: 50, sessionRoomId: 2 });
    expect(book.versions[0].duties).toContainEqual({ staffId: 30, sessionRoomId: 2 });
  });

  it('refuses a replacement that would introduce a conflict, and makes no version and no log entry', () => {
    const { book } = published();
    // 10 is on seat 1 (09:00 to 12:00). Seat 2 is 11:00 to 13:00, so they overlap.
    expect(() => book.revise({ userId: 2, at: T2 }, (d) => d.replace(2, 30, 10, rules))).toThrow(RosterRuleError);
    expect(() => book.revise({ userId: 2, at: T2 }, (d) => d.replace(2, 30, 40, rules))).toThrow('That person is unavailable.');
    expect(book.versions).toHaveLength(1);
    expect(book.changes).toHaveLength(1); // only the publish entry
  });

  it('is all or nothing: if a later step of the edit fails, the earlier steps are not kept', () => {
    const { book } = published();
    expect(() =>
      book.revise({ userId: 2, at: T2 }, (d) => {
        d.replace(2, 30, 50, rules); // fine
        d.replace(2, 50, 40, rules); // refused: 40 is unavailable
      }),
    ).toThrow(RosterRuleError);
    expect(book.versions).toHaveLength(1);
    expect(book.latest!.duties).toContainEqual({ staffId: 30, sessionRoomId: 2 });
  });

  it('refuses a revision that changes nothing', () => {
    const { book } = published();
    expect(() => book.revise({ userId: 2, at: T2 }, () => {})).toThrow('Nothing was changed.');
    expect(book.versions).toHaveLength(1);
  });

  it('cannot revise a draft: it is edited directly', () => {
    const book = RosterBook.start(seats);
    expect(() => book.revise({ userId: 1, at: T1 }, (d) => d.assign(10, 1, allowAll))).toThrow(RosterEditError);
  });

  it('seals the working copy so it cannot be edited after the new version is out', () => {
    const { book } = published();
    let leaked: DraftRoster | undefined;
    book.revise({ userId: 2, at: T2 }, (d) => {
      leaked = d;
      d.replace(2, 30, 50, rules);
    });
    expect(() => leaked!.assign(60, 3, allowAll)).toThrow(PublishedRosterError);
  });

  it('reports who is affected, so they can be notified', () => {
    const { book } = published();
    const { changes } = book.revise({ userId: 2, at: T2 }, (d) => d.replace(2, 30, 50, rules));
    expect(changes.map((c) => c.staffId)).toEqual([30, 50]);
    expect(changes[0].removed.map((s) => s.sessionRoomId)).toEqual([2]);
    expect(changes[1].added.map((s) => s.sessionRoomId)).toEqual([2]);
  });
});

describe('RosterBook: change log', () => {
  const rules = conflictRules(seats);

  it('records who, when, which version and what, for the publish and every later change', () => {
    const { book } = published();
    book.revise({ userId: 2, at: T2 }, (d) => d.replace(2, 30, 50, rules));
    book.revise({ userId: 3, at: T3 }, (d) => {
      d.unassign(20, 1);
      d.assign(60, 3, rules);
    });
    expect(book.changes).toEqual([
      { version: 1, userId: 1, at: T1, op: { kind: 'publish' } },
      { version: 2, userId: 2, at: T2, op: { kind: 'replace', sessionRoomId: 2, fromStaffId: 30, toStaffId: 50 } },
      { version: 3, userId: 3, at: T3, op: { kind: 'unassign', sessionRoomId: 1, staffId: 20 } },
      { version: 3, userId: 3, at: T3, op: { kind: 'assign', sessionRoomId: 3, staffId: 60 } },
    ]);
  });

  it('cannot be rewritten: entries are frozen, and the list handed out is a copy', () => {
    const { book } = published();
    const log = book.changes;
    expect(Object.isFrozen(log[0])).toBe(true);
    expect(() => ((log[0] as unknown) as { userId: number }).userId = 99).toThrow(TypeError);
    (log as unknown as unknown[]).length = 0;
    expect(book.changes).toHaveLength(1);
  });

  it('has no entries for an edit that was refused', () => {
    const { book } = published();
    expect(() => book.revise({ userId: 2, at: T2 }, (d) => d.assign(60, 3, denyAll('No.')))).toThrow(RosterRuleError);
    expect(book.changes).toHaveLength(1);
  });
});
