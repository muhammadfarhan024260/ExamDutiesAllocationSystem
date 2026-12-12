import type { AllocationStrategy } from '../src/allocation/strategy';
import { getStrategy, listStrategies, registerStrategy } from '../src/allocation/strategy';

describe('allocation strategy registry', () => {
  it('registers, retrieves, lists, and rejects duplicate strategy names', () => {
    const dummyStrategy: AllocationStrategy = {
      name: 'allocation-types-test-dummy',
      allocate: () => ({ duties: [], vacancies: [], strategyName: 'allocation-types-test-dummy' }),
    };

    registerStrategy(dummyStrategy);

    expect(getStrategy(dummyStrategy.name)).toBe(dummyStrategy);
    expect(listStrategies()).toContain(dummyStrategy);
    expect(() => registerStrategy(dummyStrategy)).toThrow(
      `An allocation strategy named "${dummyStrategy.name}" is already registered.`,
    );
  });
});
