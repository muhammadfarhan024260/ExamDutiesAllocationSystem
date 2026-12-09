// Every message here is written to be shown to the user as it is.

// A rule said no. `reasons` holds the plain reason for each rule that failed.
export class RosterRuleError extends Error {
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super(reasons.join(' '));
    this.name = 'RosterRuleError';
    this.reasons = reasons;
  }
}

// The edit does not make sense for this roster (unknown room, seat already full, and so on).
export class RosterEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RosterEditError';
  }
}

// Someone tried to change a published roster. Published versions are never edited:
// a change makes a new version instead.
export class PublishedRosterError extends Error {
  constructor(message = 'This roster is published and cannot be edited. A change makes a new version.') {
    super(message);
    this.name = 'PublishedRosterError';
  }
}
