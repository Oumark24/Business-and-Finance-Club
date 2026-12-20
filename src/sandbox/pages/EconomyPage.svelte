<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let pulse = $state.raw(null);

  onMount(async () => {
    try {
      pulse = await sandboxFetch('/api/sandbox/economy/pulse', identity);
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  });
</script>

<section aria-labelledby="economy-heading">
  <h2 id="economy-heading">Economy</h2>
  <p class="aggregate-note">
    Aggregate club data only. Personal statements remain private by default.
  </p>

  {#if loading}
    <p role="status">Loading economy indicators…</p>
  {:else if error}
    <p role="alert">Could not load indicators: {error}</p>
  {:else if pulse}
    <h3>Economy Pulse</h3>
    <p class="aggregate-note">
      Period metrics cover all posted history. Snapshot metrics are point-in-time readings of current state.
    </p>
    <dl class="pulse-grid">
      <dt>Economy day <span class="scope-tag">snapshot</span></dt><dd>{pulse.economyDay}</dd>
      <dt>Simulated date (America/New_York) <span class="scope-tag">snapshot</span></dt><dd>{pulse.simulatedDate ? new Date(pulse.simulatedDate).toLocaleString('en-US', { timeZone: 'America/New_York' }) : '—'}</dd>
      <dt>Active policy version <span class="scope-tag">snapshot</span></dt><dd>{pulse.activePolicyVersion ?? '—'}</dd>
      <dt>Opening supply <span class="scope-tag">snapshot</span></dt><dd class="amount">{formatOrbs(pulse.supply.opening)}</dd>
      <dt>New issuance <span class="scope-tag">snapshot</span></dt><dd class="amount">{formatOrbs(pulse.supply.issued)}</dd>
      <dt>Explicit destruction <span class="scope-tag">snapshot</span></dt><dd class="amount">{formatOrbs(pulse.supply.destroyed)}</dd>
      <dt>Outstanding Orbs (currency supply) <span class="scope-tag">snapshot</span></dt><dd class="amount">{formatOrbs(pulse.supply.outstandingOrbs)}</dd>
      <dt>Supply reconciliation <span class="scope-tag">snapshot</span></dt><dd>{pulse.supply.reconciled ? 'Reconciled' : 'Needs review'}</dd>
      <dt>Season status <span class="scope-tag">snapshot</span></dt><dd>{pulse.season?.status ?? '—'}</dd>
    </dl>
    <p class="aggregate-note">
      Currency supply is distinct from transaction volume; gross volume is not money supply.
    </p>
    <dl class="pulse-grid">
      <dt>Transaction volume (not supply) <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.transactionVolume)}</dd>
      <dt>Cash receipts <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.cashFlow.receipts)}</dd>
      <dt>Cash payments <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.cashFlow.payments)}</dd>
      <dt>City collections <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.cityCollections)}</dd>
      <dt>Active ventures <span class="scope-tag">snapshot</span></dt><dd>{pulse.activeVentures}</dd>
      <dt>Venture revenue <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.venturePerformance.revenue)}</dd>
      <dt>Venture expenses <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.venturePerformance.expenses)}</dd>
      <dt>Venture margin <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.venturePerformance.margin)}</dd>
      <dt>Low-cash ventures <span class="scope-tag">snapshot</span></dt><dd>{pulse.lowCashVentures.count}</dd>
      <dt>Open arrears <span class="scope-tag">snapshot</span></dt><dd>{pulse.openArrears.count} ({formatOrbs(pulse.openArrears.totalAmount)})</dd>
    </dl>

    <h3>Money flow <span class="scope-tag">period</span></h3>
    <ul>
      {#each pulse.moneyFlow as row (row.label)}
        <li>{row.label}: <span class="amount">{formatOrbs(row.amount)}</span></li>
      {/each}
    </ul>

    <h3>Cash by owner type <span class="scope-tag">snapshot</span></h3>
    <ul>
      {#each pulse.cashByOwnerType as row (row.ownerType)}
        <li>{row.ownerType} cash: <span class="amount">{formatOrbs(row.cash ?? row.netCash)}</span></li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .pulse-grid {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1rem;
  }
  .pulse-grid dd {
    margin: 0;
    text-align: right;
  }
  .amount {
    font-variant-numeric: tabular-nums;
  }
  .aggregate-note {
    color: var(--sandbox-muted);
    font-size: 0.85rem;
  }
  .scope-tag {
    font-size: 0.7rem;
    color: var(--sandbox-muted);
    border: 1px solid var(--sandbox-muted);
    border-radius: 4px;
    padding: 0 0.25rem;
    margin-left: 0.25rem;
    vertical-align: middle;
  }
</style>
