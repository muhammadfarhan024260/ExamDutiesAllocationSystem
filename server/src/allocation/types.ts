import type { Duty, RuleChecker, Seat, Vacancy } from '../roster';

export interface UnavailabilityInterval {
  startsAt: string;
  endsAt: string;
}

export interface AllocationStaff {
  staffId: number;
  name: string;
  active: boolean;
  unavailability: readonly UnavailabilityInterval[];
  maxDuties: number;
  maxHours: number | null;
}

export interface AllocationInput {
  seats: readonly Seat[];
  staff: readonly AllocationStaff[];
  existingDuties: readonly Duty[];
  rules: RuleChecker;
}

export interface AllocationVacancy extends Vacancy {
  reasons: string[];
}

export interface AllocationResult {
  duties: Duty[];
  vacancies: AllocationVacancy[];
  strategyName: string;
}
