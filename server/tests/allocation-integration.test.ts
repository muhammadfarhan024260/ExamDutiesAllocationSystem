import type { Queryable } from '../src/db';
import { FairDistributionStrategy } from '../src/allocation/fair-distribution';
import { LeastDutiesFirstStrategy } from '../src/allocation/least-duties-first';
import { ruleChecker } from '../src/allocation/rules';
import type { AllocationInput, AllocationStaff } from '../src/allocation/types';
import type { AllocationStrategy } from '../src/allocation/strategy';
import type { Duty, RuleChecker, Seat } from '../src/roster';
import { intervalsOverlap, localToIso } from '../src/time';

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

async function allocationInput(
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

function assertAllNewDutiesAccepted(input: AllocationInput, duties: readonly Duty[]): void {
  const currentDuties = input.existingDuties.map((duty) => ({ ...duty }));
  for (const duty of duties) {
    const result = input.rules.check(duty.staffId, duty.sessionRoomId, currentDuties);
    expect(result.allowed).toBe(true);
    if (result.allowed) currentDuties.push({ ...duty });
  }
}

const strategyCases: { name: string; create: () => AllocationStrategy }[] = [
  { name: 'Fair Distribution', create: () => new FairDistributionStrategy() },
  { name: 'Least Duties First', create: () => new LeastDutiesFirstStrategy() },
];

describe.each(strategyCases)('$name with the real RuleChecker', ({ create }) => {
  const strategy = create();

  it('creates a complete allocation when enough staff are eligible', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '10:00'), seat(2, '10:00', '11:00')],
      [staff(1), staff(2)],
    );
    const result = strategy.allocate(input);

    expect(result.vacancies).toEqual([]);
    for (const item of input.seats) {
      expect(result.duties.filter((duty) => duty.sessionRoomId === item.sessionRoomId)).toHaveLength(item.required);
    }
  });

  it('does not assign overlapping duties, including partially overlapping intervals', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '11:00'), seat(2, '10:30', '12:00')],
      [staff(1)],
    );
    const result = strategy.allocate(input);
    const seatsById = new Map(input.seats.map((item) => [item.sessionRoomId, item]));
    const duties = [...input.existingDuties, ...result.duties];

    for (let first = 0; first < duties.length; first++) {
      for (let second = first + 1; second < duties.length; second++) {
        if (duties[first].staffId !== duties[second].staffId) continue;
        const firstSeat = seatsById.get(duties[first].sessionRoomId)!;
        const secondSeat = seatsById.get(duties[second].sessionRoomId)!;
        expect(intervalsOverlap(firstSeat.startsAt, firstSeat.endsAt, secondSeat.startsAt, secondSeat.endsAt)).toBe(false);
      }
    }
    expect(result.vacancies).toHaveLength(1);
  });

  it('allows the same person to take duties in intervals that touch exactly', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '10:00'), seat(2, '10:00', '11:00')],
      [staff(1)],
    );
    const result = strategy.allocate(input);

    expect(result.duties).toEqual([
      { staffId: 1, sessionRoomId: 1 },
      { staffId: 1, sessionRoomId: 2 },
    ]);
    expect(result.vacancies).toEqual([]);
  });

  it('never assigns staff during their unavailable interval', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '10:00')],
      [
        staff(1, { unavailability: [{ startsAt: localToIso('2026-12-14', '09:00'), endsAt: localToIso('2026-12-14', '10:00') }] }),
        staff(2),
      ],
    );
    const result = strategy.allocate(input);

    expect(result.duties.every((duty) => duty.staffId !== 1)).toBe(true);
    expect(result.duties).toHaveLength(1);
  });

  it('never assigns switched-off staff', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '10:00')],
      [staff(1, { active: false }), staff(2)],
    );
    const result = strategy.allocate(input);

    expect(result.duties.every((duty) => duty.staffId !== 1)).toBe(true);
    expect(result.duties).toHaveLength(1);
  });

  it('keeps vacancies visible when there are fewer staff than overlapping duties', async () => {
    const result = strategy.allocate(await allocationInput(
      [seat(1, '09:00', '10:00'), seat(2, '09:00', '10:00')],
      [staff(1)],
    ));

    expect(result.duties).toHaveLength(1);
    expect(result.vacancies).toHaveLength(1);
    expect(result.vacancies[0].missing).toBe(1);
  });

  it('never exceeds the maximum duty count and allows reaching it exactly', async () => {
    const result = strategy.allocate(await allocationInput(
      [seat(1, '09:00', '10:00'), seat(2, '10:00', '11:00')],
      [staff(1, { maxDuties: 1 })],
    ));

    expect(result.duties).toHaveLength(1);
    expect(result.vacancies).toHaveLength(1);
    expect(result.vacancies[0].reasons.join(' ')).toContain('maximum of 1 duties');
  });

  it('allows exactly the maximum hours and refuses a duty that goes one hour over', async () => {
    const seats = [seat(1, '09:00', '10:00'), seat(2, '10:00', '11:00')];
    const atLimit = strategy.allocate(await allocationInput(seats, [staff(1, { maxHours: 2 })]));
    const oneHourOver = strategy.allocate(await allocationInput(seats, [staff(1, { maxHours: 1 })]));

    expect(atLimit.duties).toHaveLength(2);
    expect(atLimit.vacancies).toEqual([]);
    expect(oneHourOver.duties).toHaveLength(1);
    expect(oneHourOver.vacancies).toHaveLength(1);
    expect(oneHourOver.vacancies[0].reasons.join(' ')).toContain('maximum of 1 hours');
  });

  it('returns only duties accepted by replaying them through the real checker', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '11:00'), seat(2, '10:30', '12:00'), seat(3, '12:00', '13:00')],
      [
        staff(1, { unavailability: [{ startsAt: localToIso('2026-12-14', '12:00'), endsAt: localToIso('2026-12-14', '13:00') }] }),
        staff(2, { maxHours: 2 }),
        staff(3, { active: false }),
      ],
    );
    const result = strategy.allocate(input);

    expect(result.duties.length).toBeGreaterThan(0);
    assertAllNewDutiesAccepted(input, result.duties);
  });

  it('reports vacancy reasons for unavailability, duty limits, and no staff', async () => {
    const unavailable = strategy.allocate(await allocationInput(
      [seat(1, '09:00', '10:00')],
      [staff(1, { unavailability: [{ startsAt: localToIso('2026-12-14', '09:00'), endsAt: localToIso('2026-12-14', '10:00') }] })],
    ));
    const atDutyLimit = strategy.allocate(await allocationInput(
      [seat(1, '09:00', '10:00')],
      [staff(1, { maxDuties: 0 })],
    ));
    const noStaff = strategy.allocate(await allocationInput([seat(1, '09:00', '10:00')], []));

    expect(unavailable.vacancies[0].reasons.join(' ')).toContain('unavailable');
    expect(atDutyLimit.vacancies[0].reasons.join(' ')).toContain('maximum of 0 duties');
    expect(noStaff.vacancies[0].reasons).toEqual(['No staff available to assign']);
  });

  it('fills only available places on seats requiring more people than available staff', async () => {
    const result = strategy.allocate(await allocationInput(
      [seat(1, '09:00', '10:00', 3)],
      [staff(1), staff(2)],
    ));

    expect(result.duties).toHaveLength(2);
    expect(result.vacancies).toHaveLength(1);
    expect(result.vacancies[0].missing).toBe(1);
  });

  it('handles empty staff and empty seat lists without crashing', async () => {
    const result = strategy.allocate(await allocationInput([], []));

    expect(result.duties).toEqual([]);
    expect(result.vacancies).toEqual([]);
  });

  it('does not give another duty to a person already at their limit through existing duties', async () => {
    const input = await allocationInput(
      [seat(1, '10:00', '11:00'), seat(2, '08:00', '09:00')],
      [staff(1, { maxDuties: 1 })],
      [{ staffId: 1, sessionRoomId: 2 }],
    );
    const result = strategy.allocate(input);

    expect(result.duties).toEqual([]);
    expect(result.vacancies[0].reasons.join(' ')).toContain('maximum of 1 duties');
  });

  it('returns only new duties with exactly the expected fields', async () => {
    const input = await allocationInput(
      [seat(1, '10:00', '11:00'), seat(2, '08:00', '09:00')],
      [staff(1)],
      [{ staffId: 1, sessionRoomId: 2 }],
    );
    const result = strategy.allocate(input);

    expect(result.duties).toEqual([{ staffId: 1, sessionRoomId: 1 }]);
    for (const duty of result.duties) {
      expect(Object.keys(duty).sort()).toEqual(['sessionRoomId', 'staffId']);
      expect(input.existingDuties).not.toContainEqual(duty);
    }
  });

  it('keeps both strategies compliant with the same shared hard-rule scenario', async () => {
    const input = await allocationInput(
      [seat(1, '09:00', '11:00'), seat(2, '10:30', '12:00'), seat(3, '12:00', '13:00')],
      [
        staff(1, { unavailability: [{ startsAt: localToIso('2026-12-14', '12:00'), endsAt: localToIso('2026-12-14', '13:00') }] }),
        staff(2, { maxHours: 2 }),
        staff(3, { active: false }),
      ],
    );
    const results = [
      new FairDistributionStrategy().allocate(input),
      new LeastDutiesFirstStrategy().allocate(input),
    ];

    for (const result of results) {
      expect(result.duties.length).toBeGreaterThan(0);
      assertAllNewDutiesAccepted(input, result.duties);
    }
  });
});

describe('strategy-specific ranking with the real RuleChecker', () => {
  async function sharedScenario(): Promise<AllocationInput> {
    const seats = [
      seat(1, '14:00', '15:00'),
      seat(10, '08:00', '12:00'),
      seat(11, '08:00', '09:00'),
      seat(12, '09:00', '10:00'),
    ];
    const existingDuties = [
      { staffId: 1, sessionRoomId: 10 },
      { staffId: 2, sessionRoomId: 11 },
      { staffId: 2, sessionRoomId: 12 },
    ];
    return allocationInput(seats, [staff(1), staff(2)], existingDuties);
  }

  it('Fair Distribution prefers fewer existing hours even with more duties', async () => {
    const result = new FairDistributionStrategy().allocate(await sharedScenario());

    expect(result.duties).toEqual([{ staffId: 2, sessionRoomId: 1 }]);
  });

  it('Least Duties First prefers fewer duties even with more existing hours', async () => {
    const result = new LeastDutiesFirstStrategy().allocate(await sharedScenario());

    expect(result.duties).toEqual([{ staffId: 1, sessionRoomId: 1 }]);
  });
});
