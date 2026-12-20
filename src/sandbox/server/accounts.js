// Shared account provisioning and balance helpers for server services.
// Account rows are metadata; all financial balances still come from journal
// lines through balance_cache.

export async function ensureAccount(db, { seasonId, ownerType, ownerId, code, name, category, statementGroup = 'other' }) {
  await db.batch([
    {
      sql: `INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(season_id, owner_type, owner_id, code) DO NOTHING`,
      params: [
        `acc:${seasonId}:${ownerType}:${ownerId}:${code}`,
        seasonId,
        ownerType,
        ownerId,
        code,
        name,
        category,
        statementGroup
      ]
    }
  ]);
  return db.get(
    'SELECT * FROM accounts WHERE season_id = ? AND owner_type = ? AND owner_id = ? AND code = ?',
    [seasonId, ownerType, ownerId, code]
  );
}

export async function assetBalance(db, accountId) {
  const cache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [accountId]);
  return cache ? cache.debit_total - cache.credit_total : 0;
}

export async function normalBalance(db, accountId, category = 'asset') {
  const cache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [accountId]);
  if (!cache) return 0;
  return category === 'asset' || category === 'expense'
    ? cache.debit_total - cache.credit_total
    : cache.credit_total - cache.debit_total;
}
