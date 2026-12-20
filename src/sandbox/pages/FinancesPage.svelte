<script>
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { formatOrbs, sandboxFetch } from '../api-client.js';
  import StatementTabs from '../features/finances/StatementTabs.svelte';
  import TransactionDetail from '../features/finances/TransactionDetail.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let ledger = $state(null);
  let selectedEntryId = $state(null);
  let periodFrom = $state('');
  let periodTo = $state('');

  // Statement totals are calculated by the Worker from posted journal lines;
  // the browser only renders the server response.
  let statements = $derived(ledger?.statements ?? null);
  let statementError = $derived(ledger?.statementError ?? null);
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
    return [...byEntry.values()].map((entry) => {
      const ownCash = entry.lines.filter((line) => cashAccountIds.has(line.accountId));
      const amount = Math.abs(ownCash.reduce((sum, line) => sum + line.debit - line.credit, 0));
      const sender = entry.lines.find((line) => line.debit > 0 && line.ownerType === 'member') ?? entry.lines.find((line) => line.debit > 0);
      const recipient = entry.lines.find((line) => line.credit > 0 && line.ownerType === 'member') ?? entry.lines.find((line) => line.credit > 0);
      const venture = entry.lines.find((line) => line.ownerType === 'venture');
      const classified = entry.lines.find((line) => line.statementGroup && line.statementGroup !== 'cash');
      return {
        ...entry,
        amount,
        sender: sender?.ownerAlias ?? sender?.accountId ?? '—',
        recipient: recipient?.ownerAlias ?? recipient?.accountId ?? '—',
        category: classified?.statementGroup ?? classified?.category ?? '—',
        relatedVentureId: venture?.ownerId ?? null
      };
    }).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  });

  let selectedTransaction = $derived(
    recentEntries.find((entry) => entry.entryId === selectedEntryId) ?? null
  );

  async function loadLedger() {
    loading = true;
    error = null;
    try {
      const params = new URLSearchParams({ owner: identity.id });
      if (periodFrom) params.set('from', new Date(periodFrom).toISOString());
      if (periodTo) params.set('to', new Date(periodTo).toISOString());
      ledger = await sandboxFetch(`/api/sandbox/finances/ledger?${params}`, identity);
      selectedEntryId = null;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  function clearPeriod() {
    periodFrom = '';
    periodTo = '';
    loadLedger();
  }

  onMount(loadLedger);
</script>

<section aria-labelledby="finances-heading">
  <h2 id="finances-heading">My Finances</h2>

  {#if loading}
    <p role="status">Loading your finances…</p>
  {:else if error}
    <p role="alert">Could not load your finances: {error}</p>
    <button type="button" onclick={loadLedger}>Try again</button>
  {:else if ledger}
    <div class="period-selector">
      <label>
        From
        <input type="date" bind:value={periodFrom} onchange={loadLedger} />
      </label>
      <label>
        To
        <input type="date" bind:value={periodTo} onchange={loadLedger} />
      </label>
      <button type="button" onclick={clearPeriod}>Clear period</button>
    </div>

    {#if ledger.lines.length === 0}
      <p role="status">No transactions in this period. Choose another period or complete onboarding to receive starting Orbs.</p>
    {:else}
      {#if statements}
        <StatementTabs {statements} />
      {:else}
        <p role="alert">
          {statementError?.code === 'ambiguous_cash_flow_entry'
            ? 'This entry has an ambiguous cash-flow classification. Its ledger lines are shown, but statement totals are unavailable.'
            : 'Statement totals are unavailable. Try loading this period again.'}
        </p>
      {/if}

      <h3>Recent transactions</h3>
      <ul class="transaction-list">
        {#each recentEntries as entry (entry.entryId)}
          <li>
            <button type="button" onclick={() => (selectedEntryId = entry.entryId)}>
              {new Date(entry.occurredAt).toLocaleDateString('en-US', { timeZone: 'America/New_York' })}
              — {entry.memo || entry.entryId}
              <span class="amount">{formatOrbs(entry.amount)}</span>
            </button>
          </li>
        {/each}
      </ul>

      <TransactionDetail transaction={selectedTransaction} />
    {/if}
  {/if}
</section>

<style>
  .period-selector {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 1rem;
    align-items: end;
  }
  .period-selector label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.85rem;
    color: var(--sandbox-muted);
  }
  .period-selector input {
    background: var(--sandbox-raised);
    color: var(--sandbox-text);
    border: 1px solid var(--sandbox-muted);
    border-radius: 8px;
    padding: 0.35rem 0.5rem;
    font: inherit;
  }
  .transaction-list {
    list-style: none;
    padding: 0;
  }
  .transaction-list button {
    background: none;
    border: none;
    color: var(--sandbox-accent);
    font: inherit;
    padding: 0.35rem 0;
    cursor: pointer;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .amount {
    font-variant-numeric: tabular-nums;
    margin-inline-start: 0.5rem;
  }
</style>
