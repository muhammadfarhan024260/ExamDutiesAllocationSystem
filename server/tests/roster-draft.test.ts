import { DraftRoster, PublishedRosterError, RosterEditError, RosterRuleError, type RuleChecker } from '../src/roster';
import { allowAll, conflictRules, denyAll, seat } from './roster-helpers';

// Seat 1: 09:00 to 12:00 needs 2. Seat 2: 11:00 to 13:00 needs 1 (overlaps seat 1). Seat 3: 14:00 to 16:00 needs 1.
const seats = [seat(1, '09:00', '12:00', 2), seat(2, '11:00', '13:00', 1), seat(3, '14:00', '16:00', 1)];

describe('DraftRoster: building', () => {
  it('starts empty with every seat vacant', () => {
    const d = new DraftRoster(seats);
    expect(d.duties).toEqual([]);
    expect(d.vacancies()).toEqual([
      { sessionRoomId: 1, missing: 2 },
      { sessionRoomId: 2, missing: 1 },
      { sessionRoomId: 3, missing: 1 },
    ]);
    expect(d.isComplete()).toBe(false);
  });

  it('rejects a duplicate seat, a duty on an unknown seat and an over-full seat', () => {
    expect(() => new DraftRoster([seats[0], seats[0]])).toThrow(RosterEditError);
    expect(() => new DraftRoster(seats, [{ staffId: 1, sessionRoomId: 99 }])).toThrow(RosterEditError);
    expect(
      () => new DraftRoster([seat(1, '09:00', '10:00', 1)], [{ staffId: 1, sessionRoomId: 1 }, { staffId: 2, sessionRoomId: 1 }]),
    ).toThrow('This room already has all its invigilators.');
  });

  it('rejects a seat that needs no invigilators', () => {
    expect(() => new DraftRoster([seat(1, '09:00', '10:00', 0)])).toThrow(RosterEditError);
  });

  it('is complete when every seat has the people it needs (boundary: exactly required)', () => {
    const d = new DraftRoster([seat(1, '09:00', '10:00', 1)]);
    d.assign(5, 1, allowAll);
    expect(d.vacancies()).toEqual([]);
    expect(d.isComplete()).toBe(true);
  });
});

describe('DraftRoster: assign and unassign', () => {
  it('adds a person who passes the rules', () => {
    const d = new DraftRoster(seats);
    d.assign(10, 1, allowAll);
    expect(d.duties).toEqual([{ staffId: 10, sessionRoomId: 1 }]);
    expect(d.vacancies()[0]).toEqual({ sessionRoomId: 1, missing: 1 });
  });

  it('refuses a person the rules refuse, gives the reason, and changes nothing', () => {
    const d = new DraftRoster(seats);
    expect.assertions(4);
    try {
      d.assign(10, 1, denyAll('Maximum duties reached.'));
    } catch (e) {
      expect(e).toBeInstanceOf(RosterRuleError);
      expect((e as RosterRuleError).reasons).toEqual(['Maximum duties reached.']);
      expect((e as Error).message).toBe('Maximum duties reached.');
    }
    expect(d.duties).toEqual([]);
  });

  it('refuses the same person twice on one seat, an unknown seat, and a seat that is full', () => {
    const d = new DraftRoster(seats);
    d.assign(10, 1, allowAll);
    expect(() => d.assign(10, 1, allowAll)).toThrow('That person is already on this duty.');
    expect(() => d.assign(11, 99, allowAll)).toThrow('That room and exam are not in this roster.');
    d.assign(11, 1, allowAll);
    expect(() => d.assign(12, 1, allowAll)).toThrow('This room already has all its invigilators.');
  });

  it('does not ask the rules at all when the request is malformed', () => {
    const rules: RuleChecker = { check: jest.fn(() => ({ allowed: true as const })) };
    const d = new DraftRoster(seats);
    expect(() => d.assign(1, 99, rules)).toThrow(RosterEditError);
    expect(rules.check).not.toHaveBeenCalled();
  });

  it('removes a person, and refuses to remove someone who is not on the duty', () => {
    const d = new DraftRoster(seats, [{ staffId: 10, sessionRoomId: 1 }]);
    d.unassign(10, 1);
    expect(d.duties).toEqual([]);
    expect(() => d.unassign(10, 1)).toThrow('That person is not on this duty.');
    expect(() => d.unassign(10, 99)).toThrow(RosterEditError);
  });
});

