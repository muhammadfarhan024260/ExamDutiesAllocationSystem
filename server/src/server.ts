import { createApp } from './app';
import { openDb, seedDemoData, seedDemoUsers } from './db';

const secret = process.env.JWT_SECRET ?? 'dev-only-secret-change-me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production.');
}

const db = openDb();
seedDemoUsers(db);
seedDemoData(db);

const port = Number(process.env.PORT ?? 3000);
// 0.0.0.0 so a phone on the same Wi-Fi can reach the server.
createApp(db, secret).listen(port, '0.0.0.0', () => {
  console.log(`Server listening on port ${port}`);
});
