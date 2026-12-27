// Server-backed personal practice portfolio using the immutable ledger.
// Market quotes are persistent projections; trades never trust browser prices.

import {
  FICTIONAL_MARKET_ASSETS,
  DEFAULT_MARKET_QUOTES,
  advanceFictionalMarket,
  calculatePortfolioTotalsCents,
  calculatePositionGainLossCents,
  calculatePositionValueCents,
  calculateRealizedGainLossCents
} from '../../sim/investing-economy.js';
import { DEFAULT_GAME_MONTH_ID } from '../../sim/monthly-economy.js';
import { ensureAccount } from './accounts.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { hasTable, operationError, requiredString, requireTable, validTimestamp } from './business-operations-service.js';
import {
  hasColumn,
  requireEconomicSubject,
  subjectCashCode,
  subjectEntity
} from './economic-subject-service.js';

const TRADE_FEE_BPS = 50n;
const MAX_SHARES = 1000000;
const SYMBOLS = new Set(FICTIONAL_MARKET_ASSETS.map((asset) => asset.symbol));

async function membershipFor(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  return membership;
}

async function bindingFilter(db, table, subject) {
  const hasBinding = await hasColumn(db, table, 'resident_id');
  if (subject.subjectResidentId) {
    if (!hasBinding) throw operationError('This operation requires the resident binding migration.', 503, 'schema_not_available');
    return { sql: `member_id = ? AND resident_id = ?`, params: [subject.ownerId, subject.ownerId] };
  }
  return {
    sql: hasBinding ? 'member_id = ? AND resident_id IS NULL' : 'member_id = ?',
    params: [subject.ownerId]
  };
}

function monthForDay(day) {
  const [year, month] = DEFAULT_GAME_MONTH_ID.split('-').map(Number);
  const ordinal = year * 12 + month - 1 + Math.floor(day / 30);
  return `${String(Math.floor(ordinal / 12)).padStart(4, '0')}-${String(ordinal % 12 + 1).padStart(2, '0')}`;
}

function quoteStorage(priceCents, moneyScale) {
  // MH ORBS quotes are integer cents. Fractional Orbs use the same hundredth
  // units; legacy whole-Orb schemas use a documented whole-Orb projection.
  return moneyScale === 100 ? priceCents : Math.max(1, Math.round(priceCents / 100));
}

async function ensureMarket(db, seasonId) {
  await requireTable(db, 'personal_market_state', '0029');
  const moneyScale = await getMoneyScale(db, seasonId);
  const existing = await db.get('SELECT * FROM personal_market_state WHERE season_id = ?', [seasonId]);
  const timestamp = new Date().toISOString();
  const statements = [];
  if (!existing) {
    statements.push({
      sql: 'INSERT INTO personal_market_state (season_id, current_month_id, updated_at) VALUES (?, ?, ?)',
      params: [seasonId, DEFAULT_GAME_MONTH_ID, timestamp]
    });
  }
  for (const quote of DEFAULT_MARKET_QUOTES) {
    statements.push({
      sql: `INSERT INTO personal_market_quotes
              (season_id, symbol, price, change_cents, change_bps, updated_at)
            VALUES (?, ?, ?, 0, 0, ?) ON CONFLICT(season_id, symbol) DO NOTHING`,
      params: [seasonId, quote.symbol, quoteStorage(quote.price_cents, moneyScale), timestamp]
    });
  }
  if (statements.length > 0) await db.batch(statements);
  return loadMarket(db, seasonId);
}

async function loadMarket(db, seasonId) {
  const state = await db.get('SELECT * FROM personal_market_state WHERE season_id = ?', [seasonId]);
  if (!state) return null;
  const rows = await db.all('SELECT * FROM personal_market_quotes WHERE season_id = ? ORDER BY symbol', [seasonId]);
  return {
    currentMonthId: state.current_month_id,
    quotes: rows.map((row) => ({
      symbol: row.symbol,
      price_cents: row.price,
      change_cents: row.change_cents,
      change_bps: row.change_bps
    }))
  };
}

