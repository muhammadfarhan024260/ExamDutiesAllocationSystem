import { PublishedRosterError, RosterEditError, RosterRuleError } from './errors';
import type { ChangeOp, Duty, RosterData, RuleChecker, RuleResult, Seat, Vacancy } from './types';

// An editable roster. Every change that adds a person is checked by the RuleChecker first,
// and a refused change leaves the draft exactly as it was.
export class DraftRoster {
  private readonly seatById = new Map<number, Seat>();
  private list: Duty[] = [];
  private ops: ChangeOp[] = [];
  private sealed = false;

  constructor(seats: readonly Seat[], duties: readonly Duty[] = []) {
    for (const seat of seats) {
      if (this.seatById.has(seat.sessionRoomId)) {
        throw new RosterEditError('The same room and exam appear twice.');
      }
      if (!Number.isInteger(seat.required) || seat.required < 1) {
        throw new RosterEditError('Each room needs at least one invigilator.');
      }
      this.seatById.set(seat.sessionRoomId, { ...seat });
    }
    for (const duty of duties) {
      this.checkShape(duty.staffId, duty.sessionRoomId);
      this.list.push({ ...duty });
    }
  }

  static from(data: RosterData): DraftRoster {
    return new DraftRoster(data.seats, data.duties);
  }

  get seats(): Seat[] {
    return [...this.seatById.values()].map((s) => ({ ...s }));
  }

  get duties(): Duty[] {
    return this.list.map((d) => ({ ...d }));
  }

  // What has been changed since this draft was made. Used to build the change log.
  get changes(): ChangeOp[] {
    return this.ops.map((o) => ({ ...o }));
  }

  assign(staffId: number, sessionRoomId: number, rules: RuleChecker): void {
    this.assertOpen();
    this.checkShape(staffId, sessionRoomId);
    this.mustAllow(rules.check(staffId, sessionRoomId, this.list));
    this.list.push({ staffId, sessionRoomId });
    this.ops.push({ kind: 'assign', sessionRoomId, staffId });
  }

  unassign(staffId: number, sessionRoomId: number): void {
    this.assertOpen();
    this.requireSeat(sessionRoomId);
    const at = this.indexOf(staffId, sessionRoomId);
    if (at < 0) throw new RosterEditError('That person is not on this duty.');
    this.list.splice(at, 1);
    this.ops.push({ kind: 'unassign', sessionRoomId, staffId });
  }

  // The new person must pass the same rules as an automatic allocation. They are checked
  // against the roster without the person being replaced, because that person is leaving.
  replace(sessionRoomId: number, fromStaffId: number, toStaffId: number, rules: RuleChecker): void {
    this.assertOpen();
    this.requireSeat(sessionRoomId);
    if (fromStaffId === toStaffId) throw new RosterEditError('Choose a different person.');
    const at = this.indexOf(fromStaffId, sessionRoomId);
    if (at < 0) throw new RosterEditError('That person is not on this duty.');
    if (this.indexOf(toStaffId, sessionRoomId) >= 0) {
      throw new RosterEditError('That person is already on this duty.');
    }
    const without = this.list.filter((_, i) => i !== at);
    this.mustAllow(rules.check(toStaffId, sessionRoomId, without));
    this.list[at] = { staffId: toStaffId, sessionRoomId };
    this.ops.push({ kind: 'replace', sessionRoomId, fromStaffId, toStaffId });
  }

  // Seats that still need people. Vacancies stay visible, they are never hidden.
  vacancies(): Vacancy[] {
    const out: Vacancy[] = [];
    for (const seat of this.seatById.values()) {
      const missing = seat.required - this.countOn(seat.sessionRoomId);
      if (missing > 0) out.push({ sessionRoomId: seat.sessionRoomId, missing });
    }
    return out;
  }

  isComplete(): boolean {
    return this.vacancies().length === 0;
  }

  // A deep copy with no change history. A what-if runs on a copy, so the draft stays untouched.
  clone(): DraftRoster {
    return DraftRoster.from(this.toData());
  }

  toData(): RosterData {
    return { seats: this.seats, duties: this.duties };
  }

  get isSealed(): boolean {
    return this.sealed;
  }

  // Called once the roster is published: the draft cannot be edited from then on.
  seal(): void {
    this.sealed = true;
  }

  private assertOpen(): void {
    if (this.sealed) throw new PublishedRosterError();
  }

  private requireSeat(sessionRoomId: number): Seat {
    const seat = this.seatById.get(sessionRoomId);
    if (!seat) throw new RosterEditError('That room and exam are not in this roster.');
    return seat;
  }

  private indexOf(staffId: number, sessionRoomId: number): number {
    return this.list.findIndex((d) => d.staffId === staffId && d.sessionRoomId === sessionRoomId);
  }

  private countOn(sessionRoomId: number): number {
    return this.list.filter((d) => d.sessionRoomId === sessionRoomId).length;
  }

  // Structure only: is the seat known, is the person new to it, is there room. Rules come separately.
  private checkShape(staffId: number, sessionRoomId: number): void {
    const seat = this.requireSeat(sessionRoomId);
    if (this.indexOf(staffId, sessionRoomId) >= 0) throw new RosterEditError('That person is already on this duty.');
    if (this.countOn(sessionRoomId) >= seat.required) {
      throw new RosterEditError('This room already has all its invigilators.');
    }
  }

  private mustAllow(result: RuleResult): void {
    if (!result.allowed) throw new RosterRuleError(result.reasons);
  }
}
