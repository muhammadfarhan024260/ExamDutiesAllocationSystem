import type { Duty, RuleChecker, RuleResult, Seat } from '../src/roster';
import { intervalsOverlap, localToIso } from '../src/time';

export const DAY = '2026-12-14';
export const at = (hhmm: string) => localToIso(DAY, hhmm);

export function seat(sessionRoomId: number, from: string, to: string, required = 2): Seat {
  return {
    sessionRoomId,
    sessionId: sessionRoomId * 10,
    courseName: `Course ${sessionRoomId} (invented)`,
    courseCode: `XXX-00${sessionRoomId}`,
    roomName: `Room ${sessionRoomId}`,
    startsAt: at(from),
    endsAt: at(to),
    required,
  };
}

// Test doubles for Module 2's rule module. The real rules are not copied here.
export const allowAll: RuleChecker = { check: () => ({ allowed: true }) };

export function denyAll(...reasons: string[]): RuleChecker {
  return { check: () => ({ allowed: false, reasons }) };
}

// Refuses a person who is on another duty at an overlapping time (it uses the real intervalsOverlap),
// or who is in `unavailable`. Enough to show how the roster reacts to a refusal.
export function conflictRules(seats: readonly Seat[], unavailable: number[] = []): RuleChecker {
  const byId = new Map(seats.map((s) => [s.sessionRoomId, s]));
  return {
    check(staffId: number, sessionRoomId: number, duties: readonly Duty[]): RuleResult {
      const reasons: string[] = [];
      if (unavailable.includes(staffId)) reasons.push('That person is unavailable.');
      const want = byId.get(sessionRoomId)!;
      const clash = duties.some((d) => {
        if (d.staffId !== staffId) return false;
        const other = byId.get(d.sessionRoomId)!;
        return intervalsOverlap(want.startsAt, want.endsAt, other.startsAt, other.endsAt);
      });
      if (clash) reasons.push('That person is already on duty at that time.');
      return reasons.length ? { allowed: false, reasons } : { allowed: true };
    },
  };
}
