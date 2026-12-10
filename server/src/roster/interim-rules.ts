import type { Queryable } from '../db';
import { intervalsOverlap, splitIso } from '../time';
import { hoursOf } from './views';
import type { RuleChecker, RuleResult, Seat } from './types';

// Builds the RuleChecker for the seats of one roster.
export type RulesFactory = (q: Queryable, seats: readonly Seat[]) => Promise<RuleChecker>;

// INTERIM. Module 2 owns "may this person take this duty?" and has not delivered it yet. This stand-in
// applies the four hard rules from the brief so replacements can be checked and demonstrated now:
// no overlapping duty, not unavailable, the maximum number of duties, the maximum hours.
// When Shafaq's rule module is ready, pass it to createApp() as `rules` and delete this file.
export const interimRules: RulesFactory = async (q, seats) => {
  const people = new Map(
    (
      await q.all<{ id: number; full_name: string; max_duties: number; max_hours: number | null; active: boolean }>(
        'SELECT s.id, u.full_name, s.max_duties, s.max_hours, u.active FROM staff s JOIN users u ON u.id = s.user_id',
      )
    ).map((p) => [p.id, p]),
  );
  const gaps = new Map<number, { starts_at: string; ends_at: string }[]>();
  for (const g of await q.all<{ staff_id: number; starts_at: string; ends_at: string }>(
    'SELECT staff_id, starts_at, ends_at FROM staff_unavailability',
  )) {
    if (!gaps.has(g.staff_id)) gaps.set(g.staff_id, []);
    gaps.get(g.staff_id)!.push(g);
  }
  const seatById = new Map(seats.map((s) => [s.sessionRoomId, s]));

  const refuse = (...reasons: string[]): RuleResult => ({ allowed: false, reasons });
  const clock = (s: Pick<Seat, 'startsAt' | 'endsAt'>) => `${splitIso(s.startsAt).time} to ${splitIso(s.endsAt).time}`;

  return {
    check(staffId, sessionRoomId, duties): RuleResult {
      const seat = seatById.get(sessionRoomId);
      if (!seat) return refuse('That room and exam are not in this roster.');
      const person = people.get(staffId);
      if (!person) return refuse('That person is not on the staff list.');
      const name = person.full_name;
      const reasons: string[] = [];

      if (!person.active) reasons.push(`${name} is switched off.`);

      const gap = (gaps.get(staffId) ?? []).find((g) => intervalsOverlap(seat.startsAt, seat.endsAt, g.starts_at, g.ends_at));
      if (gap) reasons.push(`${name} is unavailable on ${splitIso(gap.starts_at).date} from ${clock({ startsAt: gap.starts_at, endsAt: gap.ends_at })}.`);

      const mine = duties
        .filter((d) => d.staffId === staffId)
        .map((d) => seatById.get(d.sessionRoomId))
        .filter((s): s is Seat => s !== undefined);
      const clash = mine.find((s) => intervalsOverlap(seat.startsAt, seat.endsAt, s.startsAt, s.endsAt));
      if (clash) reasons.push(`${name} is already on duty for ${clash.courseName}, ${clash.roomName}, ${clock(clash)}, at the same time.`);

      if (mine.length + 1 > person.max_duties) reasons.push(`${name} already has the maximum of ${person.max_duties} duties.`);

      if (person.max_hours !== null) {
        const total = mine.reduce((sum, s) => sum + hoursOf(s), 0) + hoursOf(seat);
        if (total > person.max_hours) reasons.push(`${name} would go over the maximum of ${person.max_hours} hours.`);
      }

      return reasons.length ? { allowed: false, reasons } : { allowed: true };
    },
  };
};
