import { request } from '../api';

export type RosterStatus = 'draft' | 'published';

export interface RosterListItem {
  id: number;
  name: string;
  status: RosterStatus;
  createdAt: string;
  version: number | null;
}

export interface AllocationDuty {
  staffId: number;
  sessionRoomId: number;
}

export interface AllocationVacancy {
  sessionRoomId: number;
  missing: number;
  reasons: string[];
}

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
  proposedDuties: AllocationDuty[];
}

export interface StrategyComparison {
  results: StrategyComparisonResult[];
  recommended: string;
  recommendedReason: string;
}

export interface TemporaryUnavailability {
  staffId: number;
  startsAt: string;
  endsAt: string;
}

export interface WhatIfRequest {
  strategy?: string;
  temporaryUnavailability: TemporaryUnavailability[];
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

export interface RemovedDuty extends AllocationDuty {
  reason: string;
}

export interface WhatIfResult {
  baseline: StrategyComparisonResult;
  scenario: StrategyComparisonResult;
  differences: WhatIfDifferences;
  removedDuties: RemovedDuty[];
  proposedDuties: AllocationDuty[];
}

export interface SuggestReplacementsRequest {
  sessionRoomId: number;
  leavingStaffId: number;
}

export interface RankedReplacement {
  rank: number;
  staffId: number;
  name: string;
  currentDutyCount: number;
  currentHours: number;
  projectedDutyCount: number;
  projectedHours: number;
  projectedWorkloadSpread: number;
}

export interface RejectedReplacement {
  staffId: number;
  name: string;
  reasons: string[];
}

export interface ReplacementSuggestions {
  eligible: RankedReplacement[];
  rejected: RejectedReplacement[];
  message: string | null;
}

export interface ReplaceDutyRequest {
  sessionRoomId: number;
  fromStaffId: number;
  toStaffId: number;
}

export interface RosterSeatView {
  sessionRoomId: number;
  courseName: string;
  courseCode: string | null;
  roomName: string;
  date: string;
  start: string;
  end: string;
  hours: number;
  required: number;
  staff: { staffId: number; name: string }[];
  missing: number;
}

export interface RosterSummary {
  id: number;
  name: string;
  status: RosterStatus;
  version: number | null;
  publishedAt: string | null;
  createdAt: string;
  seats: RosterSeatView[];
  vacancies: number;
  complete: boolean;
}

export interface ApplyAllocationResponse {
  roster: RosterSummary;
}

export interface ReplaceDutyResponse {
  status: RosterStatus;
  version: number | null;
  notified: number;
  roster: RosterSummary;
}

export interface AllocationApi {
  listRosters(): Promise<RosterListItem[]>;
  getRoster(rosterId: number): Promise<RosterSummary>;
  compareStrategies(rosterId: number, strategies?: string[]): Promise<StrategyComparison>;
  runWhatIf(rosterId: number, body: WhatIfRequest): Promise<WhatIfResult>;
  suggestReplacements(rosterId: number, body: SuggestReplacementsRequest): Promise<ReplacementSuggestions>;
  replaceDuty(rosterId: number, body: ReplaceDutyRequest): Promise<ReplaceDutyResponse>;
  applyAllocation(rosterId: number, duties: AllocationDuty[]): Promise<ApplyAllocationResponse>;
}

export function makeAllocationApi(token: string | null): AllocationApi {
  return {
    listRosters: () => request<RosterListItem[]>('/rosters', { token }),
    getRoster: (rosterId) => request<RosterSummary>(`/rosters/${rosterId}`, { token }),
    compareStrategies: (rosterId, strategies) =>
      request<StrategyComparison>(`/rosters/${rosterId}/allocation/compare`, {
        method: 'POST',
        body: strategies === undefined ? {} : { strategies },
        token,
      }),
    runWhatIf: (rosterId, body) =>
      request<WhatIfResult>(`/rosters/${rosterId}/allocation/what-if`, {
        method: 'POST',
        body,
        token,
      }),
    suggestReplacements: (rosterId, body) =>
      request<ReplacementSuggestions>(`/rosters/${rosterId}/replacements/suggest`, {
        method: 'POST',
        body,
        token,
      }),
    replaceDuty: (rosterId, body) =>
      request<ReplaceDutyResponse>(`/rosters/${rosterId}/replace`, {
        method: 'POST',
        body,
        token,
      }),
    applyAllocation: (rosterId, duties) =>
      request<ApplyAllocationResponse>(`/rosters/${rosterId}/allocation`, {
        method: 'PUT',
        body: { duties },
        token,
      }),
  };
}
