import cors from 'cors';
import express from 'express';
import { makeAuth } from './auth';
import type { Db, UserRow } from './db';
import { HttpError } from './http';
import { ruleChecker, type RulesFactory } from './allocation/rules';
import { PublishedRosterError, RosterEditError, RosterRuleError } from './roster';
import { allocationRoutes } from './routes/allocation';
import { rosterRoutes } from './routes/rosters';
import { roomRoutes } from './routes/rooms';
import { sessionRoutes } from './routes/sessions';
import { staffRoutes } from './routes/staff';

// `rules` answers "may this person take this duty?" for roster edits.
export function createApp(db: Db, jwtSecret: string, options: { rules?: RulesFactory } = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const auth = makeAuth(db, jwtSecret);
  const { login, requireAuth, requireRole } = auth;

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/auth/login', login);

  app.get('/me', requireAuth, async (req, res) => {
    const row = await db.get<Pick<UserRow, 'id' | 'username' | 'full_name' | 'role'>>(
      'SELECT id, username, full_name, role FROM users WHERE id = $1',
      [req.user!.id],
    );
    if (!row) {
      res.status(401).json({ error: 'Please sign in again.' });
      return;
    }
    res.json({ id: row.id, username: row.username, fullName: row.full_name, role: row.role });
  });

  // Coordinator only. Later steps hang staff, sessions and allocation routes off this guard.
  app.get('/coordinator/ping', requireAuth, requireRole('coordinator'), (_req, res) => {
    res.json({ ok: true });
  });

  app.use(staffRoutes(db, auth));
  app.use(roomRoutes(db, auth));
  app.use(sessionRoutes(db, auth));
  app.use(rosterRoutes(db, auth, options.rules ?? ruleChecker));
  app.use(allocationRoutes(db, auth));

  // Malformed JSON and other unexpected errors: a plain message, no stack trace.
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // A roster rule said no: the plain reasons go back as written, with 409 for "this conflicts".
    if (err instanceof RosterRuleError) {
      res.status(409).json({ error: err.message, reasons: err.reasons });
      return;
    }
    if (err instanceof PublishedRosterError) {
      res.status(409).json({ error: err.message });
      return;
    }
    if (err instanceof RosterEditError) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    // Two requests raced past a "is it taken?" check and the database's unique rule caught the second.
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'That already exists.' });
      return;
    }
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status >= 500) console.error(err); // for the person running the server; the app only gets the plain message
    res.status(status).json({ error: status === 400 ? 'The request could not be read.' : 'Something went wrong.' });
  });

  return app;
}
