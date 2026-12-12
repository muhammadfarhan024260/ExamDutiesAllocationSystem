import { createRuleCheckerFromStaff } from '../src/allocation/rules';
import type { AllocationInput, AllocationStaff } from '../src/allocation/types';
import { rankReplacements } from '../src/allocation/replacement';
import type { Duty, Seat } from '../src/roster';
import { localToIso } from '../src/time';

function seat(sessionRoomId: number, start: string, end: string, required = 1): Seat {
  return {
    sessionRoomId,
    sessionId: sessionRoomId,
    courseName: `Course ${sessionRoomId}`,
    courseCode: null,
    roomName: `Room ${sessionRoomId}`,
    startsAt: localToIso('2026-12-14', start),
    endsAt: localToIso('2026-12-14', end),
    required,
  };
}

function staff(
  staffId: number,
  options: Partial<Omit<AllocationStaff, 'staffId' | 'name'>> = {},
): AllocationStaff {
  return {
    staffId,
    name: `Staff ${staffId}`,
    active: true,
    unavailability: [],
    maxDuties: 10,
    maxHours: null,
    ...options,
  };
}

function allocationInput(
  seats: readonly Seat[],
  people: readonly AllocationStaff[],
  existingDuties: readonly Duty[],
): AllocationInput {
  return {
    seats,
    staff: people,
    existingDuties,
    rules: createRuleCheckerFromStaff(people, seats),
  };
}

const target = { sessionRoomId: 1, leavingStaffId: 1 };

