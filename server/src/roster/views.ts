import { splitIso } from '../time';
import type { Duty, RosterData, Seat } from './types';

// Hours of one duty: the length of the exam, in hours, to two decimals.
export function hoursOf(seat: Pick<Seat, 'startsAt' | 'endsAt'>): number {
  const hours = (Date.parse(seat.endsAt) - Date.parse(seat.startsAt)) / 3_600_000;
  return Math.round(hours * 100) / 100;
}

export interface DutyItem {
  sessionRoomId: number;
  courseName: string;
  courseCode: string | null;
  roomName: string;
  date: string;
  start: string;
  end: string;
  hours: number;
}

export interface StaffView {
  staffId: number;
  name: string;
  duties: number;
  hours: number;
  items: DutyItem[];
}

export interface SeatView extends DutyItem {
  required: number;
  staff: { staffId: number; name: string }[];
  missing: number;
}

export interface DateView {
  date: string;
  seats: SeatView[];
}

export interface RoomView {
  roomName: string;
  seats: SeatView[];
}

function item(seat: Seat): DutyItem {
  const from = splitIso(seat.startsAt);
  return {
    sessionRoomId: seat.sessionRoomId,
    courseName: seat.courseName,
    courseCode: seat.courseCode,
    roomName: seat.roomName,
    date: from.date,
    start: from.time,
    end: splitIso(seat.endsAt).time,
    hours: hoursOf(seat),
  };
}

const byTime = (a: Seat, b: Seat) => a.startsAt.localeCompare(b.startsAt) || a.roomName.localeCompare(b.roomName) || a.sessionRoomId - b.sessionRoomId;

function seatViews(data: RosterData, names: ReadonlyMap<number, string>): SeatView[] {
  return [...data.seats].sort(byTime).map((seat) => {
    const staff = data.duties
      .filter((d) => d.sessionRoomId === seat.sessionRoomId)
      .map((d) => ({ staffId: d.staffId, name: names.get(d.staffId) ?? `Staff ${d.staffId}` }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { ...item(seat), required: seat.required, staff, missing: Math.max(0, seat.required - staff.length) };
  });
}

// Each person's duties, with their duty count and total hours. People with no duty are not listed.
export function byStaff(data: RosterData, names: ReadonlyMap<number, string>): StaffView[] {
  const seatById = new Map(data.seats.map((s) => [s.sessionRoomId, s]));
  const grouped = new Map<number, Seat[]>();
  for (const d of data.duties as readonly Duty[]) {
    const seat = seatById.get(d.sessionRoomId);
    if (!seat) continue;
    if (!grouped.has(d.staffId)) grouped.set(d.staffId, []);
    grouped.get(d.staffId)!.push(seat);
  }
  return [...grouped.entries()]
    .map(([staffId, seats]) => {
      const items = seats.sort(byTime).map(item);
      const hours = Math.round(items.reduce((sum, i) => sum + i.hours, 0) * 100) / 100;
      return { staffId, name: names.get(staffId) ?? `Staff ${staffId}`, duties: items.length, hours, items };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function byDate(data: RosterData, names: ReadonlyMap<number, string>): DateView[] {
  const days = new Map<string, SeatView[]>();
  for (const view of seatViews(data, names)) {
    if (!days.has(view.date)) days.set(view.date, []);
    days.get(view.date)!.push(view);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, seats]) => ({ date, seats }));
}

export function byRoom(data: RosterData, names: ReadonlyMap<number, string>): RoomView[] {
  const rooms = new Map<string, SeatView[]>();
  for (const view of seatViews(data, names)) {
    if (!rooms.has(view.roomName)) rooms.set(view.roomName, []);
    rooms.get(view.roomName)!.push(view);
  }
  return [...rooms.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([roomName, seats]) => ({ roomName, seats }));
}

export { seatViews };
