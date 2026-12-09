# Ammad's work

Module 3: Roster Management, Notifications and Reporting. This file says what is done, where it is, and what the
rest of the team needs to know. Last updated 9 December 2026.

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

Server tests in total: 109 pass (`cd server && npm test`).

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
- The roster code never copies a rule. Until your module exists the tests use stand-ins.

## Next (my side)

1. Migration 3: roster tables (drafts, assignments, published versions, change log, notifications).
   Published versions get a database trigger that rejects any update or delete.
2. Roster routes: create a draft, edit it, publish, list versions, read history, and views by staff, date and room.
3. Replacement check route, using the rule checker above.
4. WebSocket notifications, stored so offline staff see them later.
5. CSV export and PDF duty sheets.
6. Mobile screens: Roster, My duties, Notices.

## Needs agreement

- **Migration numbers:** I take 3 for the roster tables. Shafaq, please take 4 or tell me if you need 3.
- **Shared database:** if two branches have a different migration 3 and both run against one shared database,
  the second one is silently skipped. Use your own development database, and keep the shared Supabase project
  for `main` and the demo.
