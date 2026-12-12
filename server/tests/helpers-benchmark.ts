import { createRuleCheckerFromStaff } from '../src/allocation/rules';
import type { AllocationInput, AllocationStaff } from '../src/allocation/types';
import type { Seat } from '../src/roster';
import { localToIso } from '../src/time';

export type BenchmarkScenario = 'typical' | 'shortage' | 'ample';

const slots = [
  { start: '08:00', end: '10:00' },
  { start: '10:00', end: '12:00' },
  { start: '13:00', end: '15:00' },
] as const;

function buildStaff(scenario: BenchmarkScenario): AllocationStaff[] {
  return Array.from({ length: 60 }, (_, index) => {
    const staffId = index + 1;
    const inactive = staffId % 12 === 0;
    const hasUnavailability = (staffId - 1) % 4 === 0;
    const dayIndex = (staffId * 3) % 10;
    const slot = slots[(staffId * 7) % slots.length];
    const unavailability = hasUnavailability
      ? [{
          startsAt: localToIso(`2026-12-${String(14 + dayIndex).padStart(2, '0')}`, slot.start),
          endsAt: localToIso(`2026-12-${String(14 + dayIndex).padStart(2, '0')}`, slot.end),
        }]
      : [];

    return {
      staffId,
      name: `Staff ${String(staffId).padStart(2, '0')}`,
      active: !inactive,
      unavailability,
      maxDuties: scenario === 'shortage' ? 1 : scenario === 'ample' ? 60 : 4 + (staffId % 5),
      maxHours: scenario === 'shortage'
        ? 2
        : scenario === 'ample'
          ? null
          : staffId % 10 === 0
            ? null
            : 12 + (staffId % 7) * 2,
    };
  });
}

function buildSeats(): Seat[] {
  const seats: Seat[] = [];
  let sessionRoomId = 1;

  for (let dayIndex = 0; dayIndex < 10; dayIndex++) {
    const date = `2026-12-${String(14 + dayIndex).padStart(2, '0')}`;
    for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
      const time = slots[slotIndex];
      const sessionId = dayIndex * slots.length + slotIndex + 1;
      for (let roomIndex = 1; roomIndex <= 4; roomIndex++) {
        seats.push({
          sessionRoomId,
          sessionId,
          courseName: `Exam ${String(sessionId).padStart(2, '0')}`,
          courseCode: `EX-${String(sessionId).padStart(3, '0')}`,
          roomName: `Room ${String(roomIndex).padStart(2, '0')}`,
          startsAt: localToIso(date, time.start),
          endsAt: localToIso(date, time.end),
          required: (dayIndex + slotIndex + roomIndex) % 2 === 0 ? 2 : 1,
        });
        sessionRoomId++;
      }
    }
  }

  return seats;
}

export function buildBenchmarkInput(scenario: BenchmarkScenario): AllocationInput {
  const seats = buildSeats();
  const staff = buildStaff(scenario);
  return {
    seats,
    staff,
    existingDuties: [],
    rules: createRuleCheckerFromStaff(staff, seats),
  };
}

export const benchmarkScenarios: readonly BenchmarkScenario[] = ['typical', 'shortage', 'ample'];
