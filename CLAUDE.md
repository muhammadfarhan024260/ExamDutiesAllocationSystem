# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Exam Duties Allocation System

The Software Construction lab project for Bahria University Karachi Campus (SEN-311, BSE-5B, Fall 2026). A mobile app for an examination coordinator and for invigilating staff, built with React Native, backed by a Node.js service and a database. The coordinator imports an existing exam schedule, the system assigns staff to invigilation duties under hard rules, and staff see and are told about their own published duties.

Team of three: Muhammad Farhan (02-131242-038, team leader), Shafaq Abdul Samad (02-131242-017), Ammad Ahmed (02-131242-009). Course instructor Engr. Wajiha Arif, lab instructor Engr. Muhammad Nauman. The instructor asked for a **native mobile app in React Native**, so this replaces the web version in the first proposal (kept in `docs/archive/`).

**Deadline 30 December 2026.** The demonstration is the week before the theory exam. 30 marks: proposal 5, working project 15, report (an SRS) 5, viva 5. Every member explains their own part and the whole system in the viva.

## How the author wants to work

These come from the author's BahriHub CLAUDE.md and apply here too.

**No em dashes.** Not in app copy, documents, commit messages or chat. Use commas, colons and full stops.

**Never run `git commit` or `git push`.** Ever, for any reason. Give the author the exact commands and let them run them. This is a firm rule.

**Verify the artifact, not the command that produced it.** A passing build step proves nothing. Run the tests, start the server, open the app on a device or emulator and do the scenario. Say what was checked and what could not be.

**Copy voice: natural, short, plain.** Write the way a person explains something to a colleague. No ad copy. No paragraph under a control to explain it: if a control needs one, the control is wrong.

**Ask only for decisions that change the design.** Otherwise proceed, and say what you assumed.

**Never invent a source, a name, a number or a result.** Cite only what has actually been read. Anything simulated is labelled as simulated.

## What is in this folder

- `docs/SC-Lab-CEP-Fall-2026.pdf`: the lab's project brief. The requirements below come from it. Re-read it before changing scope.
- `docs/SC-Lab-Project-Proposal.docx`: the current proposal (React Native version). `docs/archive/` holds the first web version.
- `docs/SC-courseoutline-5B-21092026-125837pm.pdf`: weekly topics (UML, prototyping, mutability, refactoring, testing, version control, sockets, DevOps, containers).
- `docs/design-system/`: the NAVCORP design system. **Read `DESIGN.md` there before building any screen.** Tokens are in `rn-theme/theme.ts`.

## Stack (from the proposal; change only with the instructors)

TypeScript everywhere. **Mobile:** React Native with Expo, React Navigation, a charting library, Expo modules for the file picker, PDF creation (`expo-print`), sharing (`expo-sharing`) and notifications. **Back end:** Node.js with Express, SQLite in development, bcrypt for passwords, token-based login, the `ws` library for WebSocket notifications, SheetJS and `csv-parse` for Excel and CSV. **Quality:** Jest, GitHub Actions, Docker for the back end. Planned layout:

```
mobile/      Expo app (screens, navigation, theme.ts, api client)
server/      Express API, database, allocation engine, WebSocket server, Jest tests
docs/        proposal, SRS, UML, design system, test evidence
.github/     workflows
```

Pin the Expo SDK and React Native versions that work together; do not upgrade them casually.

## Requirements that must not be dropped

**From the CEP, FR-01 to FR-12:** role-based login (coordinator and staff); staff records and availability; each person's maximum duties and workload restrictions; exam sessions with course, date, start and end times, room; invigilators required per room and session; automatic allocation with a documented strategy; fair distribution by total duty hours; unfilled duties identified with the constraints, never silently broken rules; validated replacement before saving; rosters by staff, date and room with each person's duty count and hours; drafts, publishing, print or export; preserved published versions and a change log with user and time.

**Our additions, FR-13 to FR-19** (the proposal says so): FR-13 timetable import from Excel or CSV with preview, errors and duplicates by row, nothing saved until confirmed; FR-14 two strategies (Fair Distribution, Least Duties First) compared side by side; FR-15 what-if simulation on a copy; FR-16 workload analytics (Low, Balanced, High); FR-17 "Find Best Replacement" with reasons; FR-18 shareable PDF duty sheets; FR-19 notification to affected staff when a published roster changes.

**Business rules:**
- No overlapping duties, even when session start times differ. Compare intervals, not start times.
- Unavailable staff are never assigned. Maximum duty limits are respected.
- A complete roster has the required invigilators for every room and session. Vacancies stay visible.
- Workload balance is an aim, not a guarantee of equal hours.
- A manual replacement must pass the same rules as an automatic allocation (one rule module, used everywhere).