async function advanceMarketToDay(db, seasonId, day) {
  await ensureMarket(db, seasonId);
  const current = await loadMarket(db, seasonId);
  const target = monthForDay(day);
  if (target <= current.currentMonthId) return current;
  const advanced = advanceFictionalMarket(current, target);
  if (!advanced.advanced) return current;
  const timestamp = new Date().toISOString();
  const statements = [{
    sql: 'UPDATE personal_market_state SET current_month_id = ?, updated_at = ? WHERE season_id = ?',
    params: [advanced.market.currentMonthId, timestamp, seasonId]
  }];
  for (const quote of advanced.market.quotes) {
    statements.push({
      sql: `UPDATE personal_market_quotes
               SET price = ?, change_cents = ?, change_bps = ?, updated_at = ?
             WHERE season_id = ? AND symbol = ?`,
      params: [quote.price_cents, quote.change_cents, quote.change_bps, timestamp, seasonId, quote.symbol]
    });
  }
  await db.batch(statements);
  return loadMarket(db, seasonId);
}

async function clockDay(db, seasonId) {
  return (await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]))?.last_completed_day ?? 0;
}

function tradeView(row) {
  if (!row) return null;
  return {
    tradeId: row.id,
    symbol: row.symbol,
    side: row.side,
    shares: row.shares,
    price: row.price,
    gross: row.gross,
    fee: row.fee,
    releasedCostBasis: row.released_cost_basis,
    realizedPl: row.realized_pl,
    journalEntryId: row.journal_entry_id,
    createdAt: row.created_at
  };
}

