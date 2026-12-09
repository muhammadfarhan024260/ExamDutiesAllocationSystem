// Plain data types for rosters. This folder has no database, no Express and no I/O,
// so every rule in it can be tested on its own.

// One room used by one exam. It needs `required` invigilators. This is the same
// unit as a row in `session_rooms`. A seat carries its own copy of the exam details,
// so a published roster still reads correctly if the exam is edited later.
export interface Seat {
  sessionRoomId: number;
  sessionId: number;
  courseName: string;
  courseCode: string | null;
  roomName: string;
  startsAt: string; // campus time stamp, see time.ts
  endsAt: string;
  required: number;
}

// One person on one seat.
export interface Duty {
  sessionRoomId: number;
  staffId: number;
}

export interface RosterData {
  seats: readonly Seat[];
  duties: readonly Duty[];
}

export type RuleResult = { allowed: true } | { allowed: false; reasons: string[] };

// The single "may this person take this duty?" question. The allocator, the manual
// replacement check, the what-if and the replacement ranking all ask it, so the rules
// live in one module (Module 2) and are never copied here.
// `duties` is the roster as it stands before the duty is added.
export interface RuleChecker {
  check(staffId: number, sessionRoomId: number, duties: readonly Duty[]): RuleResult;
}

export type ChangeOp =
  | { kind: 'publish' }
  | { kind: 'assign'; sessionRoomId: number; staffId: number }
  | { kind: 'unassign'; sessionRoomId: number; staffId: number }
  | { kind: 'replace'; sessionRoomId: number; fromStaffId: number; toStaffId: number };

// One line of the change log: who, when, which version it produced, and what changed.
export interface ChangeEntry {
  readonly version: number;
  readonly userId: number;
  readonly at: string;
  readonly op: Readonly<ChangeOp>;
}

// A published roster. Read-only: it is deep frozen when it is made.
export interface PublishedSnapshot {
  readonly version: number;
  readonly publishedBy: number;
  readonly publishedAt: string;
  readonly seats: readonly Readonly<Seat>[];
  readonly duties: readonly Readonly<Duty>[];
}

export interface Vacancy {
  sessionRoomId: number;
  missing: number;
}
