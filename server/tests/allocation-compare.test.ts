import type { AllocationStrategy } from '../src/allocation/strategy';
import { compareStrategies } from '../src/allocation/compare';
import type { AllocationInput, AllocationResult, AllocationVacancy, AllocationStaff } from '../src/allocation/types';
import type { Duty, RuleChecker, Seat } from '../src/roster';
import { localToIso } from '../src/time';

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

const staff = (staffId: number, active = true): AllocationStaff => ({
  staffId,
  name: `Staff ${staffId}`,
  active,
  unavailability: [],
  maxDuties: 10,
  maxHours: null,
});

const rules: RuleChecker = { check: () => ({ allowed: true }) };

function allocationInput(overrides: Partial<AllocationInput> = {}): AllocationInput {
  return {
    seats: [],
    staff: [],
    existingDuties: [],
    rules,
    ...overrides,
  };
}

function vacancy(sessionRoomId: number, missing: number, ...reasons: string[]): AllocationVacancy {
  return { sessionRoomId, missing, reasons };
}

function fixedStrategy(name: string, duties: Duty[], vacancies: AllocationVacancy[] = []): AllocationStrategy {
  const result: AllocationResult = { duties, vacancies, strategyName: name };
  return { name, allocate: () => result };
}

describe('compareStrategies', () => {
  it('prefers fewer vacancies even when that strategy has a worse workload spread', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '12:00'), seat(2, '12:00', '13:00')],
      staff: [staff(1), staff(2)],
    });
    const result = compareStrategies(input, [
      fixedStrategy('Complete but uneven', [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 1, sessionRoomId: 2 },
      ]),
      fixedStrategy('Vacancy but balanced', [
        { staffId: 2, sessionRoomId: 1 },
      ], [vacancy(2, 1, 'No eligible staff.')]),
    ]);

    expect(result.recommended).toBe('Complete but uneven');
    expect(result.results[0].workloadSpread).toBeGreaterThan(result.results[1].workloadSpread);
    expect(result.recommendedReason).toBe('Fewer vacancies (0 vs 1)');
  });

  it('prefers the smaller workload spread when vacancy counts are equal', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '09:00'), seat(2, '09:00', '10:00')],
      staff: [staff(1), staff(2)],
    });
    const result = compareStrategies(input, [
      fixedStrategy('Uneven', [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 1, sessionRoomId: 2 },
      ]),
      fixedStrategy('Balanced', [
        { staffId: 1, sessionRoomId: 1 },
        { staffId: 2, sessionRoomId: 2 },
      ]),
    ]);

    expect(result.recommended).toBe('Balanced');
    expect(result.recommendedReason).toBe('Equal vacancies; smaller workload spread (0h vs 2h)');
  });

  it('uses the first strategy when vacancies and workload spread tie', () => {
    const input = allocationInput({ staff: [staff(1)] });
    const result = compareStrategies(input, [
      fixedStrategy('First', []),
      fixedStrategy('Second', []),
    ]);

    expect(result.recommended).toBe('First');
    expect(result.recommendedReason).toBe('Equal vacancies and workload spread; the first strategy in the list wins.');
  });

  it('preserves vacancy details and rejection reasons in every result', () => {
    const input = allocationInput({ staff: [staff(1)] });
    const details = vacancy(8, 2, 'Staff 1: unavailable.', 'Staff 1: duty limit reached.');
    const comparison = compareStrategies(input, [
      fixedStrategy('Fair Distribution', [], [details]),
      fixedStrategy('Least Duties First', [], [details]),
    ]);

    expect(comparison.results.map((result) => result.vacancies)).toEqual([[details], [details]]);
    expect(comparison.results.map((result) => result.vacancyCount)).toEqual([2, 2]);
  });

  it('includes existing duties and their hours in each person workload', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '10:00'), seat(2, '10:00', '11:00')],
      staff: [staff(1), staff(2)],
      existingDuties: [{ staffId: 1, sessionRoomId: 1 }],
    });
    const result = compareStrategies(input, [
      fixedStrategy('One', [{ staffId: 2, sessionRoomId: 2 }]),
    ]);

    expect(result.results[0].workload).toEqual([
      { staffId: 1, name: 'Staff 1', dutyCount: 1, totalHours: 2 },
      { staffId: 2, name: 'Staff 2', dutyCount: 1, totalHours: 1 },
    ]);
  });

  it('returns copied existing and allocated duties in independent strategy lists', () => {
    const existing = { staffId: 1, sessionRoomId: 1 };
    const input = allocationInput({
      seats: [seat(1, '08:00', '09:00'), seat(2, '09:00', '10:00'), seat(3, '10:00', '11:00')],
      staff: [staff(1), staff(2), staff(3)],
      existingDuties: [existing],
    });
    const original = {
      seats: input.seats.map((item) => ({ ...item })),
      staff: input.staff.map((person) => ({ ...person, unavailability: [...person.unavailability] })),
      existingDuties: input.existingDuties.map((duty) => ({ ...duty })),
    };
    const strategies = [
      fixedStrategy('First', [{ staffId: 2, sessionRoomId: 2 }]),
      fixedStrategy('Second', [{ staffId: 3, sessionRoomId: 3 }]),
    ];

    const result = compareStrategies(input, strategies);

    expect(result.results[0].proposedDuties).toEqual([
      existing,
      { staffId: 2, sessionRoomId: 2 },
    ]);
    expect(result.results[1].proposedDuties).toEqual([
      existing,
      { staffId: 3, sessionRoomId: 3 },
    ]);
    expect(result.results[0].proposedDuties).not.toBe(result.results[1].proposedDuties);
    expect(result.results[0].proposedDuties[0]).not.toBe(existing);
    expect(compareStrategies(input, strategies)).toEqual(result);
    expect({
      seats: input.seats,
      staff: input.staff,
      existingDuties: input.existingDuties,
    }).toEqual(original);
  });

  it('returns only new duties when there are no existing duties', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '09:00')],
      staff: [staff(1)],
    });
    const duties = [{ staffId: 1, sessionRoomId: 1 }];

    const result = compareStrategies(input, [fixedStrategy('One', duties)]);

    expect(result.results[0].proposedDuties).toEqual(duties);
  });

  it('sets workload spread to zero when there are no active staff', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '10:00')],
      staff: [staff(1, false)],
    });
    const result = compareStrategies(input, [
      fixedStrategy('One', [{ staffId: 1, sessionRoomId: 1 }]),
    ]);

    expect(result.results[0].workloadSpread).toBe(0);
  });

  it('does not mutate the input and gives each strategy its own copy', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '10:00')],
      staff: [staff(1)],
      existingDuties: [{ staffId: 1, sessionRoomId: 1 }],
    });
    const originalSeats = input.seats.map((item) => ({ ...item }));
    const originalStaff = input.staff.map((person) => ({ ...person, unavailability: [...person.unavailability] }));
    const originalDuties = input.existingDuties.map((duty) => ({ ...duty }));
    const received: AllocationInput[] = [];
    const observer: AllocationStrategy = {
      name: 'Observer',
      allocate(strategyInput) {
        received.push(strategyInput);
        return { duties: [], vacancies: [], strategyName: this.name };
      },
    };

    compareStrategies(input, [observer, observer]);

    expect(received[0]).not.toBe(input);
    expect(received[1]).not.toBe(input);
    expect(received[0].seats).not.toBe(input.seats);
    expect(received[1].staff).not.toBe(input.staff);
    expect(input.seats).toEqual(originalSeats);
    expect(input.staff).toEqual(originalStaff);
    expect(input.existingDuties).toEqual(originalDuties);
  });

  it('returns identical output for the same input and strategies', () => {
    const input = allocationInput({
      seats: [seat(1, '08:00', '09:00')],
      staff: [staff(1)],
    });
    const strategies = [fixedStrategy('First', [{ staffId: 1, sessionRoomId: 1 }])];

    expect(compareStrategies(input, strategies)).toEqual(compareStrategies(input, strategies));
  });
});
