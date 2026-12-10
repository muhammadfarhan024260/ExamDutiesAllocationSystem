# Ammad's work

Module 3: Roster Management, Notifications and Reporting. This file says what is done, where it is, and what the
rest of the team needs to know. Last updated 10 December 2026.

## Done

### 1. Database moved from SQLite to PostgreSQL on Supabase (merged, PR #2)

All of Module 1's server code was converted, and the API responses did not change.

- `server/src/db.ts`: connects with the `pg` library using `DATABASE_URL`. Routes call `db.all`, `db.get`,
  `db.run` and `db.transaction`, with `$1, $2` placeholders, and every query is awaited.
- `server/src/migrations.ts`: Postgres migrations, applied automatically on start, listed in `schema_migrations`.
  Migrations 1 and 2 are the old ones translated. **The next free migration number is 3.**
- Times are `timestamptz` in the database and come back to the code as campus `+05:00` strings, so `time.ts`
  and the route code work as before.
- Row level security is on for every table. Supabase serves `public` tables to anyone with the anon key, so
  **every new table must `ENABLE ROW LEVEL SECURITY` in its own migration**. A test fails if one is missed.
- `.env.example` in the project root lists the settings. Copy it to `.env`. Never commit `.env`.
- `README.md` was added and explains the database change.
- The tests run PostgreSQL in memory (PGlite), so `npm test` needs no Supabase account and no Docker.

### 2. Roster domain (pushed on `module3/roster-management`, not merged yet)

Pure TypeScript in `server/src/roster/`. It has no database and no Express, so it is easy to test.

| File | What it does |
|---|---|
| `types.ts` | `Seat` (one room in one exam, needing N invigilators), `Duty`, `PublishedSnapshot`, `ChangeEntry`, `RuleChecker` |
| `draft.ts` | `DraftRoster`: an editable roster. `assign`, `unassign` and `replace` are checked by the rules first. A refused change leaves the draft untouched. Also vacancies and `clone()` for what-if. |
| `book.ts` | `RosterBook`: the life of one roster. `publish()` makes a frozen version 1 and seals the draft. `revise()` copies the latest version, applies a change and publishes the next version. Old versions are never changed. Every change adds a log entry with user, time and version. |
| `diff.ts` | Which staff are affected by a change, and short notice text for them. |
| `errors.ts`, `freeze.ts` | Plain-message errors, and the deep freeze. |

Tests: `server/tests/roster-*.test.ts`, 45 tests. They cover frozen snapshots, a sealed draft refusing edits,
versioning, refused conflicting replacements leaving no version or log entry behind, all-or-nothing revisions,
the change log, and invalid and boundary input. I also switched the freezing off for a moment to check that the
immutability tests fail without it.

### 3. Roster tables, routes, views and export (branch `module3/roster-tables`)

**Migration 3** adds `rosters`, the draft (`roster_seats`, `roster_duties`), the published versions
(`roster_versions`, `roster_version_seats`, `roster_version_duties`), `roster_changes` and `notifications`.
Row level security is on for all of them. The version tables and the change log have database triggers that
reject any update or delete, so a published roster is read-only in Postgres as well as in the code.
A draft keeps its own copy of the exams, so editing the timetable later does not silently change a roster.

**Routes** (all coordinator only unless noted):

| Route | What it does |
|---|---|
| `POST /rosters`, `GET /rosters`, `GET /rosters/:id` | Make a draft from the timetable, list, read. Vacancies stay visible. |
| `POST /rosters/:id/duties` | Add a person. A draft is edited. A published roster gets a new version. |
| `DELETE /rosters/:id/duties/:sessionRoomId/:staffId` | Remove a person, same rule. |
| `POST /rosters/:id/replace` | Replace a person. The new person must pass the rules, or nothing is saved. |
| `POST /rosters/:id/publish` | Publish the draft as version 1. |
| `GET /rosters/:id/versions`, `/versions/:n`, `/history` | Every version as it was, and who changed what and when. |
| `GET /rosters/:id/view?by=staff\|date\|room&version=n` | Duty count and total hours by person, or the roster by date or room. |
| `GET /rosters/:id/export.csv` | CSV with a `VACANT` row for each missing person. |
| `GET /me/duties` (staff) | The signed in staff member's own duties, from the latest published versions. |
| `GET /me/notifications`, `POST /me/notifications/:id/read` (any user) | Notices for the signed in user, and marking one read. |