describe('rankReplacements', () => {
  it('ranks a valid candidate and reports projected workload', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [staff(1), staff(2)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );

    expect(rankReplacements(input, target)).toEqual({
      eligible: [{
        rank: 1,
        staffId: 2,
        name: 'Staff 2',
        currentDutyCount: 0,
        currentHours: 0,
        projectedDutyCount: 1,
        projectedHours: 1,
        projectedWorkloadSpread: 1,
      }],
      rejected: [],
      message: null,
    });
  });

  it('rejects a candidate with a partially overlapping duty and gives a readable reason', () => {
    const input = allocationInput(
      [seat(1, '09:00', '10:00'), seat(2, '09:30', '10:30')],
      [staff(1), staff(2)],
      [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 2, sessionRoomId: 2 },
      ],
    );
    const result = rankReplacements(input, target);

    expect(result.eligible).toEqual([]);
    expect(result.rejected).toEqual([{
      staffId: 2,
      name: 'Staff 2',
      reasons: ['Staff 2 is already on duty for Course 2, Room 2, 09:30 to 10:30, at the same time.'],
    }]);
  });

  it('rejects unavailable, switched-off, max-duty, and over-max-hours candidates', () => {
    const input = allocationInput(
      [
        seat(1, '10:00', '11:00'),
        seat(2, '08:00', '09:00'),
        seat(3, '09:00', '10:00'),
      ],
      [
        staff(1),
        staff(2, {
          unavailability: [{ startsAt: localToIso('2026-12-14', '10:00'), endsAt: localToIso('2026-12-14', '11:00') }],
        }),
        staff(3, { active: false }),
        staff(4, { maxDuties: 1 }),
        staff(5, { maxHours: 1 }),
      ],
      [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 4, sessionRoomId: 2 },
        { staffId: 5, sessionRoomId: 3 },
      ],
    );
    const result = rankReplacements(input, target);
    const reasons = new Map(result.rejected.map((candidate) => [candidate.staffId, candidate.reasons.join(' ')]));

    expect(reasons.get(2)).toContain('unavailable');
    expect(reasons.get(3)).toContain('switched off');
    expect(reasons.get(4)).toContain('maximum of 1 duties');
    expect(reasons.get(5)).toContain('maximum of 1 hours');
  });

  it('allows a candidate who reaches both duty and hour limits exactly', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [staff(1), staff(2, { maxDuties: 1, maxHours: 1 })],
      [{ staffId: 1, sessionRoomId: 1 }],
    );

    expect(rankReplacements(input, target).eligible[0]).toMatchObject({
      staffId: 2,
      projectedDutyCount: 1,
      projectedHours: 1,
    });
  });

  it('rejects a candidate who is already assigned to the same seat', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00', 2)],
      [staff(1), staff(2)],
      [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 2, sessionRoomId: 1 },
      ],
    );
    const result = rankReplacements(input, target);

    expect(result.eligible).toEqual([]);
    expect(result.rejected[0].reasons.join(' ')).toContain('already assigned');
  });

  it('excludes the leaving person from both eligible and rejected lists', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [staff(1), staff(2)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = rankReplacements(input, target);

    expect(result.eligible.some((candidate) => candidate.staffId === 1)).toBe(false);
    expect(result.rejected.some((candidate) => candidate.staffId === 1)).toBe(false);
  });

  it('ranks by hours, then duty count, projected spread, and staff ID', () => {
    const seats = [
      seat(1, '10:00', '11:00'),
      seat(20, '08:00', '10:00'),
      seat(30, '08:00', '08:30'),
      seat(31, '08:30', '09:00'),
      seat(40, '08:00', '08:30'),
      seat(41, '08:30', '09:00'),
      seat(50, '08:00', '08:15'),
      seat(51, '08:15', '08:30'),
      seat(52, '08:30', '09:00'),
    ];
    const people = [staff(1), staff(2), staff(3), staff(4), staff(5)];
    const duties: Duty[] = [
      { staffId: 1, sessionRoomId: 1 },
      { staffId: 2, sessionRoomId: 20 },
      { staffId: 3, sessionRoomId: 30 },
      { staffId: 3, sessionRoomId: 31 },
      { staffId: 4, sessionRoomId: 40 },
      { staffId: 4, sessionRoomId: 41 },
      { staffId: 5, sessionRoomId: 50 },
      { staffId: 5, sessionRoomId: 51 },
      { staffId: 5, sessionRoomId: 52 },
    ];
    const result = rankReplacements(allocationInput(seats, people, duties), target);

    expect(result.eligible.map((candidate) => candidate.staffId)).toEqual([3, 4, 5, 2]);
    expect(result.eligible[0].currentHours).toBe(1);
    expect(result.eligible[0].currentDutyCount).toBe(2);
    expect(result.eligible[0].projectedWorkloadSpread).toBe(result.eligible[1].projectedWorkloadSpread);
    expect(result.eligible[0].rank).toBe(1);
    expect(result.eligible[1].rank).toBe(2);
  });

  it('returns identical rankings for the same input', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [staff(1), staff(2), staff(3)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );

    expect(rankReplacements(input, target)).toEqual(rankReplacements(input, target));
  });

  it('does not mutate the input arrays or staff objects', () => {
    const people = [staff(1), staff(2)];
    const seats = [seat(1, '10:00', '11:00')];
    const duties = [{ staffId: 1, sessionRoomId: 1 }];
    const input = allocationInput(seats, people, duties);
    const before = {
      people: people.map((person) => ({ ...person, unavailability: [...person.unavailability] })),
      seats: seats.map((item) => ({ ...item })),
      duties: duties.map((duty) => ({ ...duty })),
    };

    rankReplacements(input, target);

    expect(people).toEqual(before.people);
    expect(seats).toEqual(before.seats);
    expect(duties).toEqual(before.duties);
  });

  it('throws clear errors for an unknown seat or a leaver without that duty', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [staff(1), staff(2)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );

    expect(() => rankReplacements(input, { sessionRoomId: 99, leavingStaffId: 1 }))
      .toThrow('Seat 99 is not in this roster.');
    expect(() => rankReplacements(input, { sessionRoomId: 1, leavingStaffId: 2 }))
      .toThrow('Staff member 2 does not have a duty on seat 1.');
  });

  it('returns the no-candidate message and all rejected candidates', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [staff(1), staff(3, { maxDuties: 0 }), staff(2, { active: false })],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = rankReplacements(input, target);

    expect(result.eligible).toEqual([]);
    expect(result.message).toBe('No eligible replacement found');
    expect(result.rejected.map((candidate) => candidate.staffId)).toEqual([2, 3]);
  });

  it('does not crash with an empty staff list', () => {
    const input = allocationInput(
      [seat(1, '10:00', '11:00')],
      [],
      [{ staffId: 1, sessionRoomId: 1 }],
    );

    expect(rankReplacements(input, target)).toMatchObject({
      eligible: [],
      rejected: [],
      message: 'No eligible replacement found',
    });
  });
});
