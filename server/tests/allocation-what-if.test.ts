import type { Queryable } from '../src/db';
import { FairDistributionStrategy } from '../src/allocation/fair-distribution';
import { LeastDutiesFirstStrategy } from '../src/allocation/least-duties-first';
import { compareStrategies } from '../src/allocation/compare';
import { ruleChecker } from '../src/allocation/rules';
import type { AllocationInput, AllocationStaff } from '../src/allocation/types';
import { runWhatIf } from '../src/allocation/what-if';
import type { AllocationStrategy } from '../src/allocation/strategy';
import type { Duty, Seat } from '../src/roster';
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

async function realInput(
  seats: readonly Seat[],
  people: readonly AllocationStaff[],
  existingDuties: readonly Duty[] = [],
): Promise<AllocationInput> {
  const queryable: Queryable = {
    async all<T>(sql: string): Promise<T[]> {
      if (sql.includes('FROM staff_unavailability')) {
        return people.flatMap((person) =>
          person.unavailability.map((gap) => ({
            staff_id: person.staffId,
            starts_at: gap.startsAt,
            ends_at: gap.endsAt,
          })),
        ) as T[];
      }
      if (sql.includes('FROM staff')) {
        return people.map((person) => ({
          id: person.staffId,
          full_name: person.name,
          max_duties: person.maxDuties,
          max_hours: person.maxHours,
          active: person.active,
        })) as T[];
      }
      return [];
    },
    async get<T>(): Promise<T | undefined> {
      return undefined;
    },
    async run(): Promise<number> {
      return 0;
    },
    async exec(): Promise<void> {},
  };
  const rules = await ruleChecker(queryable, seats);
  return { seats, staff: people, existingDuties, rules };
}

const strategyCases: { name: string; create: () => AllocationStrategy }[] = [
  { name: 'Fair Distribution', create: () => new FairDistributionStrategy() },
  { name: 'Least Duties First', create: () => new LeastDutiesFirstStrategy() },
];

describe.each(strategyCases)('runWhatIf with $name', ({ create }) => {
  const strategy = create();

  it('removes an existing duty blocked by temporary unavailability and reports the reason', async () => {
    const input = await realInput(
      [seat(1, '09:00', '10:00')],
      [staff(1), staff(2)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '09:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    });

    expect(result.removedDuties).toHaveLength(1);
    expect(result.removedDuties[0]).toMatchObject({ staffId: 1, sessionRoomId: 1 });
    expect(result.removedDuties[0].reason).toContain('unavailable');
    expect(result.proposedDuties).toEqual([{ staffId: 2, sessionRoomId: 1 }]);
  });

  it('baseline matches a plain strategy run', async () => {
    const input = await realInput(
      [seat(1, '09:00', '10:00'), seat(2, '10:00', '11:00')],
      [staff(1), staff(2)],
    );
    const result = runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '12:00'),
        endsAt: localToIso('2026-12-14', '13:00'),
      }],
    });

    expect(result.baseline).toEqual(compareStrategies(input, [strategy]).results[0]);
  });

  it('leaves a vacancy when nobody else can cover a removed duty', async () => {
    const input = await realInput(
      [seat(1, '09:00', '10:00')],
      [staff(1)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '09:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    });

    expect(result.scenario.vacancies).toHaveLength(1);
    expect(result.scenario.vacancies[0].sessionRoomId).toBe(1);
    expect(result.scenario.vacancies[0].missing).toBe(1);
    expect(result.scenario.vacancies[0].reasons).toEqual([
      'Staff 1 is unavailable on 2026-12-14 from 09:00 to 10:00.',
    ]);
  });

  it('reports vacancies resolved when removing an existing duty frees a suitable person', async () => {
    const input = await realInput(
      [seat(1, '08:00', '10:00'), seat(2, '11:00', '12:00')],
      [
        staff(1, { maxDuties: 1 }),
        staff(2, {
          maxDuties: 1,
          unavailability: [{
            startsAt: localToIso('2026-12-14', '11:00'),
            endsAt: localToIso('2026-12-14', '12:00'),
          }],
        }),
      ],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '08:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    });

    expect(result.baseline.vacancyCount).toBe(1);
    expect(result.scenario.vacancyCount).toBe(0);
    expect(result.differences.vacanciesResolved).toEqual([{ sessionRoomId: 2, missing: 1 }]);
  });

  it('lists only people whose count or hours changed', async () => {
    const input = await realInput(
      [seat(1, '08:00', '10:00'), seat(2, '11:00', '12:00')],
      [staff(1, { maxDuties: 1 }), staff(2), staff(3)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '08:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    });

    expect(result.differences.perPersonChanges.some((person) => person.staffId === 3)).toBe(false);
    for (const person of result.differences.perPersonChanges) {
      expect(person.dutyCountChange !== 0 || person.hoursChange !== 0).toBe(true);
    }
  });

  it('does not mutate the input or its staff objects', async () => {
    const input = await realInput(
      [seat(1, '09:00', '10:00')],
      [staff(1)],
    );
    const staffBefore = input.staff.map((person) => ({
      ...person,
      unavailability: person.unavailability.map((gap) => ({ ...gap })),
    }));
    const seatBefore = input.seats.map((item) => ({ ...item }));
    const dutiesBefore = input.existingDuties.map((duty) => ({ ...duty }));

    runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '09:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    });

    expect(input.staff).toEqual(staffBefore);
    expect(input.seats).toEqual(seatBefore);
    expect(input.existingDuties).toEqual(dutiesBefore);
  });

  it('returns identical output for the same input and change', async () => {
    const input = await realInput(
      [seat(1, '09:00', '10:00')],
      [staff(1), staff(2)],
    );
    const change = {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '09:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    };

    expect(runWhatIf(input, strategy, change)).toEqual(runWhatIf(input, strategy, change));
  });

  it('rejects unknown staff and invalid unavailability intervals', async () => {
    const input = await realInput([seat(1, '09:00', '10:00')], [staff(1)]);

    expect(() => runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 99,
        startsAt: localToIso('2026-12-14', '09:00'),
        endsAt: localToIso('2026-12-14', '10:00'),
      }],
    })).toThrow('Unknown staff ID 99.');
    expect(() => runWhatIf(input, strategy, {
      temporaryUnavailability: [{
        staffId: 1,
        startsAt: localToIso('2026-12-14', '10:00'),
        endsAt: localToIso('2026-12-14', '09:00'),
      }],
    })).toThrow('Temporary unavailability start must be before its end.');
  });

  it('returns zero differences for empty temporary unavailability', async () => {
    const input = await realInput(
      [seat(1, '09:00', '10:00')],
      [staff(1), staff(2)],
      [{ staffId: 1, sessionRoomId: 1 }],
    );
    const result = runWhatIf(input, strategy, { temporaryUnavailability: [] });

    expect(result.differences).toEqual({
      vacancyCountChange: 0,
      vacanciesAdded: [],
      vacanciesResolved: [],
      perPersonChanges: [],
      workloadSpreadChange: 0,
    });
    expect(result.proposedDuties).toEqual(input.existingDuties);
  });
});