A refused edit returns 409 with the plain reasons, for example
`{"error": "...", "reasons": ["Bilal Raza is unavailable on 2026-12-14 from 08:00 to 09:30."]}`, and saves nothing:
no version, no log line, no notice. Each edit is one transaction and the roster row is locked, so two edits at
the same moment cannot take the same version number.

A published edit also writes one notice per affected person (the one who left and the one who arrived).
The WebSocket push is still to do; the notices are already stored for it.

Tests: `server/tests/rosters.test.ts` (49, through the API) and `roster-views.test.ts` (14). They cover the
required scenarios: a conflicting replacement and how it is refused, overlapping times with different start
times, an unavailable person, the maximum duties and hours, workload totals, and the read-only triggers.

Server tests in total: 172 pass (`cd server && npm test`).

## For Shafaq (Module 2): the rule checker I need

The roster code asks one question, and your rule module should answer it. The interface is in
`server/src/roster/types.ts`:

```ts
interface RuleChecker {
  check(staffId: number, sessionRoomId: number, duties: readonly Duty[]): RuleResult;
}
type RuleResult = { allowed: true } | { allowed: false; reasons: string[] };
```

- `duties` is the roster as it stands before this person is added. For a replacement it is the roster without
  the person who is leaving.
- `reasons` are plain sentences. They are shown to the coordinator as written.
- Use `intervalsOverlap` from `server/src/time.ts`, so overlapping times are compared as intervals.
- The roster code never copies a rule. Until your module exists the API uses a clearly marked **interim**
  stand-in, `server/src/roster/interim-rules.ts`, that applies the four hard rules (no overlap, unavailable,
  maximum duties, maximum hours). When your module is ready, pass it to `createApp(db, secret, { rules })`
  and delete that file. A test already shows another rule module plugging in this way.
- The factory type is `RulesFactory` in `interim-rules.ts`: it gets the roster's seats and returns a `RuleChecker`.

### Saving your allocation into a roster

You do not need to touch my tables. After your strategy has produced duties, call this (a service function,
`server/src/roster/service.ts`):

```ts
await applyAllocation(db, rosterId, rulesFor, duties); // duties: { staffId, sessionRoomId }[]
```

- It replaces the duties of a **draft** in one transaction. A published roster is refused (409): those change
  one duty at a time, so every change is logged and the affected staff are told.
- Each duty goes through the same `RuleChecker` as a manual edit, in the order given. If one is refused,
  nothing is saved and the refusal comes back with its reasons. So the allocator cannot save what a person
  could not have saved by hand.
- Seats you leave unfilled stay as visible vacancies. Say why in your own report, with the constraints.
- There is also a route for it, `PUT /rosters/:id/allocation` with `{ "duties": [...] }` (coordinator only).
- To read the draft for your engine: `const data = (await loadDraft(db, rosterId)).toData()` gives `seats` and
  `duties` (`store.ts`).

### What-if and Find Best Replacement

- **What-if (FR-15):** `draft.clone()` is a deep copy with no change history. Run your strategy on the copy;
  the real draft is untouched. Only call `applyAllocation` if the coordinator accepts it.
- **Find Best Replacement (FR-17):** for a duty being replaced, call `rules.check(candidateId, sessionRoomId, dutiesWithoutTheLeavingPerson)`
  for each candidate. That is exactly what `draft.replace(...)` does when the coordinator confirms, so the
  list you show and the check that saves can never disagree. The ranking is yours.

## Next (my side)

1. WebSocket push of notifications to connected staff (the notices are already stored).
2. PDF duty sheets by staff, room and date, shared or printed from the phone.
3. Mobile screens: Roster (draft, publish, history, replace), My duties, Notices.
4. My SRS and UML sections, and the test evidence and screenshots for Module 3.

## Needs agreement

- **Migration numbers:** I have taken 3 for the roster tables. **The next free number is 4.** Shafaq, please take it.
- **Shared database:** if two branches have a different migration 3 and both run against one shared database,
  the second one is silently skipped. Use your own development database, and keep the shared Supabase project
  for `main` and the demo.
