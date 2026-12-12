import { hoursOf } from '../roster/views';
import type { Duty } from '../roster';
import type { AllocationStrategy } from './strategy';
import type { AllocationInput, AllocationResult, AllocationVacancy } from './types';

export interface WorkloadSummary {
  staffId: number;
  name: string;
  dutyCount: number;
  totalHours: number;
}

export interface StrategyComparisonResult {
  strategyName: string;
  totalFilled: number;
  vacancyCount: number;
  vacancies: AllocationVacancy[];
  workload: WorkloadSummary[];
  workloadSpread: number;
  proposedDuties: Duty[];
}

export interface StrategyComparison {
  results: StrategyComparisonResult[];
  recommended: string;
  recommendedReason: string;
}

function copyInput(input: AllocationInput): AllocationInput {
  return {
    seats: input.seats.map((seat) => ({ ...seat })),
    staff: input.staff.map((person) => ({
      ...person,
      unavailability: person.unavailability.map((gap) => ({ ...gap })),
    })),
    existingDuties: input.existingDuties.map((duty) => ({ ...duty })),
    rules: input.rules,
  };
}

function workloadForDuties(input: AllocationInput, duties: readonly Duty[]): WorkloadSummary[] {
  const seats = new Map(input.seats.map((seat) => [seat.sessionRoomId, seat]));
  const dutyCounts = new Map<number, number>();
  const totalHours = new Map<number, number>();

  for (const duty of duties) {
    dutyCounts.set(duty.staffId, (dutyCounts.get(duty.staffId) ?? 0) + 1);
    const assignedSeat = seats.get(duty.sessionRoomId);
    if (assignedSeat) {
      totalHours.set(duty.staffId, (totalHours.get(duty.staffId) ?? 0) + hoursOf(assignedSeat));
    }
  }

  return input.staff.map((person) => ({
    staffId: person.staffId,
    name: person.name,
    dutyCount: dutyCounts.get(person.staffId) ?? 0,
    totalHours: Math.round((totalHours.get(person.staffId) ?? 0) * 100) / 100,
  }));
}

function workloadFor(input: AllocationInput, result: AllocationResult): WorkloadSummary[] {
  return workloadForDuties(input, [...input.existingDuties, ...result.duties]);
}

export function proposedDutiesFor(input: AllocationInput, allocation: AllocationResult): Duty[] {
  return [...input.existingDuties, ...allocation.duties].map((duty) => ({ ...duty }));
}

function spreadFor(workload: readonly WorkloadSummary[], activeStaffIds: ReadonlySet<number>): number {
  const activeHours = workload.filter((person) => activeStaffIds.has(person.staffId)).map((person) => person.totalHours);
  if (activeHours.length === 0) return 0;
  const spread = Math.max(...activeHours) - Math.min(...activeHours);
  return Math.round(spread * 100) / 100;
}

export function workloadSpreadFor(input: AllocationInput, duties: readonly Duty[]): number {
  const workload = workloadForDuties(input, duties);
  const activeStaffIds = new Set(input.staff.filter((person) => person.active).map((person) => person.staffId));
  return spreadFor(workload, activeStaffIds);
}

function formatHours(hours: number): string {
  return hours.toFixed(2).replace(/\.?0+$/, '');
}

function recommendationReason(results: readonly StrategyComparisonResult[], recommendedIndex: number): string {
  if (results.length === 1) return 'Only one strategy was compared.';

  const winner = results[recommendedIndex];
  const competitors = results.filter((_, index) => index !== recommendedIndex);
  const fewestCompetingVacancies = Math.min(...competitors.map((result) => result.vacancyCount));
  if (winner.vacancyCount < fewestCompetingVacancies) {
    return `Fewer vacancies (${winner.vacancyCount} vs ${fewestCompetingVacancies})`;
  }

  const equalVacancyCompetitors = competitors.filter((result) => result.vacancyCount === winner.vacancyCount);
  const smallestCompetingSpread = Math.min(...equalVacancyCompetitors.map((result) => result.workloadSpread));
  if (winner.workloadSpread < smallestCompetingSpread) {
    return `Equal vacancies; smaller workload spread (${formatHours(winner.workloadSpread)}h vs ${formatHours(smallestCompetingSpread)}h)`;
  }

  return 'Equal vacancies and workload spread; the first strategy in the list wins.';
}

export function summarizeAllocation(input: AllocationInput, allocation: AllocationResult): StrategyComparisonResult {
  const vacancies = allocation.vacancies.map((vacancy) => ({ ...vacancy, reasons: [...vacancy.reasons] }));
  const workload = workloadFor(input, allocation);
  const activeStaffIds = new Set(input.staff.filter((person) => person.active).map((person) => person.staffId));

  return {
    strategyName: allocation.strategyName,
    totalFilled: allocation.duties.length,
    vacancyCount: vacancies.reduce((total, vacancy) => total + vacancy.missing, 0),
    vacancies,
    workload,
    workloadSpread: spreadFor(workload, activeStaffIds),
    proposedDuties: proposedDutiesFor(input, allocation),
  };
}

export function compareStrategies(
  input: AllocationInput,
  strategies: readonly AllocationStrategy[],
): StrategyComparison {
  if (strategies.length === 0) throw new Error('At least one strategy is required for comparison.');

  const results = strategies.map((strategy) =>
    summarizeAllocation(input, strategy.allocate(copyInput(input))),
  );

  let recommendedIndex = 0;
  for (let index = 1; index < results.length; index++) {
    const candidate = results[index];
    const current = results[recommendedIndex];
    if (
      candidate.vacancyCount < current.vacancyCount ||
      (candidate.vacancyCount === current.vacancyCount && candidate.workloadSpread < current.workloadSpread)
    ) {
      recommendedIndex = index;
    }
  }

  return {
    results,
    recommended: results[recommendedIndex].strategyName,
    recommendedReason: recommendationReason(results, recommendedIndex),
  };
}
