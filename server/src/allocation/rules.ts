import type { Queryable } from '../db';
import { intervalsOverlap, splitIso } from '../time';
import type { Duty, RuleChecker, RuleResult, Seat } from '../roster';
import { hoursOf } from '../roster/views';
import type { AllocationStaff } from './types';

export type RulesFactory = (q: Queryable, seats: readonly Seat[]) => Promise<RuleChecker>;

export async function loadAllocationRuleContext(
  q: Queryable,
  seats: readonly Seat[],
): Promise<{ staff: AllocationStaff[]; rules: RuleChecker }> {
  const peopleRows = await q.all<{ id: number; full_name: string; max_duties: number; max_hours: number | null; active: boolean }>(
    'SELECT s.id, u.full_name, s.max_duties, s.max_hours, u.active FROM staff s JOIN users u ON u.id = s.user_id ORDER BY s.id',
  );
  const people = new Map(peopleRows.map((person) => [person.id, person]));

  const gaps = new Map<number, { starts_at: string; ends_at: string }[]>();
  for (const gap of await q.all<{ staff_id: number; starts_at: string; ends_at: string }>(
    'SELECT staff_id, starts_at, ends_at FROM staff_unavailability ORDER BY staff_id, starts_at',
  )) {
    const staffGaps = gaps.get(gap.staff_id) ?? [];
    staffGaps.push(gap);
    gaps.set(gap.staff_id, staffGaps);
  }

  const staff: AllocationStaff[] = peopleRows.map((person) => ({
    staffId: person.id,
    name: person.full_name,
    active: person.active,
    unavailability: (gaps.get(person.id) ?? []).map((gap) => ({
      startsAt: gap.starts_at,
      endsAt: gap.ends_at,
    })),
    maxDuties: person.max_duties,
    maxHours: person.max_hours,
  }));

  return { staff, rules: createRuleCheckerFromStaff(staff, seats) };
}

export function createRuleCheckerFromStaff(staff: readonly AllocationStaff[], seats: readonly Seat[]): RuleChecker {
  const people = new Map(staff.map((person) => [person.staffId, person]));
  const seatById = new Map(seats.map((seat) => [seat.sessionRoomId, seat]));
  const clock = (seat: Pick<Seat, 'startsAt' | 'endsAt'>) =>
    `${splitIso(seat.startsAt).time} to ${splitIso(seat.endsAt).time}`;

  const rules: RuleChecker = {
    check(staffId, sessionRoomId, duties): RuleResult {
      const seat = seatById.get(sessionRoomId);
      if (!seat) return { allowed: false, reasons: ['That room and exam are not in this roster.'] };

      const person = people.get(staffId);
      if (!person) return { allowed: false, reasons: ['That person is not on the staff list.'] };

      const name = person.name;
      const reasons: string[] = [];

      if (!person.active) reasons.push(`${name} is switched off.`);

      if (duties.some((duty: Duty) => duty.staffId === staffId && duty.sessionRoomId === sessionRoomId)) {
        reasons.push(`${name} is already assigned to ${seat.courseName}, ${seat.roomName}.`);
      }

      const assignedToSeat = duties.filter((duty) => duty.sessionRoomId === sessionRoomId).length;
      if (assignedToSeat >= seat.required) {
        reasons.push(`${seat.courseName}, ${seat.roomName} already has all ${seat.required} required invigilators.`);
      }

      const gap = person.unavailability.find((item) =>
        intervalsOverlap(seat.startsAt, seat.endsAt, item.startsAt, item.endsAt),
      );
      if (gap) {
        reasons.push(
          `${name} is unavailable on ${splitIso(gap.startsAt).date} from ${clock({
            startsAt: gap.startsAt,
            endsAt: gap.endsAt,
          })}.`,
        );
      }

      const mine = duties
        .filter((duty) => duty.staffId === staffId)
        .map((duty) => seatById.get(duty.sessionRoomId))
        .filter((existing): existing is Seat => existing !== undefined);

      const clash = mine.find((existing) =>
        intervalsOverlap(seat.startsAt, seat.endsAt, existing.startsAt, existing.endsAt),
      );
      if (clash) {
        reasons.push(
          `${name} is already on duty for ${clash.courseName}, ${clash.roomName}, ${clock(clash)}, at the same time.`,
        );
      }

      if (mine.length + 1 > person.maxDuties) {
        reasons.push(`${name} already has the maximum of ${person.maxDuties} duties.`);
      }

      if (person.maxHours !== null) {
        const total = mine.reduce((sum, existing) => sum + hoursOf(existing), 0) + hoursOf(seat);
        if (total > person.maxHours) {
          reasons.push(`${name} would go over the maximum of ${person.maxHours} hours.`);
        }
      }

      return reasons.length ? { allowed: false, reasons } : { allowed: true };
    },
  };
  return rules;
}

export const createRuleChecker: RulesFactory = async (q, seats) =>
  (await loadAllocationRuleContext(q, seats)).rules;

export const ruleChecker: RulesFactory = createRuleChecker;
