<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let finances = $state(null);
  let pulse = $state(null);

  async function loadOverview() {
    loading = true;
    error = null;
    try {
      const [financesResult, pulseResult] = await Promise.all([
        sandboxFetch(`/api/sandbox/finances?owner=${identity.id}`, identity),
        sandboxFetch('/api/sandbox/economy/pulse', identity)
      ]);
      finances = financesResult;
      pulse = pulseResult;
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
    </div>

    {#if pulse}
      <div class="notice" role="note">
        <h3>Economy Pulse</h3>
        <p>
          Currency supply (not transaction volume): {formatOrbs(pulse.supply.outstandingOrbs)} outstanding,
          opening supply {formatOrbs(pulse.supply.opening)}.
        </p>
        <ul>
          {#each pulse.cashByOwnerType as row (row.ownerType)}
            <li>{row.ownerType} net cash: <span class="amount">{formatOrbs(row.netCash)}</span></li>
          {/each}
        </ul>
        <p class="pulse-note">Aggregate data only — personal statements stay private.</p>
      </div>
    {/if}

    <div class="notice" role="note">
      <p>
        Ledger-backed statements, recent transactions, and active ventures appear in My Finances and
        Market as those tasks land. Every amount traces to immutable double-entry journal lines.
      </p>
    </div>
  {/if}
</section>

<style>
  .amount {
    font-variant-numeric: tabular-nums;
  }
  .pulse-note {
    color: var(--sandbox-muted);
    font-size: 0.85rem;
  }
</style>
