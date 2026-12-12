import { FairDistributionStrategy } from './fair-distribution';
import { LeastDutiesFirstStrategy } from './least-duties-first';
import { listStrategies, registerStrategy } from './strategy';

export function registerDefaultStrategies(): void {
  const registeredNames = new Set(listStrategies().map((strategy) => strategy.name));
  for (const strategy of [new FairDistributionStrategy(), new LeastDutiesFirstStrategy()]) {
    if (registeredNames.has(strategy.name)) continue;
    registerStrategy(strategy);
    registeredNames.add(strategy.name);
  }
}

export { compareStrategies } from './compare';
export { getStrategy, listStrategies, registerStrategy } from './strategy';
export type { AllocationStrategy } from './strategy';
export type {
  AllocationInput,
  AllocationResult,
  AllocationStaff,
  AllocationVacancy,
  UnavailabilityInterval,
} from './types';
