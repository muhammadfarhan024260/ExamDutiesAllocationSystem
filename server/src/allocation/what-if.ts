import { summarizeAllocation, type StrategyComparisonResult } from './compare';
import { createRuleCheckerFromStaff } from './rules';
import type { AllocationStrategy } from './strategy';
import type { AllocationInput, AllocationResult } from './types';
import type { Duty } from '../roster';

export interface TemporaryUnavailability {
  staffId: number;
  startsAt: string;
  endsAt: string;
}

export interface WhatIfChange {
  temporaryUnavailability: readonly TemporaryUnavailability[];
}

export interface VacancyDifference {
  sessionRoomId: number;
  missing: number;
}

export interface PersonWorkloadChange {
  staffId: number;
  name: string;
  dutyCountChange: number;
  hoursChange: number;
}

export interface WhatIfDifferences {
  vacancyCountChange: number;
  vacanciesAdded: VacancyDifference[];
  vacanciesResolved: VacancyDifference[];
  perPersonChanges: PersonWorkloadChange[];
  workloadSpreadChange: number;
}

export interface RemovedDuty {
  staffId: number;
  sessionRoomId: number;
  reason: string;
}

export interface WhatIfResult {
  baseline: StrategyComparisonResult;
  scenario: StrategyComparisonResult;
  differences: WhatIfDifferences;
  removedDuties: RemovedDuty[];
  proposedDuties: Duty[];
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

function roundHours(hours: number): number {
  return Math.round(hours * 100) / 100;
}

function vacancyDifferences(
  before: StrategyComparisonResult,
  after: StrategyComparisonResult,
): { added: VacancyDifference[]; resolved: VacancyDifference[] } {
  const missingBefore = new Map(before.vacancies.map((vacancy) => [vacancy.sessionRoomId, vacancy.missing]));
  const missingAfter = new Map(after.vacancies.map((vacancy) => [vacancy.sessionRoomId, vacancy.missing]));
  const seatIds = [...new Set([...missingBefore.keys(), ...missingAfter.keys()])].sort((a, b) => a - b);
  const added: VacancyDifference[] = [];
  const resolved: VacancyDifference[] = [];

  for (const sessionRoomId of seatIds) {
    const change = (missingAfter.get(sessionRoomId) ?? 0) - (missingBefore.get(sessionRoomId) ?? 0);
    if (change > 0) added.push({ sessionRoomId, missing: change });
    if (change < 0) resolved.push({ sessionRoomId, missing: -change });
  }

  return { added, resolved };
}

function personChanges(
  before: StrategyComparisonResult,
  after: StrategyComparisonResult,
): PersonWorkloadChange[] {
  const beforeById = new Map(before.workload.map((person) => [person.staffId, person]));
  const afterById = new Map(after.workload.map((person) => [person.staffId, person]));
  const people = [...new Set([...beforeById.keys(), ...afterById.keys()])].sort((a, b) => a - b);

  return people.flatMap((staffId) => {
    const previous = beforeById.get(staffId);
    const current = afterById.get(staffId);
    const dutyCountChange = (current?.dutyCount ?? 0) - (previous?.dutyCount ?? 0);
    const hoursChange = roundHours((current?.totalHours ?? 0) - (previous?.totalHours ?? 0));
    if (dutyCountChange === 0 && hoursChange === 0) return [];
    return [{
      staffId,
      name: current?.name ?? previous?.name ?? `Staff ${staffId}`,
      dutyCountChange,
      hoursChange,
    }];
  });
}

export function runWhatIf(
  input: AllocationInput,
  strategy: AllocationStrategy,
  change: WhatIfChange,
): WhatIfResult {
  const staffById = new Map(input.staff.map((person) => [person.staffId, person]));
  for (const interval of change.temporaryUnavailability) {
    if (!staffById.has(interval.staffId)) {
      throw new Error(`Unknown staff ID ${interval.staffId}.`);
    }
    const starts = Date.parse(interval.startsAt);
    const ends = Date.parse(interval.endsAt);
    if (Number.isNaN(starts) || Number.isNaN(ends) || starts >= ends) {
      throw new Error('Temporary unavailability start must be before its end.');
    }
  }

  const baselineInput = copyInput(input);
  const baselineAllocation = strategy.allocate(baselineInput);
  const baseline = summarizeAllocation(input, baselineAllocation);

  const scenarioStaff = input.staff.map((person) => ({
    ...person,
    unavailability: person.unavailability.map((gap) => ({ ...gap })),
  }));
  const scenarioStaffById = new Map(scenarioStaff.map((person) => [person.staffId, person]));
  for (const interval of change.temporaryUnavailability) {
    const person = scenarioStaffById.get(interval.staffId)!;
    person.unavailability.push({ startsAt: interval.startsAt, endsAt: interval.endsAt });
  }

  const scenarioRules = createRuleCheckerFromStaff(scenarioStaff, input.seats);
  let retained = input.existingDuties.map((duty, index) => ({ duty: { ...duty }, index }));
  const removedDuties: RemovedDuty[] = [];

  for (const existing of [...retained]) {
    const dutiesWithout = retained
      .filter((entry) => entry.index !== existing.index)
      .map((entry) => entry.duty);
    const result = scenarioRules.check(existing.duty.staffId, existing.duty.sessionRoomId, dutiesWithout);
    if (result.allowed) continue;

    removedDuties.push({
      ...existing.duty,
      reason: result.reasons.length > 0 ? result.reasons.join(' ') : 'The rule checker refused this duty.',
    });
    retained = retained.filter((entry) => entry.index !== existing.index);
  }

  const scenarioInput: AllocationInput = {
    seats: input.seats.map((seat) => ({ ...seat })),
    staff: scenarioStaff,
    existingDuties: retained.map((entry) => ({ ...entry.duty })),
    rules: scenarioRules,
  };
  const scenarioAllocation: AllocationResult = strategy.allocate(copyInput(scenarioInput));
  const scenario = summarizeAllocation(scenarioInput, scenarioAllocation);
  const vacancies = vacancyDifferences(baseline, scenario);

  return {
    baseline,
    scenario,
    differences: {
      vacancyCountChange: scenario.vacancyCount - baseline.vacancyCount,
      vacanciesAdded: vacancies.added,
      vacanciesResolved: vacancies.resolved,
      perPersonChanges: personChanges(baseline, scenario),
      workloadSpreadChange: roundHours(scenario.workloadSpread - baseline.workloadSpread),
    },
    removedDuties,
    proposedDuties: [
      ...scenarioInput.existingDuties.map((duty) => ({ ...duty })),
      ...scenarioAllocation.duties.map((duty) => ({ ...duty })),
    ],
  };
}
