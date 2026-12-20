<script>
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { formatOrbs, sandboxFetch } from '../api-client.js';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let finances = $state(null);
  let pulse = $state(null);
  let ledger = $state(null);
  let ventures = $state([]);

  const timeZone = 'America/New_York';
  let cashAccountIds = $derived(new Set((ledger?.accounts ?? [])
    .filter((account) => account.code === 'member-cash' || account.statementGroup === 'cash')
    .map((account) => account.accountId)));
  let recentEntries = $derived.by(() => {
    if (!ledger) return [];
    const byEntry = new SvelteMap();
    for (const line of ledger.lines) {
      if (!byEntry.has(line.entryId)) {
        byEntry.set(line.entryId, { entryId: line.entryId, memo: line.memo, occurredAt: line.occurredAt, lines: [] });
      }
      byEntry.get(line.entryId).lines.push(line);
    }
    return [...byEntry.values()]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, 5);
  });
  let dailyTotals = $derived.by(() => {
    if (!ledger) return { receipts: 0, payments: 0 };
    const today = new Date().toLocaleDateString('en-CA', { timeZone });
    let receipts = 0;
    let payments = 0;
    for (const line of ledger.lines) {
      if (!cashAccountIds.has(line.accountId)) continue;
      if (new Date(line.occurredAt).toLocaleDateString('en-CA', { timeZone }) !== today) continue;
      receipts += line.debit;
      payments += line.credit;
    }
    return { receipts, payments };
  });
  let activeVentures = $derived(ventures.filter((venture) => venture.status === 'active').slice(0, 4));

  function entryAmount(entry) {
    return entry.lines.reduce((sum, line) => {
      if (!cashAccountIds.has(line.accountId)) return sum;
      return sum + line.debit - line.credit;
    }, 0);
  }

  async function loadOverview() {
    loading = true;
    error = null;
    try {
      const [financesResult, pulseResult, ledgerResult, venturesResult] = await Promise.all([
        sandboxFetch(`/api/sandbox/finances?owner=${encodeURIComponent(identity.id)}`, identity),
        sandboxFetch('/api/sandbox/economy/pulse', identity),
        sandboxFetch(`/api/sandbox/finances/ledger?owner=${encodeURIComponent(identity.id)}`, identity),
        sandboxFetch('/api/sandbox/ventures', identity)
      ]);
      finances = financesResult;
      pulse = pulseResult;
      ledger = ledgerResult;
      ventures = venturesResult.ventures;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  onMount(loadOverview);
</script>

<section aria-labelledby="overview-heading">
  <h2 id="overview-heading">Overview</h2>
  <p>Signed in as <strong>{identity.alias}</strong> ({identity.role}).</p>

  {#if loading}
    <p role="status">Loading your overview…</p>
  {:else if error}
    <p role="alert">Could not load the overview: {error}</p>
    <button type="button" onclick={loadOverview}>Try again</button>
  {:else}
    <div class="notice" role="note">
      <h3>Your cash</h3>
      <p class="amount">Available cash: {formatOrbs(finances?.availableCash ?? 0)}</p>
      <p>Today’s inflows: <span class="amount">{formatOrbs(dailyTotals.receipts)}</span></p>
      <p>Today’s outflows: <span class="amount">{formatOrbs(dailyTotals.payments)}</span></p>
    </div>

    {#if pulse}
      <div class="notice" role="note">
        <h3>Economy Pulse</h3>
        <p>
          Currency supply (not transaction volume): {formatOrbs(pulse.supply.outstandingOrbs)} outstanding,
          opening supply {formatOrbs(pulse.supply.opening)}.
        </p>
        <p>Transaction volume: {formatOrbs(pulse.transactionVolume)} — not money supply.</p>
        <ul>
          {#each pulse.cashByOwnerType as row (row.ownerType)}
            <li>{row.ownerType} cash: <span class="amount">{formatOrbs(row.cash ?? row.netCash)}</span></li>
          {/each}
        </ul>
        <p class="pulse-note">Aggregate data only — personal statements stay private.</p>
      </div>
    {/if}

    <div class="notice" role="note">
      <h3>Recent transactions</h3>
      {#if recentEntries.length === 0}
        <p role="status">No transactions yet. Complete onboarding to receive starting Orbs.</p>
      {:else}
        <ul>
          {#each recentEntries as entry (entry.entryId)}
            {@const amount = entryAmount(entry)}
            <li>
              <a href="#/finances">{new Date(entry.occurredAt).toLocaleDateString('en-US', { timeZone })} — {entry.memo || entry.entryId}</a>
              <span class={amount >= 0 ? 'positive' : 'negative'}>
                {amount >= 0 ? 'Inflow' : 'Outflow'} {formatOrbs(Math.abs(amount))}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
      <a href="#/finances">Open My Finances for statements and transaction details</a>
    </div>

    <div class="notice" role="note">
      <h3>Active ventures</h3>
      {#if activeVentures.length === 0}
        <p role="status">No active ventures yet.</p>
      {:else}
        <ul>
          {#each activeVentures as venture (venture.id)}
            <li>
              <a href="#/market">{venture.name}</a> — cash {formatOrbs(venture.cash)}, margin {formatOrbs(venture.margin)}
            </li>
          {/each}
        </ul>
      {/if}
      <a href="#/market">Open Market</a>
    </div>
  {/if}
</section>

<style>
  .notice {
    border: 1px solid var(--sandbox-raised);
    border-radius: var(--sandbox-radius);
    padding: 0.75rem;
    margin-block: 0.75rem;
  }
  .amount {
    font-variant-numeric: tabular-nums;
  }
  .positive::before {
    content: '↑ ';
  }
  .negative::before {
    content: '↓ ';
  }
  .pulse-note {
    color: var(--sandbox-muted);
    font-size: 0.85rem;
  }
  li {
    margin-block: 0.35rem;
  }
</style>
