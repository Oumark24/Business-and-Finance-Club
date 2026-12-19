// Scheduled economy engine. Runs due simulated days in order, locks the
// policy version effective for each day, posts every event through the
// immutable ledger with deterministic idempotency keys, records engine
// runs/events/snapshots, and turns shortfalls into visible arrears instead
// of negative balances. Safe to re-run: completed work is never duplicated.

import { createDailyEvents } from '../domain/economic-events.js';
import { dueSimulationDays } from '../domain/economy-clock.js';
import { postJournalEntry } from './ledger-service.js';

async function getPolicyForDay(db, seasonId, day) {
  return db.get(
    `SELECT * FROM policy_versions
      WHERE season_id = ? AND effective_from_day <= ?
      ORDER BY version DESC LIMIT 1`,
    [seasonId, day]
  );
}

async function getAccounts(db, seasonId) {
  const rows = await db.all('SELECT * FROM accounts WHERE season_id = ?', [seasonId]);
  const treasuryCash = rows.find((row) => row.owner_type === 'city' && row.code === 'treasury-cash');
  const orbControl = rows.find((row) => row.owner_type === 'city' && row.code === 'orb-control');
  if (!treasuryCash || !orbControl) {
    throw new Error(`Season ${seasonId} is missing treasury-cash or orb-control accounts`);
  }
  return { treasuryCash, orbControl };
}

async function getMembers(db, seasonId) {
  return db.all(
    `SELECT mem.id, mp.path, a.id AS cashAccountId
       FROM memberships ms
       JOIN members mem ON mem.id = ms.member_id
       JOIN member_paths mp ON mp.season_id = ms.season_id AND mp.member_id = mem.id
       JOIN accounts a ON a.season_id = ms.season_id
                      AND a.owner_type = 'member'
                      AND a.owner_id = mem.id
                      AND a.code = 'member-cash'
      WHERE ms.season_id = ? AND ms.status = 'active' AND ms.role = 'member'
      ORDER BY mem.id`,
    [seasonId]
  );
}

// The sending side of an entry is the credited asset-cash account (cash
// decreases when an asset account is credited). Issuance credits the
// currency-control equity account, so it has no cash sender to constrain.
async function sendingAccount(db, event) {
  const creditAccount = await db.get('SELECT * FROM accounts WHERE id = ?', [event.creditAccountId]);
  if (!creditAccount) throw new Error(`Unknown account: ${event.creditAccountId}`);
  if (creditAccount.category !== 'asset') return null;
  const cache = await db.get('SELECT * FROM balance_cache WHERE account_id = ?', [event.creditAccountId]);
  const available = cache ? cache.debit_total - cache.credit_total : 0;
  return { account: creditAccount, available };
}