export async function getPersonalPortfolio({ db, actor, seasonId }) {
  await membershipFor(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  await requireTable(db, 'portfolio_positions', '0029');
  const day = await clockDay(db, seasonId);
  const market = await advanceMarketToDay(db, seasonId, day);
  const positionFilter = await bindingFilter(db, 'portfolio_positions', subject);
  const rows = await db.all(
    `SELECT * FROM portfolio_positions WHERE season_id = ? AND ${positionFilter.sql} AND shares > 0 ORDER BY symbol`,
    [seasonId, ...positionFilter.params]
  );
  const quoteBySymbol = new Map(market.quotes.map((quote) => [quote.symbol, quote]));
  const positions = [];
  for (const row of rows) {
    const quote = quoteBySymbol.get(row.symbol);
    if (!quote) continue;
    const position = { symbol: row.symbol, shares: row.shares, cost_basis_cents: row.cost_basis };
    positions.push({
      positionId: row.id,
      symbol: row.symbol,
      shares: row.shares,
      costBasis: row.cost_basis,
      positionValue: calculatePositionValueCents(position, quote),
      positionGainLoss: calculatePositionGainLossCents(position, quote)
    });
  }
  const tradeFilter = await bindingFilter(db, 'portfolio_trades', subject);
  const realized = await db.get(
    `SELECT COALESCE(SUM(realized_pl), 0) AS n FROM portfolio_trades WHERE season_id = ? AND ${tradeFilter.sql} AND side = 'sell'`,
    [seasonId, ...tradeFilter.params]
  );
  const totals = calculatePortfolioTotalsCents(
    rows.map((row) => ({ symbol: row.symbol, shares: row.shares, cost_basis_cents: row.cost_basis })),
    market.quotes,
    realized?.n ?? 0
  );
  const trades = await db.all(
    `SELECT * FROM portfolio_trades WHERE season_id = ? AND ${tradeFilter.sql} ORDER BY created_at DESC, id DESC LIMIT 50`,
    [seasonId, ...tradeFilter.params]
  );
  return {
    marketMonth: market.currentMonthId,
    subjectResidentId: subject.subjectResidentId,
    quotes: market.quotes.map((quote) => ({ symbol: quote.symbol, price: quote.price_cents, changeBps: quote.change_bps })),
    positions,
    totals,
    trades: trades.map(tradeView),
    moneyScale: await getMoneyScale(db, seasonId)
  };
}

async function accountBalance(db, accountId) {
  const row = await db.get('SELECT COALESCE(SUM(debit), 0) AS debit, COALESCE(SUM(credit), 0) AS credit FROM journal_lines WHERE account_id = ?', [accountId]);
  return row.debit - row.credit;
}

export async function executePersonalTrade({
  db, actor, seasonId, input = {}, idempotencyKey, occurredAt = new Date().toISOString()
}) {
  input = input ?? {};
  await requireTable(db, 'portfolio_trades', '0029');
  await membershipFor(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const symbol = requiredString(input.symbol, 'symbol', 10).toUpperCase();
  if (!SYMBOLS.has(symbol)) throw new RangeError('Choose a listed fictional classroom asset');
  const side = input.side;
  if (!['buy', 'sell'].includes(side)) throw new RangeError('side must be buy or sell');
  const shares = input.shares;
  if (!Number.isSafeInteger(shares) || shares <= 0 || shares > MAX_SHARES) throw new RangeError('shares must be a positive whole number');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = ['portfolio-trade', seasonId, subject.ownerId, key].map((part) => encodeURIComponent(part)).join(':');
  const existing = await db.get('SELECT * FROM portfolio_trades WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    const hasBinding = await hasColumn(db, 'portfolio_trades', 'resident_id');
    const sameSubject = !hasBinding || (existing.resident_id ?? null) === (subject.subjectResidentId ?? null);
    if (!sameSubject || existing.symbol !== symbol || existing.side !== side || existing.shares !== shares) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...tradeView(existing), duplicate: true };
  }
  const day = await clockDay(db, seasonId);
  const market = await advanceMarketToDay(db, seasonId, day);
  const quote = market.quotes.find((candidate) => candidate.symbol === symbol);
  if (!quote) throw operationError('Unknown market quote', 404, 'not_found');
  const price = quote.price_cents;
  const grossBig = BigInt(price) * BigInt(shares);
  if (grossBig > BigInt(Number.MAX_SAFE_INTEGER) || grossBig <= 0n) {
    throw new RangeError('Trade gross is outside the safe range');
  }
  const gross = Number(grossBig);
  const feeBig = (grossBig * TRADE_FEE_BPS + 5000n) / 10000n;
  if (feeBig > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Trade fee is outside the safe range');
  const fee = Number(feeBig);
  const base = { seasonId, ownerType: subject.ownerType ?? 'member', ownerId: subject.ownerId };
  const cash = await ensureAccount(db, { ...base, code: subjectCashCode(subject), name: subject.subjectResidentId ? 'Resident Cash' : 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const investment = await ensureAccount(db, {
    ...base, code: `investment-${symbol}`, name: `Investment in ${symbol}`, category: 'asset', statementGroup: 'investment'
  });
  const income = await ensureAccount(db, { ...base, code: 'investment-income', name: 'Investment Income', category: 'revenue', statementGroup: 'investment-income' });
  const expense = await ensureAccount(db, { ...base, code: 'investment-expenses', name: 'Investment Losses', category: 'expense', statementGroup: 'operating' });
  const positionFilter = await bindingFilter(db, 'portfolio_positions', subject);
  const position = await db.get(`SELECT * FROM portfolio_positions WHERE season_id = ? AND ${positionFilter.sql} AND symbol = ?`, [seasonId, ...positionFilter.params, symbol]);
  const timestamp = validTimestamp(occurredAt);
  let lines;
  let positionStatements;
  let released = null;
  let realized = null;
  if (side === 'buy') {
    const totalBig = grossBig + feeBig;
    if (totalBig > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Trade total is outside the safe range');
    const total = Number(totalBig);
    if (await accountBalance(db, cash.id) < total) throw operationError('Insufficient member cash', 409, 'insufficient_cash');
    if (position) {
      const nextShares = BigInt(position.shares) + BigInt(shares);
      const nextBasis = BigInt(position.cost_basis) + totalBig;
      if (nextShares > BigInt(MAX_SHARES) || nextBasis > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new RangeError('Portfolio position is outside the supported range');
      }
    }
    lines = [
      { accountId: investment.id, description: `Buy ${symbol} including practice fee`, debit: total, credit: 0 },
      { accountId: cash.id, description: `Buy ${symbol} payment`, debit: 0, credit: total }
    ];
    positionStatements = position
      ? [{
          sql: 'UPDATE portfolio_positions SET shares = shares + ?, cost_basis = cost_basis + ?, updated_at = ? WHERE id = ?',
          params: [shares, total, timestamp, position.id]
        }]
      : await (async () => {
          const hasBinding = await hasColumn(db, 'portfolio_positions', 'resident_id');
          const hasActor = await hasColumn(db, 'portfolio_positions', 'actor_member_id');
          const columns = ['id', 'season_id', 'member_id'];
          const params = [`position:${crypto.randomUUID()}`, seasonId, subject.ownerId];
          if (hasActor) {
            columns.push('actor_member_id');
            params.push(subject.actorMemberId ?? actor.id);
          }
          if (hasBinding) {
            columns.push('resident_id');
            params.push(subject.subjectResidentId ?? null);
          }
          columns.push('symbol', 'shares', 'cost_basis', 'created_at', 'updated_at');
          params.push(symbol, shares, total, timestamp, timestamp);
          return [{
            sql: `INSERT INTO portfolio_positions (${columns.join(', ')}) VALUES (${params.map(() => '?').join(', ')})`,
            params
          }];
        })();
  } else {
    if (!position || position.shares < shares) throw operationError('Insufficient portfolio shares', 409, 'insufficient_position');
    const proceeds = gross - fee;
    if (proceeds <= 0) throw new RangeError('Sale proceeds must be positive after the practice fee');
    released = Number((BigInt(position.cost_basis) * BigInt(shares)) / BigInt(position.shares));
    realized = calculateRealizedGainLossCents(proceeds, released);
    lines = [
      { accountId: cash.id, description: `Sell ${symbol} net proceeds`, debit: proceeds, credit: 0 }
    ];
    // A zero-basis sale has no investment credit line; posting a zero-valued
    // journal line would violate the ledger's exactly-one-positive-side rule.
    if (released > 0) {
      lines.push({ accountId: investment.id, description: `Sell ${symbol} released basis`, debit: 0, credit: released });
    }
    if (realized > 0) lines.push({ accountId: income.id, description: 'Realized investment gain', debit: 0, credit: realized });
    if (realized < 0) lines.push({ accountId: expense.id, description: 'Realized investment loss', debit: -realized, credit: 0 });
    positionStatements = [{
      sql: 'UPDATE portfolio_positions SET shares = shares - ?, cost_basis = cost_basis - ?, updated_at = ? WHERE id = ?',
      params: [shares, released, timestamp, position.id]
    }];
  }
  const entry = {
    id: `entry:${scoped}`,
    seasonId,
    idempotencyKey: scoped,
    memo: `${side === 'buy' ? 'Bought' : 'Sold'} ${shares} fictional ${symbol} share${shares === 1 ? '' : 's'}`,
    occurredAt: timestamp,
    metadata: { actorId: actor.id, operation: 'portfolio_trade', ...subjectEntity(subject), subjectResidentId: subject.subjectResidentId, requestIdentity: scoped },
    requestPayload: { operation: 'portfolio_trade', symbol, side, shares, price, gross, fee, releasedCostBasis: released, realizedPl: realized, subjectResidentId: subject.subjectResidentId },
    lines
  };
  const tradeId = `trade:${crypto.randomUUID()}`;
  const hasTradeBinding = await hasColumn(db, 'portfolio_trades', 'resident_id');
  const hasTradeActor = await hasColumn(db, 'portfolio_trades', 'actor_member_id');
  const tradeColumns = ['id', 'season_id', 'member_id'];
  const tradeParams = [tradeId, seasonId, subject.ownerId];
  if (hasTradeActor) {
    tradeColumns.push('actor_member_id');
    tradeParams.push(actor.id);
  }
  if (hasTradeBinding) {
    tradeColumns.push('resident_id');
    tradeParams.push(subject.subjectResidentId ?? null);
  }
  tradeColumns.push('symbol', 'side', 'shares', 'price', 'gross', 'fee', 'released_cost_basis', 'realized_pl', 'journal_entry_id', 'idempotency_key', 'created_at');
  tradeParams.push(symbol, side, shares, price, gross, fee, released, realized, entry.id, scoped, timestamp);
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [
      ...positionStatements,
      {
        sql: `INSERT INTO portfolio_trades (${tradeColumns.join(', ')}) VALUES (${tradeParams.map(() => '?').join(', ')})`,
        params: tradeParams
      }
    ]
  });
  return {
    ...tradeView(await db.get('SELECT * FROM portfolio_trades WHERE id = ?', [tradeId])),
    operationStatus: result.status,
    entryId: result.entryId ?? entry.id
  };
}

export async function processPersonalMarketDay({ db, seasonId, day = null }) {
  if (!await hasTable(db, 'personal_market_state')) return { skipped: true, advanced: false };
  const currentDay = day ?? await clockDay(db, seasonId);
  if (!Number.isSafeInteger(currentDay) || currentDay < 0) throw new RangeError('day must be a nonnegative integer');
  const before = await ensureMarket(db, seasonId);
  const after = await advanceMarketToDay(db, seasonId, currentDay);
  return { skipped: false, advanced: after.currentMonthId !== before.currentMonthId, marketMonth: after.currentMonthId };
}
