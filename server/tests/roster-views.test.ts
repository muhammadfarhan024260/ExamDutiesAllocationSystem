import {
  DraftRoster,
  PublishedRosterError,
  byDate,
  byRoom,
  byStaff,
  csvCell,
  hoursOf,
  publishDraft,
  reviseFrom,
  rosterCsv,
  type RosterData,
} from '../src/roster';
import { allowAll, at, seat } from './roster-helpers';

// Seat 1: 09:00 to 12:00 (3 h) needs 2. Seat 2: 11:00 to 13:00 (2 h) needs 1. Seat 3: 14:00 to 16:00 (2 h) needs 1.
const seats = [seat(3, '14:00', '16:00', 1), seat(1, '09:00', '12:00', 2), seat(2, '11:00', '13:00', 1)];
const names = new Map([
  [10, 'Ayesha'],
  [20, 'Bilal'],
  [30, 'Chand'],
]);
const data: RosterData = {
  seats,
  duties: [
    { staffId: 20, sessionRoomId: 1 },
    { staffId: 10, sessionRoomId: 1 },
    { staffId: 10, sessionRoomId: 3 },
    // seat 2 has nobody: a vacancy
  ],
};

describe('hoursOf', () => {
  it('is the length of the exam in hours, to two decimals', () => {
    expect(hoursOf(seats[1])).toBe(3);
    expect(hoursOf({ startsAt: at('09:00'), endsAt: at('11:30') })).toBe(2.5);
    expect(hoursOf({ startsAt: at('09:00'), endsAt: at('09:20') })).toBe(0.33);
  });
});

describe('byStaff', () => {
  it('gives each person a duty count and total hours, sorted by name, with duties in time order', () => {
    const out = byStaff(data, names);
    expect(out.map((p) => [p.name, p.duties, p.hours])).toEqual([
      ['Ayesha', 2, 5],
      ['Bilal', 1, 3],
    ]);
    expect(out[0].items.map((i) => [i.sessionRoomId, i.date, i.start, i.end])).toEqual([
      [1, '2026-12-14', '09:00', '12:00'],
      [3, '2026-12-14', '14:00', '16:00'],
    ]);
  });

  it('does not list people with no duty, and copes with an unknown person', () => {
    expect(byStaff({ seats, duties: [] }, names)).toEqual([]);
    expect(byStaff({ seats, duties: [{ staffId: 99, sessionRoomId: 1 }] }, names)[0].name).toBe('Staff 99');
  });

  it('ignores a duty on a seat that is not in the roster', () => {
    expect(byStaff({ seats, duties: [{ staffId: 10, sessionRoomId: 77 }] }, names)).toEqual([]);
  });
});

describe('byDate and byRoom', () => {
  it('groups by date in time order and shows who is on each duty and what is missing', () => {
    const [day] = byDate(data, names);
    expect(byDate(data, names)).toHaveLength(1);
    expect(day.date).toBe('2026-12-14');
    expect(day.seats.map((s) => s.sessionRoomId)).toEqual([1, 2, 3]);
    expect(day.seats[0].staff.map((p) => p.name)).toEqual(['Ayesha', 'Bilal']);
    expect(day.seats[0].missing).toBe(0);
    expect(day.seats[1]).toMatchObject({ staff: [], missing: 1 }); // the vacancy stays visible
  });

  it('groups by room', () => {
    expect(byRoom(data, names).map((r) => [r.roomName, r.seats.length])).toEqual([
      ['Room 1', 1],
      ['Room 2', 1],
      ['Room 3', 1],
    ]);
  });

  it('never reports a negative number of missing people', () => {
    const over = byDate({ seats: [seat(1, '09:00', '10:00', 1)], duties: [{ staffId: 10, sessionRoomId: 1 }, { staffId: 20, sessionRoomId: 1 }] }, names);
    expect(over[0].seats[0].missing).toBe(0);
  });
});

describe('CSV', () => {
  it('quotes what must be quoted', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(2.5)).toBe('2.5');
  });

  it('defuses a cell a spreadsheet would run as a formula', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+cmd')).toBe("'+cmd");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('writes a header, a row for each person on each duty, and a VACANT row for each missing person', () => {
    const lines = rosterCsv(data, names).split('\r\n');
    expect(lines[0]).toBe('Date,Start,End,Course code,Course,Room,Invigilator,Hours');
    expect(lines).toContain('2026-12-14,09:00,12:00,XXX-001,Course 1 (invented),Room 1,Ayesha,3');
    expect(lines).toContain('2026-12-14,09:00,12:00,XXX-001,Course 1 (invented),Room 1,Bilal,3');
    expect(lines).toContain('2026-12-14,11:00,13:00,XXX-002,Course 2 (invented),Room 2,VACANT,2');
    expect(lines.filter((l) => l.endsWith(',VACANT,2'))).toHaveLength(1);
    expect(lines).toHaveLength(1 + 3 + 1 + 1); // header, three duties, one vacancy, and the empty piece after the last line break
  });

  it('defuses a person name that looks like a formula', () => {
    const csv = rosterCsv({ seats: [seats[1]], duties: [{ staffId: 5, sessionRoomId: 1 }] }, new Map([[5, '=HYPERLINK("x")']]));
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('publishDraft and reviseFrom', () => {
  const actor = { userId: 1, at: '2026-12-10T10:00:00+05:00' };

  it('publishDraft makes a frozen version 1, seals the draft and logs the publish', () => {
    const draft = new DraftRoster(seats, data.duties);
    const { snapshot, entries } = publishDraft(draft, actor);
    expect(snapshot.version).toBe(1);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(entries).toEqual([{ version: 1, userId: 1, at: actor.at, op: { kind: 'publish' } }]);
    expect(draft.isSealed).toBe(true);
  });

  it('publishDraft refuses a draft that was already published', () => {
    const draft = new DraftRoster(seats);
    publishDraft(draft, actor);
    expect(() => publishDraft(draft, actor)).toThrow(PublishedRosterError);
  });

  it('reviseFrom returns the next version, its log lines and who to tell, and leaves the old version alone', () => {
    const { snapshot: v1 } = publishDraft(new DraftRoster(seats, data.duties), actor);
    const rev = reviseFrom(v1, { userId: 2, at: '2026-12-11T09:00:00+05:00' }, (d) => d.replace(1, 20, 30, allowAll));
    expect(rev.snapshot.version).toBe(2);
    expect(rev.entries.map((e) => e.op.kind)).toEqual(['replace']);
    expect(rev.changes.map((c) => c.staffId)).toEqual([20, 30]);
    expect(v1.duties).toContainEqual({ staffId: 20, sessionRoomId: 1 });
    expect(Object.isFrozen(rev.snapshot)).toBe(true);
  });
});
