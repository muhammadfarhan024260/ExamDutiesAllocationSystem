import type { Duty, RuleChecker, Seat } from '../src/roster';
import { localToIso } from '../src/time';
import { LeastDutiesFirstStrategy } from '../src/allocation/least-duties-first';
import type { AllocationInput, AllocationStaff } from '../src/allocation/types';

const seat = (sessionRoomId: number, start: string, end: string, required = 1): Seat => ({
  sessionRoomId,
  sessionId: sessionRoomId,
  courseName: `Course ${sessionRoomId}`,
  courseCode: null,
  roomName: `Room ${sessionRoomId}`,
  startsAt: localToIso('2026-12-14', start),
  endsAt: localToIso('2026-12-14', end),
  required,
});

const staff = (staffId: number): AllocationStaff => ({
  staffId,
  name: `Staff ${staffId}`,
  active: true,
  unavailability: [],
  maxDuties: 10,
  maxHours: null,
});

const allowUnlessAlreadyOnSeat: RuleChecker = {
  check(staffId, sessionRoomId, duties) {
    return duties.some((duty) => duty.staffId === staffId && duty.sessionRoomId === sessionRoomId)
      ? { allowed: false, reasons: ['Already assigned to this seat.'] }
      : { allowed: true };
  },
};

function input(overrides: Partial<AllocationInput> = {}): AllocationInput {
  return {
    seats: [],
    staff: [],
    existingDuties: [],
    rules: allowUnlessAlreadyOnSeat,
    ...overrides,
  };
}

describe('LeastDutiesFirstStrategy', () => {
  const strategy = new LeastDutiesFirstStrategy();

  it('fills every seat when there is enough staff', () => {
    const result = strategy.allocate(input({
      seats: [seat(1, '09:00', '10:00'), seat(2, '10:00', '11:00')],
      staff: [staff(1), staff(2)],
    }));

    expect(result.duties).toHaveLength(2);
    expect(result.vacancies).toEqual([]);
  });

  it('chooses fewer total duties before lower hours', () => {
    const result = strategy.allocate(input({
      seats: [
        seat(1, '14:00', '15:00'),
        seat(10, '08:00', '12:00'),
        seat(11, '08:00', '09:00'),
        seat(12, '09:00', '10:00'),
      ],
      staff: [staff(1), staff(2)],
      existingDuties: [
        { staffId: 1, sessionRoomId: 10 },
        { staffId: 2, sessionRoomId: 11 },
        { staffId: 2, sessionRoomId: 12 },
      ],
    }));

    expect(result.duties).toEqual([{ staffId: 1, sessionRoomId: 1 }]);
  });

  it('includes existing duties in the total duty count', () => {
    const result = strategy.allocate(input({
      seats: [seat(1, '10:00', '11:00'), seat(2, '08:00', '09:00')],
      staff: [staff(1), staff(2)],
      existingDuties: [{ staffId: 1, sessionRoomId: 2 }],
    }));

    expect(result.duties).toEqual([{ staffId: 2, sessionRoomId: 1 }]);
  });

  it('uses assigned hours to break equal duty-count ties', () => {
    const result = strategy.allocate(input({
      seats: [
        seat(1, '12:00', '13:00'),
        seat(2, '08:00', '10:00'),
        seat(3, '10:00', '11:00'),
      ],
      staff: [staff(1), staff(2)],
      existingDuties: [
        { staffId: 1, sessionRoomId: 2 },
        { staffId: 2, sessionRoomId: 3 },
      ],
    }));

    expect(result.duties).toEqual([{ staffId: 2, sessionRoomId: 1 }]);
  });

  it('returns identical output for the same input', () => {
    const allocationInput = input({
      seats: [seat(2, '10:00', '11:00'), seat(1, '09:00', '10:00')],
      staff: [staff(2), staff(1)],
    });

    expect(strategy.allocate(allocationInput)).toEqual(strategy.allocate(allocationInput));
  });

  it('returns a vacancy with a reason when the checker rejects everyone', () => {
    const rules: RuleChecker = { check: () => ({ allowed: false, reasons: ['Not eligible for this duty.'] }) };
    const result = strategy.allocate(input({ seats: [seat(1, '09:00', '10:00')], staff: [staff(1)], rules }));

    expect(result.vacancies).toEqual([{
      sessionRoomId: 1,
      missing: 1,
      reasons: ['Staff 1: Not eligible for this duty.'],
    }]);
  });

  it('reports the required reason when the staff list is empty', () => {
    const result = strategy.allocate(input({ seats: [seat(1, '09:00', '10:00')] }));

    expect(result.vacancies).toEqual([{
      sessionRoomId: 1,
      missing: 1,
      reasons: ['No staff available to assign'],
    }]);
  });

  it('assigns one of two required invigilators and reports one missing', () => {
    const result = strategy.allocate(input({
      seats: [seat(1, '09:00', '10:00', 2)],
      staff: [staff(1)],
    }));

    expect(result.duties).toEqual([{ staffId: 1, sessionRoomId: 1 }]);
    expect(result.vacancies).toEqual([{
      sessionRoomId: 1,
      missing: 1,
      reasons: ['Staff 1: Already assigned to this seat.'],
    }]);
  });

  it('does not mutate the input arrays', () => {
    const allocationInput = input({
      seats: [seat(2, '10:00', '11:00'), seat(1, '09:00', '10:00')],
      staff: [staff(2), staff(1)],
      existingDuties: [{ staffId: 1, sessionRoomId: 2 }],
    });
    const seatsBefore = allocationInput.seats.map((item) => ({ ...item }));
    const staffBefore = allocationInput.staff.map((item) => ({ ...item, unavailability: [...item.unavailability] }));
    const dutiesBefore: Duty[] = allocationInput.existingDuties.map((duty) => ({ ...duty }));

    strategy.allocate(allocationInput);

    expect(allocationInput.seats).toEqual(seatsBefore);
    expect(allocationInput.staff).toEqual(staffBefore);
    expect(allocationInput.existingDuties).toEqual(dutiesBefore);
  });

  it('uses the strategy name Least Duties First', () => {
    expect(strategy.name).toBe('Least Duties First');
  });
});
