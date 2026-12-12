import type { Duty, Seat } from '../roster';
import type { AllocationStrategy } from './strategy';
import type { AllocationInput, AllocationResult, AllocationVacancy } from './types';
import { formatRejectionReason } from './reasons';

export class LeastDutiesFirstStrategy implements AllocationStrategy {
  readonly name = 'Least Duties First';

  allocate(input: AllocationInput): AllocationResult {
    const seats = [...input.seats].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.sessionRoomId - b.sessionRoomId);
    const seatById = new Map(seats.map((seat) => [seat.sessionRoomId, seat]));
    const currentDuties = input.existingDuties.map((duty) => ({ ...duty }));
    const newDuties: Duty[] = [];
    const hoursByStaff = new Map<number, number>();
    const dutyCountByStaff = new Map<number, number>();
    const dutiesOnSeat = new Map<number, number>();

    for (const duty of currentDuties) {
      dutyCountByStaff.set(duty.staffId, (dutyCountByStaff.get(duty.staffId) ?? 0) + 1);
      dutiesOnSeat.set(duty.sessionRoomId, (dutiesOnSeat.get(duty.sessionRoomId) ?? 0) + 1);
      const assignedSeat = seatById.get(duty.sessionRoomId);
      if (assignedSeat) {
        hoursByStaff.set(duty.staffId, (hoursByStaff.get(duty.staffId) ?? 0) + this.seatHours(assignedSeat));
      }
    }

    const vacancies: AllocationVacancy[] = [];

    for (const seat of seats) {
      let missing = Math.max(0, seat.required - (dutiesOnSeat.get(seat.sessionRoomId) ?? 0));
      if (missing === 0) continue;

      const reasons = new Set<string>();
      while (missing > 0) {
        const candidates = input.staff
          .map((staff, index) => ({ staff, index }))
          .sort(
            (a, b) =>
              (dutyCountByStaff.get(a.staff.staffId) ?? 0) - (dutyCountByStaff.get(b.staff.staffId) ?? 0) ||
              (hoursByStaff.get(a.staff.staffId) ?? 0) - (hoursByStaff.get(b.staff.staffId) ?? 0) ||
              a.staff.staffId - b.staff.staffId ||
              a.index - b.index,
          );
        let assigned = false;

        for (const { staff } of candidates) {
          const result = input.rules.check(staff.staffId, seat.sessionRoomId, currentDuties);
          if (result.allowed) {
            const duty = { staffId: staff.staffId, sessionRoomId: seat.sessionRoomId };
            currentDuties.push(duty);
            newDuties.push(duty);
            hoursByStaff.set(staff.staffId, (hoursByStaff.get(staff.staffId) ?? 0) + this.seatHours(seat));
            dutyCountByStaff.set(staff.staffId, (dutyCountByStaff.get(staff.staffId) ?? 0) + 1);
            dutiesOnSeat.set(seat.sessionRoomId, (dutiesOnSeat.get(seat.sessionRoomId) ?? 0) + 1);
            missing--;
            assigned = true;
            break;
          }

          const rejectionReasons = result.reasons.length > 0 ? result.reasons : ['Assignment was rejected.'];
          for (const reason of rejectionReasons) reasons.add(formatRejectionReason(staff.name, reason));
        }

        if (!assigned) {
          if (input.staff.length === 0) reasons.add('No staff available to assign');
          break;
        }
      }

      if (missing > 0) {
        vacancies.push({ sessionRoomId: seat.sessionRoomId, missing, reasons: [...reasons] });
      }
    }

    return { duties: newDuties, vacancies, strategyName: this.name };
  }

  private seatHours(seat: Pick<Seat, 'startsAt' | 'endsAt'>): number {
    const hours = (Date.parse(seat.endsAt) - Date.parse(seat.startsAt)) / 3_600_000;
    return Math.round(hours * 100) / 100;
  }
}
