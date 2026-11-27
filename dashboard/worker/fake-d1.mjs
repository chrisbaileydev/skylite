// A stand-in for a D1 binding over node:sqlite, for tests: prepare().bind().run/all/first, batch.
import { DatabaseSync } from 'node:sqlite';

export function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  function stmt(q, args = []) {
    return {
      bind: (...a) => stmt(q, a),
      run: async () => { const r = sql.prepare(q).run(...args); return { meta: { changes: Number(r.changes) } }; },
      all: async () => ({ results: sql.prepare(q).all(...args).map((r) => ({ ...r })) }),
      first: async () => { const r = sql.prepare(q).get(...args); return r ? { ...r } : null; },
    };
  }
  return {
    prepare: (q) => stmt(q),
    batch: async (list) => {
      sql.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); sql.exec('COMMIT'); return out; } catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
    _sql: sql,
  };
}
