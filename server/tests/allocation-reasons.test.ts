import { FairDistributionStrategy } from '../src/allocation/fair-distribution';
import { LeastDutiesFirstStrategy } from '../src/allocation/least-duties-first';
import type { AllocationInput } from '../src/allocation/types';
import type { AllocationStrategy } from '../src/allocation/strategy';
import { localToIso } from '../src/time';

const strategies: { name: string; create: () => AllocationStrategy }[] = [
  { name: 'Fair Distribution', create: () => new FairDistributionStrategy() },
  { name: 'Least Duties First', create: () => new LeastDutiesFirstStrategy() },
];

function rejectedInput(reasons: string[]): AllocationInput {
  const name = 'Jordan Lee';
  const seat = {
    sessionRoomId: 1,
    sessionId: 1,
    courseName: 'Exam',
    courseCode: null,
    roomName: 'Room 1',
    startsAt: localToIso('2026-12-14', '09:00'),
    endsAt: localToIso('2026-12-14', '10:00'),
    required: 1,
  };
  return {
    seats: [seat],
    staff: [{
      staffId: 1,
      name,
      active: true,
      unavailability: [],
      maxDuties: 4,
      maxHours: null,
    }],
    existingDuties: [],
    rules: { check: () => ({ allowed: false, reasons }) },
  };
}

describe.each(strategies)('vacancy reason formatting with $name', ({ create }) => {
  it('does not repeat a person name already present in the rule reason', () => {
    const result = create().allocate(rejectedInput([
      'Jordan Lee is unavailable on 2026-12-14 from 09:00 to 10:00.',
    ]));
    const reason = result.vacancies[0].reasons[0];

    expect(reason).toBe('Jordan Lee is unavailable on 2026-12-14 from 09:00 to 10:00.');
    expect(reason.match(/Jordan Lee/g)).toHaveLength(1);
    expect(reason).not.toContain('Jordan Lee: Jordan Lee');
  });

  it('prefixes a rule reason that does not contain the person name', () => {
    const result = create().allocate(rejectedInput(['The candidate is not eligible.']));

    expect(result.vacancies[0].reasons).toEqual(['Jordan Lee: The candidate is not eligible.']);
  });
});
