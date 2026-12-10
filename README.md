# Exam Duties Allocation System

Software Construction lab project (SEN-311, BSE-5B, Fall 2026), Bahria University Karachi Campus.

A mobile app for an examination coordinator and for invigilating staff. The coordinator imports an exam
schedule, the system assigns staff to invigilation duties under hard rules, and staff see and are told
about their own published duties.

Team: Muhammad Farhan (team leader), Shafaq Abdul Samad, Ammad Ahmed.
Course instructor: Engr. Wajiha Arif. Lab instructor: Engr. Muhammad Nauman.

## Stack

| Part | Technology |
|---|---|
| Mobile app | React Native with Expo, React Navigation, TypeScript |
| Back end | Node.js 22, Express 5, TypeScript, zod, bcrypt, JSON Web Tokens |
| Database | **PostgreSQL on Supabase**, through the `pg` library |
| Tests | Jest, supertest, PGlite (PostgreSQL in memory) |

## Database: Supabase (changed from SQLite)

The first plan used SQLite for development. On 9 December 2026 the team moved to **PostgreSQL hosted on
Supabase**, so all three of us share one database and the project uses a database that is used in industry.

- The server connects straight to Postgres with `DATABASE_URL`. It does **not** use Supabase Auth or the
  Supabase client: login is our own (bcrypt and a token), as the project requires.
- Schema changes are migrations in `server/src/migrations.ts`, applied automatically when the server starts.
- **Every new table must turn on row level security in its migration.** Supabase serves `public` tables to
  anyone who holds the anon key. With row level security on and no policies they see nothing. The server
  connects as the database owner, which is not affected.
- The tests need no Supabase account and no Docker. They run PostgreSQL in memory (PGlite) with the same
  migrations.

### Set up your own Supabase connection

1. Create a Supabase account and a project (or use the shared project the team leader created).
2. Copy `.env.example` to `.env` in the project root.
3. In the Supabase dashboard, press **Connect** and copy the **Session pooler** connection string into
   `DATABASE_URL`. Put your database password in place of `[YOUR-PASSWORD]`.
4. Optionally fill in `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from Project Settings, API Keys.
5. Never commit `.env`. Never put `SUPABASE_SECRET_KEY` in `mobile/`: it bypasses every security rule.

## Run it

Server (from `server/`):

```bash
npm install
npm run dev        # start with auto reload, applies migrations and seeds invented demo data
npm test           # all tests, no database needed
npm run typecheck
```

Demo logins (invented, created on first start): `coordinator` / `demo-coordinator-1` and
`staff` / `demo-staff-1`.

Mobile (from `mobile/`):

```bash
npm install
cp .env.example .env     # set EXPO_PUBLIC_API_URL to your PC's address on the Wi-Fi, not localhost
npx expo start
```

More setup detail, including building an APK, is in `CLAUDE.md`.

## Layout

```
mobile/    Expo app (screens, navigation, theme, API client)
server/    Express API, migrations, roster domain, Jest tests
docs/      proposal, requirements brief, design system
.env.example   settings the server needs (copy to .env)
```

## How we work

- One branch per module or task, named like `module1/...`, `module3/...` or `chore/...`.
- Nothing is pushed straight to `main`. Open a pull request and ask a teammate to review it.
- Small commits with a clear message, such as `feat(server): add roster snapshot table`.
- Every member commits from their own GitHub account.

## Modules

1. **User management and exam data** (Muhammad Farhan): logins and roles, staff, availability, rooms, exam
   sessions, timetable import, workload analytics.
2. **Duty allocation and optimization** (Shafaq Abdul Samad): allocation engine and strategies, conflict
   rules, what-if, replacement suggestions.
3. **Roster management, notifications and reporting** (Ammad Ahmed): drafts, published versions, change
   history, replacement checks, notifications, PDF and CSV duty sheets.