async function recordArrears(db, event, occurredAt) {
  await db.batch([
    {
      sql: `INSERT INTO engine_events
              (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount, status, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'arrears', NULL, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        event.key,
        event.seasonId,
        event.day,
        event.rule,
        event.entityId,
        event.key,
        event.eventType,
        event.amount,
        occurredAt
      ]
    },
    {
      sql: `INSERT INTO arrears (id, season_id, member_id, day, rule, amount, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
            ON CONFLICT(id) DO NOTHING`,
      params: [
        `arrears:${event.key}`,
        event.seasonId,
        event.entityId,
        event.day,
        event.rule,
        event.amount,
        occurredAt
      ]
    }
  ]);
}

async function postEvent(db, event, occurredAt) {
  const sender = await sendingAccount(db, event);
  if (sender && sender.available < event.amount) {
    await recordArrears(db, event, occurredAt);
    return 'arrears';
  }

  const result = await postJournalEntry(db, {
    id: `entry:${event.key}`,
    seasonId: event.seasonId,
    policyVersionId: event.policyVersionId,
    idempotencyKey: event.key,
    memo: event.description,
    occurredAt,
    lines: [
      { accountId: event.debitAccountId, description: event.description, debit: event.amount, credit: 0 },
      { accountId: event.creditAccountId, description: event.description, debit: 0, credit: event.amount }
    ]
  });

  await db.batch([
    {
      sql: `INSERT INTO engine_events
              (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount, status, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        event.key,
        event.seasonId,
        event.day,
        event.rule,
        event.entityId,
        event.key,
        event.eventType,
        event.amount,
        result.entryId,
        occurredAt
      ]
    }
  ]);
  return result.status === 'duplicate' ? 'duplicate' : 'posted';
}

async function recordSnapshot(db, seasonId, day, occurredAt, orbControlId) {
  const control = await db.get('SELECT * FROM balance_cache WHERE account_id = ?', [orbControlId]);
  const outstanding = control ? control.credit_total - control.debit_total : 0;
  const cash = await db.get(
    `SELECT COALESCE(SUM(c.debit_total - c.credit_total), 0) AS total
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.category = 'asset'`,
    [seasonId]
  );
  await db.batch([
    {
      sql: `INSERT INTO engine_snapshots (id, season_id, day, outstanding_orbs, total_cash, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(season_id, day) DO NOTHING`,
      params: [`snapshot:${seasonId}:day:${day}`, seasonId, day, outstanding, cash.total, occurredAt]
    }
  ]);
}

export async function runScheduledTick({ db, nowUtc }) {
  const season = await db.get("SELECT * FROM seasons WHERE status = 'active' ORDER BY created_at LIMIT 1");
  if (!season) return { daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, reason: 'no_active_season' };

  const clock = await db.get('SELECT * FROM simulation_clock WHERE season_id = ?', [season.id]);
  if (!clock) return { daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, reason: 'no_simulation_clock' };

  const dueDays = dueSimulationDays({
    nowUtc,
    lastCompletedAt: clock.last_completed_at,
    startDay: clock.last_completed_day + 1
  });
  if (dueDays.length === 0) return { daysProcessed: 0, eventsPosted: 0, eventsArrears: 0 };

  const { treasuryCash, orbControl } = await getAccounts(db, season.id);
  const members = await getMembers(db, season.id);
  const seasonRef = { id: season.id, accounts: { treasuryCash: treasuryCash.id } };

  let eventsPosted = 0;
  let eventsArrears = 0;
  let lastDay = clock.last_completed_day;
  let lastCompletedAt = clock.last_completed_at;

  for (const period of dueDays) {
    // Lock the policy version effective for this day; later policy changes
    // apply only at the next simulated-day boundary.
    const policy = await getPolicyForDay(db, season.id, period.day);
    if (!policy) throw new Error(`No policy version effective for season ${season.id} day ${period.day}`);
    const config = { ...policy, config: JSON.parse(policy.config_json) };

    const events = createDailyEvents({ season: seasonRef, policyVersion: config, day: period.day, members });
    for (const event of events) {
      const status = await postEvent(db, event, period.endUtc);
      if (status === 'posted') eventsPosted += 1;
      if (status === 'arrears') eventsArrears += 1;
    }

    await db.batch([
      {
        sql: `INSERT INTO engine_runs
                (id, season_id, day, policy_version_id, idempotency_key, started_at, completed_at, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'completed')
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [
          `run:${season.id}:day:${period.day}`,
          season.id,
          period.day,
          policy.id,
          `run:${season.id}:day:${period.day}`,
          period.startUtc,
          period.endUtc
        ]
      }
    ]);
    await recordSnapshot(db, season.id, period.day, period.endUtc, orbControl.id);
    lastDay = period.day;
    lastCompletedAt = period.endUtc;
  }

  await db.batch([
    {
      sql: `UPDATE simulation_clock
               SET last_completed_day = ?, last_completed_at = ?, updated_at = ?
             WHERE season_id = ?`,
      params: [lastDay, lastCompletedAt, nowUtc, season.id]
    }
  ]);

  return { daysProcessed: dueDays.length, eventsPosted, eventsArrears };
}
