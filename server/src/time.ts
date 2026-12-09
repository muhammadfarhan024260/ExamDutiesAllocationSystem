// All times are campus time (Asia/Karachi, UTC+05:00, no daylight saving).
// They are stored as full ISO timestamps with this fixed offset, so two strings
// compare as the intervals they describe. The allocator's overlap rule uses intervalsOverlap.

export const CAMPUS_TZ = 'Asia/Karachi';
export const CAMPUS_OFFSET = '+05:00';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/; // 24-hour clock

export function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function localToIso(date: string, time: string): string {
  return `${date}T${time}:00${CAMPUS_OFFSET}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayStart(date: string): string {
  return localToIso(date, '00:00');
}

// Date and time of day of a stored timestamp, in campus time.
export function splitIso(iso: string): { date: string; time: string } {
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

// Postgres sends a timestamptz as text such as "2026-12-14 04:00:00+00", in whatever time zone the
// connection uses. This turns it back into the campus time stamp the rest of the code works with.
const PG_TIMESTAMPTZ_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([+-])(\d{2})(?::?(\d{2}))?$/;

export function pgTimestampToCampusIso(text: string): string {
  const m = PG_TIMESTAMPTZ_RE.exec(text);
  if (!m) throw new Error(`Unexpected time stamp from the database: ${text}`);
  const [, y, mo, d, h, mi, s, sign, oh, om] = m;
  const offsetMinutes = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om ?? 0));
  const utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)) - offsetMinutes * 60_000;
  const campus = new Date(utc + 5 * 60 * 60_000); // campus is UTC+05:00 all year
  return `${campus.toISOString().slice(0, 19)}${CAMPUS_OFFSET}`;
}

// Two intervals overlap when each starts before the other ends.
// Touching is allowed: one ending at 12:00 and another starting at 12:00 do not overlap.
export function intervalsOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return Date.parse(aStart) < Date.parse(bEnd) && Date.parse(bStart) < Date.parse(aEnd);
}
