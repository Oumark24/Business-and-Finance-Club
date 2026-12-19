<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';
  import { buildStatements } from '../domain/statements.js';
  import StatementTabs from '../features/finances/StatementTabs.svelte';
  import TransactionDetail from '../features/finances/TransactionDetail.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let ledger = $state(null);
  let selectedEntryId = $state(null);
  let periodFrom = $state('');
  let periodTo = $state('');

  let statements = $derived(
    ledger
      ? buildStatements({
          journalLines: ledger.lines,
          ownerAccountIds: ledger.ownerAccountIds,
          period: periodFrom || periodTo ? { from: periodFrom || null, to: periodTo || null } : null
        })
      : null
  );

  let recentEntries = $derived.by(() => {
    if (!ledger) return [];
    const byEntry = new Map();
    for (const line of ledger.lines) {
      if (!byEntry.has(line.entryId)) {
        byEntry.set(line.entryId, {
          entryId: line.entryId,
          memo: line.memo,
          occurredAt: line.occurredAt,
          lines: []
        });
      }
      byEntry.get(line.entryId).lines.push(line);
    }
    return [...byEntry.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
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
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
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
  {:else if ledger && ledger.lines.length === 0}
    <p role="status">No transactions in this period yet. Complete onboarding to receive starting Orbs.</p>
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
    </div>

    <StatementTabs {statements} />

    <h3>Recent transactions</h3>
    <ul class="transaction-list">
      {#each recentEntries as entry (entry.entryId)}
        <li>
          <button type="button" onclick={() => (selectedEntryId = entry.entryId)}>
            {new Date(entry.occurredAt).toLocaleDateString('en-US', { timeZone: 'America/New_York' })}
            — {entry.memo || entry.entryId}
          </button>
        </li>
      {/each}
    </ul>

    <TransactionDetail transaction={selectedTransaction} />
  {/if}
</section>

<style>
  .period-selector {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 1rem;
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
  }
</style>
