import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { NextFunction, Request, Response } from 'express';
import type { Db, Role, UserRow } from './db';

export interface AuthUser {
  id: number;
  role: Role;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

const TOKEN_LIFETIME = '12h';

// One generic message for every login failure, so the response never says which field was wrong.
const LOGIN_FAILED = 'Wrong username or password.';

const loginBody = z.object({
  username: z.string().trim().min(1, 'Enter your username.').max(64),
  password: z.string().min(1, 'Enter your password.').max(128),
});

// A real hash to compare against when the username does not exist, so timing does not reveal it.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export function makeAuth(db: Db, secret: string) {
  function login(req: Request, res: Response): void {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }
    const { username, password } = parsed.data;
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
    const ok = bcrypt.compareSync(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      res.status(401).json({ error: LOGIN_FAILED });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'This account is switched off. Ask the coordinator.' });
      return;
    }
    const token = jwt.sign({ sub: String(user.id), role: user.role }, secret, { expiresIn: TOKEN_LIFETIME });
    res.json({ token, user: { id: user.id, username: user.username, fullName: user.full_name, role: user.role } });
  }

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    try {
      const payload = jwt.verify(token, secret) as unknown as { sub: string };
      // Read the role from the database each time, so a deactivated or changed account takes effect at once.
      const row = db.prepare('SELECT id, role, active FROM users WHERE id = ?').get(Number(payload.sub)) as
        | { id: number; role: Role; active: number }
        | undefined;
      if (!row || !row.active) throw new Error('inactive');
      req.user = { id: row.id, role: row.role };
      next();
    } catch {
      res.status(401).json({ error: 'Please sign in again.' });
    }
  }

  function requireRole(...roles: Role[]) {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!req.user || !roles.includes(req.user.role)) {
        res.status(403).json({ error: 'You do not have permission to do this.' });
        return;
      }
      next();
    };
  }

  return { login, requireAuth, requireRole };
}
