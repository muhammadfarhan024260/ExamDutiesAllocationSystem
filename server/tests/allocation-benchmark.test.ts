import { performance } from 'node:perf_hooks';
import { FairDistributionStrategy } from '../src/allocation/fair-distribution';
import { LeastDutiesFirstStrategy } from '../src/allocation/least-duties-first';
import { compareStrategies } from '../src/allocation/compare';
import type { AllocationInput, AllocationResult } from '../src/allocation/types';
import type { AllocationStrategy } from '../src/allocation/strategy';
import type { Duty } from '../src/roster';
import { benchmarkScenarios, buildBenchmarkInput } from './helpers-benchmark';

jest.setTimeout(60_000);

const strategies: { name: string; create: () => AllocationStrategy }[] = [
  { name: 'Fair Distribution', create: () => new FairDistributionStrategy() },
  { name: 'Least Duties First', create: () => new LeastDutiesFirstStrategy() },
];

function assertAllocationIsValid(input: AllocationInput, result: AllocationResult): void {
  const duties = input.existingDuties.map((duty) => ({ ...duty }));
  for (const duty of result.duties) {
    const check = input.rules.check(duty.staffId, duty.sessionRoomId, duties);
    expect(check.allowed).toBe(true);
    if (check.allowed) duties.push({ ...duty });
  }

  const totalPlaces = input.seats.reduce((total, seat) => total + seat.required, 0);
  const filled = input.existingDuties.length + result.duties.length;
  const missing = result.vacancies.reduce((total, vacancy) => total + vacancy.missing, 0);
  expect(filled + missing).toBe(totalPlaces);
}

describe('allocation performance benchmark', () => {
  it('builds the requested deterministic fixture dimensions', () => {
    const input = buildBenchmarkInput('typical');

    expect(input.staff).toHaveLength(60);
    expect(input.staff.filter((person) => !person.active)).toHaveLength(5);
    expect(input.staff.filter((person) => person.unavailability.length > 0)).toHaveLength(15);
    expect(input.seats).toHaveLength(120);
    expect(input.seats.reduce((total, seat) => total + seat.required, 0)).toBe(180);
  });

  describe.each(strategies)('$name', ({ create }) => {
    it.each(benchmarkScenarios)('allocates the %s scenario under 10 seconds and returns valid duties', (scenario) => {
      const input = buildBenchmarkInput(scenario);
      const strategy = create();
      const start = performance.now();
      const result = strategy.allocate(input);
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(10_000);
      assertAllocationIsValid(input, result);
    });
  });

  it('compares both strategies on the typical scenario under 20 seconds', () => {
    const input = buildBenchmarkInput('typical');
    const start = performance.now();
    const comparison = compareStrategies(input, [
      new FairDistributionStrategy(),
      new LeastDutiesFirstStrategy(),
    ]);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(20_000);
    expect(comparison.results.map((result) => result.strategyName)).toEqual([
      'Fair Distribution',
      'Least Duties First',
    ]);
  });
});
