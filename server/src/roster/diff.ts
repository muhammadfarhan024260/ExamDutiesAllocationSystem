import { splitIso } from '../time';
import type { RosterData, Seat } from './types';

// What changed for one person between two versions of a roster.
export interface DutyChange {
  staffId: number;
  added: Seat[];
  removed: Seat[];
}

// The people whose duties differ between two versions. They are the ones to notify.
export function dutyChanges(prev: RosterData, next: RosterData): DutyChange[] {
  const prevSeats = new Map(prev.seats.map((s) => [s.sessionRoomId, s]));
  const nextSeats = new Map(next.seats.map((s) => [s.sessionRoomId, s]));
  const prevByStaff = group(prev);
  const nextByStaff = group(next);
  const staffIds = [...new Set([...prevByStaff.keys(), ...nextByStaff.keys()])].sort((a, b) => a - b);

  const out: DutyChange[] = [];
  for (const staffId of staffIds) {
    const before = prevByStaff.get(staffId) ?? new Set<number>();
    const after = nextByStaff.get(staffId) ?? new Set<number>();
    const added = [...after].filter((id) => !before.has(id)).map((id) => nextSeats.get(id)!);
    const removed = [...before].filter((id) => !after.has(id)).map((id) => prevSeats.get(id)!);
    if (added.length || removed.length) out.push({ staffId, added, removed });
  }
  return out;
}

// Short, plain lines for a notification.
export function noticeLines(change: DutyChange): string[] {
  return [
    ...change.added.map((s) => `New duty: ${describe(s)}.`),
    ...change.removed.map((s) => `Duty removed: ${describe(s)}.`),
  ];
}

function describe(seat: Seat): string {
  const start = splitIso(seat.startsAt);
  const end = splitIso(seat.endsAt);
  return `${seat.courseName}, ${seat.roomName}, ${start.date} ${start.time} to ${end.time}`;
}

function group(data: RosterData): Map<number, Set<number>> {
  const map = new Map<number, Set<number>>();
  for (const d of data.duties) {
    if (!map.has(d.staffId)) map.set(d.staffId, new Set());
    map.get(d.staffId)!.add(d.sessionRoomId);
  }
  return map;
}
