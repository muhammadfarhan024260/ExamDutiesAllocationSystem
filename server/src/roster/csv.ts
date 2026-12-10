import { seatViews } from './views';
import type { RosterData } from './types';

// One cell. A spreadsheet runs a cell that starts with = + - or @ as a formula, and names are typed
// in by people, so such a cell gets a quote in front. Quotes, commas and line breaks are escaped.
export function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const HEADER = ['Date', 'Start', 'End', 'Course code', 'Course', 'Room', 'Invigilator', 'Hours'];

// The roster as CSV: one row for each person on each duty, and one row marked VACANT for each missing person,
// so vacancies are never left out.
export function rosterCsv(data: RosterData, names: ReadonlyMap<number, string>): string {
  const rows: (string | number | null)[][] = [HEADER];
  for (const seat of seatViews(data, names)) {
    const base = [seat.date, seat.start, seat.end, seat.courseCode, seat.courseName, seat.roomName];
    for (const person of seat.staff) rows.push([...base, person.name, seat.hours]);
    for (let i = 0; i < seat.missing; i++) rows.push([...base, 'VACANT', seat.hours]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
