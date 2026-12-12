import type { AllocationInput, AllocationResult } from './types';

export interface AllocationStrategy {
  readonly name: string;
  allocate(input: AllocationInput): AllocationResult;
}

const strategies = new Map<string, AllocationStrategy>();

export function registerStrategy(strategy: AllocationStrategy): void {
  if (strategies.has(strategy.name)) {
    throw new Error(`An allocation strategy named "${strategy.name}" is already registered.`);
  }
  strategies.set(strategy.name, strategy);
}

export function getStrategy(name: string): AllocationStrategy {
  const strategy = strategies.get(name);
  if (!strategy) throw new Error(`No allocation strategy named "${name}" is registered.`);
  return strategy;
}

export function listStrategies(): AllocationStrategy[] {
  return [...strategies.values()];
}
