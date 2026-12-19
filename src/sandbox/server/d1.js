// D1 adapter implementing the db port used by the sandbox services:
//   batch([{ sql, params }]) -> atomic all-or-nothing execution.
// D1's batch API executes all statements in a transaction: either every
// statement commits or none does, which is the atomic primitive the ledger
// posting service relies on. No PostgreSQL transaction assumptions.
//
// Local tests use the node:sqlite adapter in tests/sandbox-test-db.mjs with
// the same port; this adapter is only used with a real (or mocked) D1 binding.

export function createD1Db(d1) {
  if (!d1 || typeof d1.prepare !== 'function' || typeof d1.batch !== 'function') {
    throw new TypeError('createD1Db requires a D1 database binding');
  }
  return {
    async batch(statements) {
      await d1.batch(
        statements.map(({ sql, params = [] }) => d1.prepare(sql).bind(...params))
      );
    },
    async get(sql, params = []) {
      return d1.prepare(sql).bind(...params).first();
    },
    async all(sql, params = []) {
      const { results } = await d1.prepare(sql).bind(...params).all();
      return results;
    }
  };
}
