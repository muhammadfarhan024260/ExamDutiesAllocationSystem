import { hoursOf } from '../roster/views';
import type { AllocationInput } from './types';
import { workloadSpreadFor } from './compare';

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

export interface ReplacementRanking {
  eligible: RankedReplacement[];
  rejected: RejectedReplacement[];
  message: string | null;
}

export function rankReplacements(
  input: AllocationInput,
  target: { sessionRoomId: number; leavingStaffId: number },
): ReplacementRanking {
  const seat = input.seats.find((item) => item.sessionRoomId === target.sessionRoomId);
  if (!seat) throw new Error(`Seat ${target.sessionRoomId} is not in this roster.`);

  const leavingDutyIndex = input.existingDuties.findIndex(
    (duty) => duty.sessionRoomId === target.sessionRoomId && duty.staffId === target.leavingStaffId,
  );
  if (leavingDutyIndex < 0) {
    throw new Error(`Staff member ${target.leavingStaffId} does not have a duty on seat ${target.sessionRoomId}.`);
  }

  const dutiesWithoutLeaver = input.existingDuties
    .filter((_, index) => index !== leavingDutyIndex)
    .map((duty) => ({ ...duty }));
  const seatsById = new Map(input.seats.map((item) => [item.sessionRoomId, item]));
  const eligible: Omit<RankedReplacement, 'rank'>[] = [];
  const rejected: RejectedReplacement[] = [];

  for (const person of input.staff) {
    if (person.staffId === target.leavingStaffId) continue;

    const result = input.rules.check(
      person.staffId,
      target.sessionRoomId,
      dutiesWithoutLeaver.map((duty) => ({ ...duty })),
    );
    if (!result.allowed) {
      rejected.push({ staffId: person.staffId, name: person.name, reasons: [...result.reasons] });
      continue;
    }

    const currentDuties = dutiesWithoutLeaver.filter((duty) => duty.staffId === person.staffId);
    const currentHours = Math.round(currentDuties.reduce((total, duty) => {
      const assignedSeat = seatsById.get(duty.sessionRoomId);
      return total + (assignedSeat ? hoursOf(assignedSeat) : 0);
    }, 0) * 100) / 100;
    const projectedDuties = [...dutiesWithoutLeaver, { staffId: person.staffId, sessionRoomId: target.sessionRoomId }];

    eligible.push({
      staffId: person.staffId,
      name: person.name,
      currentDutyCount: currentDuties.length,
      currentHours,
      projectedDutyCount: currentDuties.length + 1,
      projectedHours: Math.round((currentHours + hoursOf(seat)) * 100) / 100,
      projectedWorkloadSpread: workloadSpreadFor(input, projectedDuties),
    });
  }

  rejected.sort((a, b) => a.staffId - b.staffId);
  // Availability is already guaranteed because only candidates accepted by the rule checker reach this ranking.
  eligible.sort((a, b) =>
    a.currentHours - b.currentHours ||
    a.currentDutyCount - b.currentDutyCount ||
    a.projectedWorkloadSpread - b.projectedWorkloadSpread ||
    a.staffId - b.staffId,
  );

  return {
    eligible: eligible.map((person, index) => ({ rank: index + 1, ...person })),
    rejected,
    message: eligible.length === 0 ? 'No eligible replacement found' : null,
  };
}