**Non-functional:** permissions enforced in server logic, not only in the UI; passwords hashed with a standard library; inputs validated with clear errors that leak nothing; data persists across restarts and related changes stay consistent; readable screens; a **measurable performance target** stated in the SRS (proposed: 60 staff and 120 room-sessions in under 10 seconds per strategy run) with observed results reported.

**Required validation scenarios (demo and report):** a complete roster; partially overlapping duties; unavailable staff; staff shortage; maximum-duty limit; workload totals; a replacement that would introduce a conflict (and how the system refuses it).

**Software construction requirements:**
- **Mutability:** drafts are editable. A published roster is a read-only snapshot with a version number, enforced in code (frozen objects plus a guard that rejects updates) and covered by a test. Changes create a new version. A what-if works on a deep copy.
- **Refactoring and tests:** Jest tests for rules, permissions, invalid input, boundaries, import validation, snapshot immutability, and that the right duties appear on the right person's sheet. Keep evidence of refactoring in the history and mention it in the report.
- **Version control:** shared repository, meaningful commits from all three members.
- **Sockets:** connected staff phones are told, through a WebSocket, when their published duties are revised.
- **DevOps:** an automated build and test workflow, a Dockerfile for the server, and written setup steps that reproduce the project on another machine.

## Architecture rules

- The allocation engine is a **pure TypeScript module** with no I/O. It implements one `AllocationStrategy` interface (the Strategy pattern from the proposal). The two strategies are separate classes. A third can be added without touching anything else.
- **One rule module** answers "may this person take this duty?" for the allocator, the manual replacement check, the what-if, and the replacement ranking. Never copy a rule.
- Times are stored with their date and compared as intervals in the campus time zone.
- The API returns plain reasons for every refusal; the app shows them as written.
- Import is two steps: parse and validate (return the preview and the errors by row), then confirm and save.
- Demo data is invented and marked as invented. No real staff data goes into the repository.

## Design and UX

Use the NAVCORP design system in `docs/design-system/`. In one line: navy `#000055` on white with one cool grey family, Geist for text and Big Shoulders Display for titles, flat surfaces and small radii, motion only on press, forward buttons solid navy and caution buttons a red outline. Copy `rn-theme/theme.ts` to `mobile/src/theme.ts` and take every colour, radius and font from it. Vacancies and rule conflicts are the two places where this app adds red; `DESIGN.md` says exactly how.

## Build order

1. Scaffold `mobile/` and `server/`, load the fonts, apply the theme, set up login and the two roles.
2. Data model and data entry: staff, availability, limits, sessions, rooms, required invigilators.
3. Timetable import with preview and row errors.
4. The rule module, both strategies, the comparison, and Jest tests for all of it. Check the performance target here.
5. Replacement validation, Find Best Replacement, what-if.
6. Drafts, published snapshots, history, rosters by staff, date and room.
7. WebSocket notifications.
8. Workload analytics and PDF duty sheets.
9. GitHub Actions and Docker, then a clean-machine setup test.
10. SRS (ISO/IEC/IEEE 29148), UML (use case, context, data flow, class, activity, sequence), database design, screens, test evidence, report, viva preparation.

## Document rules (proposal, SRS, report)

Numbered headings and sub headings. Times New Roman or Arial only. Text 11 or 12 pt, headings at most 16 pt. A table of contents with page numbers. A title page with the project title and the ID numbers of all members. References for every book, paper and link. The report is a complete SRS: overview, objectives, functional and non-functional requirements, system design (UML, context and DFD, database design, screen prototypes), code explanation (methods, events, logic, evidence of refactoring), implementation and deployment, testing and results with screenshots and sample input and output, conclusion and reflection, limitations, source code location and setup guide.

## Team split (starting plan from the proposal)

- **Muhammad Farhan:** user management and exam data, timetable import, workload analytics, SRS lead, project coordination, Git workflow, CI and containers.
- **Shafaq Abdul Samad:** allocation engine and both strategies, conflict detection, roster comparison, what-if, Find Best Replacement.
- **Ammad Ahmed:** roster drafts, versioning and immutable snapshots, change history, replacement validation, notifications, duty sheets and CSV export.
- All three: their own screens, their own tests, their own UML and SRS sections.

## Environment notes

- Windows. D: had about 18.8 GB free on 29 Nov 2026, enough for the project and `node_modules`. The Android SDK and emulator are large, so keep their caches (Gradle, npm) on C: and prefer a physical phone over an emulator. Check free space before big installs. Do not put build output in git.
- Commands to add here once the projects exist: install, start the server, run the Jest tests, start Expo, build the container.

## Definition of done for any feature

The rule or screen works for the scenario it was built for, a Jest test covers it (including an invalid and a boundary case), it was run for real in the app or against the server, the design follows `DESIGN.md`, and the author has the commit commands.