describe('DraftRoster: replace', () => {
  const rules = conflictRules(seats, [40]);

  function base() {
    // 10 and 20 on seat 1 (09:00 to 12:00), 30 on seat 2 (11:00 to 13:00).
    return new DraftRoster(seats, [
      { staffId: 10, sessionRoomId: 1 },
      { staffId: 20, sessionRoomId: 1 },
      { staffId: 30, sessionRoomId: 2 },
    ]);
  }

  it('swaps in a person who passes the rules and keeps the seat count', () => {
    const d = base();
    d.replace(2, 30, 50, rules);
    expect(d.duties).toContainEqual({ staffId: 50, sessionRoomId: 2 });
    expect(d.duties).not.toContainEqual({ staffId: 30, sessionRoomId: 2 });
    expect(d.duties).toHaveLength(3);
  });

  it('refuses a replacement who would clash in time, says why, and keeps the original person', () => {
    const d = base();
    // 10 is on seat 1 (09:00 to 12:00); seat 2 runs 11:00 to 13:00, so the intervals partly overlap.
    expect.assertions(3);
    try {
      d.replace(2, 30, 10, rules);
    } catch (e) {
      expect((e as RosterRuleError).reasons).toEqual(['That person is already on duty at that time.']);
    }
    expect(d.duties).toContainEqual({ staffId: 30, sessionRoomId: 2 });
    expect(d.changes).toEqual([]);
  });

  it('refuses an unavailable replacement', () => {
    const d = base();
    expect(() => d.replace(2, 30, 40, rules)).toThrow('That person is unavailable.');
  });

  it('checks the new person against the roster without the person who is leaving', () => {
    const check = jest.fn(() => ({ allowed: true as const }));
    const d = base();
    d.replace(2, 30, 50, { check });
    expect(check).toHaveBeenCalledWith(50, 2, [
      { staffId: 10, sessionRoomId: 1 },
      { staffId: 20, sessionRoomId: 1 },
    ]);
  });

  it('refuses nonsense: same person, someone not on the duty, someone already on it, unknown seat', () => {
    const d = base();
    expect(() => d.replace(2, 30, 30, allowAll)).toThrow('Choose a different person.');
    expect(() => d.replace(2, 99, 50, allowAll)).toThrow('That person is not on this duty.');
    expect(() => d.replace(1, 10, 20, allowAll)).toThrow('That person is already on this duty.');
    expect(() => d.replace(99, 30, 50, allowAll)).toThrow(RosterEditError);
  });
});

describe('DraftRoster: change history, copies and sealing', () => {
  it('records each successful change, and nothing for a refused one', () => {
    const d = new DraftRoster(seats);
    d.assign(10, 1, allowAll);
    expect(() => d.assign(11, 1, denyAll('No.'))).toThrow();
    d.replace(1, 10, 11, allowAll);
    d.unassign(11, 1);
    expect(d.changes).toEqual([
      { kind: 'assign', sessionRoomId: 1, staffId: 10 },
      { kind: 'replace', sessionRoomId: 1, fromStaffId: 10, toStaffId: 11 },
      { kind: 'unassign', sessionRoomId: 1, staffId: 11 },
    ]);
  });

  it('clone is a deep copy: editing the copy leaves the draft alone (what-if)', () => {
    const d = new DraftRoster(seats, [{ staffId: 10, sessionRoomId: 1 }]);
    const copy = d.clone();
    copy.unassign(10, 1);
    copy.assign(99, 3, allowAll);
    expect(d.duties).toEqual([{ staffId: 10, sessionRoomId: 1 }]);
    expect(d.changes).toEqual([]);
    expect(copy.changes).toHaveLength(2);
  });

  it('hands out copies, so changing what you were given does not change the draft', () => {
    const d = new DraftRoster(seats, [{ staffId: 10, sessionRoomId: 1 }]);
    d.duties[0].staffId = 77;
    d.seats[0].required = 9;
    expect(d.duties[0].staffId).toBe(10);
    expect(d.seats[0].required).toBe(2);
  });

  it('refuses every edit once sealed', () => {
    const d = new DraftRoster(seats, [{ staffId: 10, sessionRoomId: 1 }]);
    d.seal();
    expect(() => d.assign(11, 1, allowAll)).toThrow(PublishedRosterError);
    expect(() => d.unassign(10, 1)).toThrow(PublishedRosterError);
    expect(() => d.replace(1, 10, 11, allowAll)).toThrow(PublishedRosterError);
  });
});
