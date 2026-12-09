import { PGlite } from '@electric-sql/pglite';
import { INT8_OID, TIMESTAMPTZ_OID, type Db, type Queryable } from '../src/db';
import { migrate } from '../src/migrations';
import { pgTimestampToCampusIso } from '../src/time';

// PGlite is PostgreSQL itself running inside the test process. The tests use it so they need no
// Supabase account, no Docker and no network, and still run the real SQL and the real migrations.

function wrap(q: Pick<PGlite, 'query' | 'exec'>): Queryable {
  return {
    async all(sql, params) {
      return (await q.query(sql, params as unknown[])).rows as never[];
    },
    async get(sql, params) {
      return (await q.query(sql, params as unknown[])).rows[0] as never;
    },
    async run(sql, params) {
      return (await q.query(sql, params as unknown[])).affectedRows ?? 0;
    },
    async exec(sql) {
      await q.exec(sql);
    },
  };
}

export function openEmptyDb(): Db {
  const pg = new PGlite({
    parsers: {
      [TIMESTAMPTZ_OID]: pgTimestampToCampusIso,
      [INT8_OID]: (v: string) => Number(v),
    },
  });
  return {
    ...wrap(pg),
    transaction: (fn) => pg.transaction((tx) => fn(wrap(tx))),
    close: () => pg.close(),
  };
}

// An empty database with every migration applied.
export async function openMemoryDb(): Promise<Db> {
  const db = openEmptyDb();
  await migrate(db);
  return db;
}
