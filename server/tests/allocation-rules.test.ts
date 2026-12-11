import type { Queryable } from '../src/db';
import { ruleChecker } from '../src/allocation/rules';
import type { Duty, Seat } from '../src/roster';
import { localToIso } from '../src/time';

const seat = (sessionRoomId: number, start: string, end: string, required = 2): Seat => ({
  sessionRoomId,
  sessionId: sessionRoomId,
  courseName: `Course ${sessionRoomId}`,
  courseCode: null,
  roomName: `Room ${sessionRoomId}`,
  startsAt: localToIso('2026-12-14', start),
  endsAt: localToIso('2026-12-14', end),
  required,
});

function mockDb(over: Partial<{
  active: boolean;
  maxDuties: number;
  maxHours: number | null;
  staffIds: number[];
  unavailable: { staff_id: number; starts_at: string; ends_at: string }[];
}> = {}) {
  const q: Queryable = {
    async all<T>(sql: string): Promise<T[]> {
      if (sql.includes('FROM staff_unavailability')) {
        return (over.unavailable ?? []) as T[];
      }
      if (sql.includes('FROM staff')) {
        return (over.staffIds ?? [1]).map((id) => ({
          id,
          full_name: `Staff ${id}`,
          max_duties: over.maxDuties ?? 4,
          max_hours: over.maxHours === undefined ? null : over.maxHours,
          active: over.active ?? true,
        })) as T[];
      }
      return [];
    },
    async get() { return undefined; },
    async run() { return 0; },
    async exec() {},
  };
  return q;
}

describe('permanent allocation rule checker', () => {
  it('allows intervals touching exactly', async () => {
    const first = seat(1, '09:00', '12:00');
    const second = seat(2, '12:00', '13:00');
    const rules = await ruleChecker(mockDb(), [first, second]);
    expect(rules.check(1, 2, [{ staffId: 1, sessionRoomId: 1 }])).toEqual({ allowed: true });
  });

  it('rejects partially overlapping intervals', async () => {
    const first = seat(1, '09:00', '12:00');
    const second = seat(2, '11:30', '13:00');
    const rules = await ruleChecker(mockDb(), [first, second]);
    const result = rules.check(1, 2, [{ staffId: 1, sessionRoomId: 1 }]);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reasons.join(' ')).toContain('at the same time');
  });

  it('rejects unavailable staff', async () => {
    const target = seat(1, '09:00', '12:00');
    const rules = await ruleChecker(mockDb({
      unavailable: [{
        staff_id: 1,
        starts_at: localToIso('2026-12-14', '10:00'),
        ends_at: localToIso('2026-12-14', '11:00'),
      }],
    }), [target]);
    const result = rules.check(1, 1, []);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reasons.length).toBeGreaterThan(0);
      expect(result.reasons.join(' ')).toContain('unavailable');
    }
  });

  it('rejects switched-off staff', async () => {
    const target = seat(1, '09:00', '12:00');
    const rules = await ruleChecker(mockDb({ active: false }), [target]);
    const result = rules.check(1, 1, []);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reasons.join(' ')).toContain('switched off');
  });

  it('allows reaching the duty limit exactly and rejects one more duty', async () => {
    const target = seat(1, '09:00', '10:00');
    const duties: Duty[] = [
      { staffId: 1, sessionRoomId: 2 },
      { staffId: 1, sessionRoomId: 3 },
    ];
    const seats = [target, seat(2, '13:00', '14:00'), seat(3, '14:00', '15:00')];
    const rules = await ruleChecker(mockDb({ maxDuties: 3 }), seats);
    expect(rules.check(1, 1, duties).allowed).toBe(true);

    const rulesAtLimit = await ruleChecker(mockDb({ maxDuties: 2 }), seats);
    expect(rulesAtLimit.check(1, 1, duties).allowed).toBe(false);
  });

  it('allows reaching the hours limit exactly and rejects one hour over', async () => {
    const target = seat(1, '09:00', '10:00');
    const existing = seat(2, '11:00', '12:00');
    const duties: Duty[] = [{ staffId: 1, sessionRoomId: 2 }];
    const rules = await ruleChecker(mockDb({ maxHours: 2 }), [target, existing]);
    expect(rules.check(1, 1, duties).allowed).toBe(true);

    const rulesOver = await ruleChecker(mockDb({ maxHours: 1 }), [target, existing]);
    expect(rulesOver.check(1, 1, duties).allowed).toBe(false);
  });

  it('rejects an unknown staff ID and an unknown seat ID', async () => {
    const target = seat(1, '09:00', '10:00');
    const rules = await ruleChecker(mockDb(), [target]);
    expect(rules.check(99, 1, []).allowed).toBe(false);
    expect(rules.check(1, 99, []).allowed).toBe(false);
  });

  it('rejects assigning the same person to the same seat twice', async () => {
    const target = seat(1, '09:00', '10:00');
    const rules = await ruleChecker(mockDb(), [target]);
    const result = rules.check(1, 1, [{ staffId: 1, sessionRoomId: 1 }]);
    expect(result.allowed).toBe(false);
  });

  it('rejects a seat after its invigilator capacity is filled', async () => {
    const target = seat(1, '09:00', '10:00', 2);
    const rules = await ruleChecker(mockDb({ staffIds: [1, 2, 3] }), [target]);
    const duties: Duty[] = [
      { staffId: 1, sessionRoomId: 1 },
      { staffId: 2, sessionRoomId: 1 },
    ];
    expect(rules.check(3, 1, duties).allowed).toBe(false);
  });

  it('returns a non-empty plain string for every rejection reason', async () => {
    const target = seat(1, '09:00', '10:00');
    const existing = seat(2, '11:00', '12:00');
    const overlapping = seat(3, '09:30', '10:30');
    const rules = await ruleChecker(mockDb({
      active: false,
      maxDuties: 0,
      maxHours: 0,
      unavailable: [{
        staff_id: 1,
        starts_at: localToIso('2026-12-14', '09:15'),
        ends_at: localToIso('2026-12-14', '09:30'),
      }],
    }), [target, existing, overlapping]);

    const rejected = [
      rules.check(1, 1, [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 2, sessionRoomId: 1 },
        { staffId: 1, sessionRoomId: 2 },
        { staffId: 1, sessionRoomId: 3 },
      ]),
      rules.check(99, 1, []),
      rules.check(1, 99, []),
    ];
    const reasons = rejected.flatMap((result) => result.allowed ? [] : result.reasons);

    expect(reasons.length).toBeGreaterThan(0);
    for (const reason of reasons) {
      expect(typeof reason).toBe('string');
      expect(reason.trim().length).toBeGreaterThan(0);
    }
  });
});
