<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let pulse = $state(null);
  let actions = $state([]);

  const isSteward = $derived(identity.role === 'steward' || identity.role === 'teacher');

  // Sensitive operations stay disabled until the owner approves the
  // approval matrix; they are listed for transparency, never rendered as
  // usable controls.
  const disabledOperations = [
    'Reset or close a season',
    'Treasury policy changes',
    'Member balance adjustments',
    'Two-person distributions above threshold'
  ];

  onMount(async () => {
    if (!isSteward) {
      loading = false;
      return;
    }
    try {
      const [pulseResult, auditResult] = await Promise.all([
        sandboxFetch('/api/sandbox/steward/overview', identity),
        sandboxFetch('/api/sandbox/steward/audit', identity)
      ]);
      pulse = pulseResult;
      actions = auditResult.actions;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  });
</script>

<section aria-labelledby="steward-heading">
  <h2 id="steward-heading">Steward Room</h2>

  {#if !isSteward}
    <p role="alert">Access restricted to stewards and teachers. This destination is not part of member navigation.</p>
  {:else if loading}
    <p role="status">Loading steward data…</p>
  {:else if error}
    <p role="alert">{error}</p>
  {:else}
    <p class="aggregate-note">
      Steward views are aggregate-only. Individual member finances remain hidden until the owner
      approves a different policy.
    </p>

    {#if pulse}
      <h3>Aggregate Economy Pulse</h3>
      <p class="aggregate-note">
        Snapshot metrics are point-in-time readings; period metrics cover all posted history.
      </p>
      <dl class="pulse-grid">
        <dt>Outstanding Orbs <span class="scope-tag">snapshot</span></dt><dd class="amount">{formatOrbs(pulse.supply.outstandingOrbs)}</dd>
        <dt>Opening supply <span class="scope-tag">snapshot</span></dt><dd class="amount">{formatOrbs(pulse.supply.opening)}</dd>
        <dt>Transaction volume <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.transactionVolume)}</dd>
        <dt>Venture margin <span class="scope-tag">period</span></dt><dd class="amount">{formatOrbs(pulse.venturePerformance.margin)}</dd>
      </dl>
      <ul>
        {#each pulse.cashByOwnerType as row (row.ownerType)}
          <li>{row.ownerType} cash <span class="scope-tag">snapshot</span>: <span class="amount">{formatOrbs(row.netCash)}</span></li>
        {/each}
      </ul>
    {/if}

    <h3>Disabled sensitive operations</h3>
    <p class="aggregate-note">
      Awaiting the owner's approval matrix — these actions cannot be invoked:
    </p>
    <ul>
      {#each disabledOperations as operation (operation)}
        <li>{operation} — disabled</li>
      {/each}
    </ul>

    <h3>Audit log</h3>
    {#if actions.length === 0}
      <p role="status">No steward actions recorded yet.</p>
    {:else}
      <ul>
        {#each actions as action (action.id)}
          <li>{action.action} by {action.actorAlias ?? 'Club steward'} — {action.createdAt}</li>
        {/each}
      </ul>
    {/if}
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
