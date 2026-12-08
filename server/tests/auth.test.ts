import request from 'supertest';
import { createApp } from '../src/app';
import { openDb, seedDemoUsers, DEMO_USERS } from '../src/db';

const coordinator = DEMO_USERS[0];
const staff = DEMO_USERS[1];

function setup() {
  const db = openDb(':memory:');
  seedDemoUsers(db, 4); // low cost rounds keep the tests fast
  return createApp(db, 'test-secret');
}

async function tokenFor(app: ReturnType<typeof setup>, u: { username: string; password: string }) {
  const res = await request(app).post('/auth/login').send({ username: u.username, password: u.password });
  return res.body.token as string;
}

describe('login', () => {
  const app = setup();

  it('signs in a coordinator and returns the role', async () => {
    const res = await request(app).post('/auth/login').send({ username: coordinator.username, password: coordinator.password });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('coordinator');
    expect(typeof res.body.token).toBe('string');
    expect(JSON.stringify(res.body)).not.toContain('password');
  });

  it('signs in a staff member and returns the role', async () => {
    const res = await request(app).post('/auth/login').send({ username: staff.username, password: staff.password });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('staff');
  });

  it('accepts the username in any letter case', async () => {
    const res = await request(app).post('/auth/login').send({ username: 'COORDINATOR', password: coordinator.password });
    expect(res.status).toBe(200);
  });

  it('gives the same message for a wrong password and an unknown user', async () => {
    const wrongPassword = await request(app).post('/auth/login').send({ username: 'staff', password: 'nope' });
    const unknownUser = await request(app).post('/auth/login').send({ username: 'nobody', password: 'nope' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownUser.body);
  });

  it('rejects empty and missing fields with a clear message', async () => {
    const empty = await request(app).post('/auth/login').send({ username: '', password: '' });
    const missing = await request(app).post('/auth/login').send({});
    expect(empty.status).toBe(400);
    expect(missing.status).toBe(400);
    expect(empty.body.error).toBeTruthy();
  });

  it('rejects a whitespace only username', async () => {
    const res = await request(app).post('/auth/login').send({ username: '   ', password: 'x' });
    expect(res.status).toBe(400);
  });

  it('rejects an over long password', async () => {
    const res = await request(app).post('/auth/login').send({ username: 'staff', password: 'x'.repeat(129) });
    expect(res.status).toBe(400);
  });

  it('answers malformed JSON with a plain message and no stack', async () => {
    const res = await request(app).post('/auth/login').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at |node_modules/);
  });
});

describe('permissions are enforced on the server', () => {
  const app = setup();

  it('lets a coordinator reach a coordinator route', async () => {
    const token = await tokenFor(app, coordinator);
    const res = await request(app).get('/coordinator/ping').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it('refuses a staff token on a coordinator route with 403', async () => {
    const token = await tokenFor(app, staff);
    const res = await request(app).get('/coordinator/ping').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('refuses a request with no token with 401', async () => {
    const res = await request(app).get('/coordinator/ping');
    expect(res.status).toBe(401);
  });

  it('refuses a tampered token', async () => {
    const token = await tokenFor(app, staff);
    const res = await request(app).get('/me').set('Authorization', `Bearer ${token}x`);
    expect(res.status).toBe(401);
  });

  it('returns the signed in profile from /me', async () => {
    const token = await tokenFor(app, staff);
    const res = await request(app).get('/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('staff');
  });
});
