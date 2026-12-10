import request from 'supertest';
import { createApp } from '../src/app';
import { DEMO_USERS, seedDemoUsers, type Db } from '../src/db';
import { openMemoryDb } from './pglite-db';

// One in-memory Postgres per test file, emptied before each test. Starting a new one every time would be slow.
let shared: Promise<Db> | undefined;

export async function closeShared(): Promise<void> {
  if (shared) await (await shared).close();
  shared = undefined;
}

export async function setup() {
  shared ??= openMemoryDb();
  const db = await shared;
  await db.exec('TRUNCATE users, staff, staff_unavailability, rooms, exam_sessions, session_rooms, rosters, roster_seats, roster_duties, roster_versions, roster_version_seats, roster_version_duties, roster_changes, notifications RESTART IDENTITY CASCADE');
  await seedDemoUsers(db, 4); // low cost rounds keep the tests fast
  return { db, app: createApp(db, 'test-secret') };
}

export type App = Awaited<ReturnType<typeof setup>>['app'];

export async function login(app: App, username: string, password: string): Promise<string> {
  const res = await request(app).post('/auth/login').send({ username, password });
  return res.body.token as string;
}

export const coordinatorToken = (app: App) => login(app, DEMO_USERS[0].username, DEMO_USERS[0].password);

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export const staffBody = (over: Record<string, unknown> = {}) => ({
  fullName: 'Test Teacher (invented)',
  username: 'test-teacher',
  password: 'a-long-password',
  department: 'Software Engineering',
  maxDuties: 4,
  ...over,
});

export async function addStaff(app: App, token: string, over: Record<string, unknown> = {}) {
  const res = await request(app).post('/staff').set(auth(token)).send(staffBody(over));
  return res;
}

export async function addRoom(app: App, token: string, name: string, capacity?: number) {
  const res = await request(app).post('/rooms').set(auth(token)).send({ name, capacity });
  return res.body as { id: number; name: string };
}
