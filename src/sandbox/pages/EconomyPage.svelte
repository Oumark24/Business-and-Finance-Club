<script>
  import { onMount } from 'svelte';
  import { errorMessage, formatOrbs, sandboxFetch } from '../api-client.js';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let pulse = $state.raw(null);
  let monetary = $state.raw(null);
  let monetaryError = $state('');

  function formatBps(bps) {
    if (bps === null || bps === undefined || !Number.isFinite(Number(bps))) return null;
    const value = Number(bps);
    return `${(value / 100).toFixed(2)}% (${value} bps)`;
  }

  async function loadEconomy() {
    loading = true;
    error = null;
    monetaryError = '';
    try {
      const [pulseResult, monetaryResult] = await Promise.all([
        sandboxFetch('/api/sandbox/economy/pulse', identity),
        sandboxFetch('/api/sandbox/economy/monetary-policy', identity).catch((cause) => ({ providerError: errorMessage(cause) }))
      ]);
      pulse = pulseResult;
      if (monetaryResult.providerError) monetaryError = monetaryResult.providerError;
      else monetary = monetaryResult;
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      loading = false;
    }
  }

  onMount(loadEconomy);
</script>

<section class="portal-page" aria-labelledby="economy-heading">
  <PageHeading
    id="economy-heading"
    kicker="Club economy · aggregate"
    title="The Economy"
    subtitle="Aggregate club data only. Personal statements remain private by default."
    status="Aggregate only"
  />

  {#if loading}
    <p role="status">Loading economy indicators…</p>
  {:else if error}
    <p role="alert">Could not load indicators: {error}</p>
    <button type="button" onclick={loadEconomy}>Try again</button>
  {:else if pulse}
    <dl class="mh-kpi-grid panel" aria-label="Economy summary">
      <div class="mh-kpi">
        <dt class="mh-kpi__label">Economy day</dt>
        <dd class="mh-kpi__value">Day {pulse.economyDay}</dd>
      </div>
      <div class="mh-kpi">
        <dt class="mh-kpi__label">Orbs in circulation</dt>
        <dd class="mh-kpi__value amount">{formatOrbs(pulse.supply.outstandingOrbs)}</dd>
      </div>
      <div class="mh-kpi">
        <dt class="mh-kpi__label">Active businesses</dt>
        <dd class="mh-kpi__value">{pulse.activeVentures}</dd>
      </div>
      <div class="mh-kpi">
        <dt class="mh-kpi__label">Loan rate</dt>
        <dd class="mh-kpi__value">{monetary?.policy?.loanAprBps !== null && monetary?.policy?.loanAprBps !== undefined ? `${(Number(monetary.policy.loanAprBps) / 100).toFixed(2)}%` : '—'}</dd>
      </div>
    </dl>

    <h3>Economy Pulse</h3>
    <p class="aggregate-note">
      Period metrics cover all posted history. Snapshot metrics are point-in-time readings of current state.
    </p>
    <dl class="pulse-grid panel">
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
    <dl class="pulse-grid panel">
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

    <h3>Monetary policy <span class="scope-tag">server-verified observations</span></h3>
    {#if monetary}
      <dl class="pulse-grid panel">
        <dt>Active policy version</dt><dd>{monetary.policy?.version ?? '—'}</dd>
        <dt>Loan APR</dt><dd>{formatBps(monetary.policy?.loanAprBps) ?? '—'}</dd>
        <dt>Price inflation</dt><dd>{formatBps(monetary.metrics?.inflationBps) ?? 'Unavailable — no price-index observation'}</dd>
        <dt>Money-supply growth</dt><dd>{formatBps(monetary.metrics?.moneySupplyGrowthBps) ?? 'Unavailable'}</dd>
        <dt>Price index</dt><dd>{monetary.metrics?.priceIndex?.valueBps ?? 'Unavailable'} {#if monetary.metrics?.priceIndex?.baselineValueBps !== null && monetary.metrics?.priceIndex?.baselineValueBps !== undefined}(baseline {monetary.metrics.priceIndex.baselineValueBps}){/if}</dd>
        <dt>Activity growth</dt><dd>{formatBps(monetary.metrics?.activityGrowthBps) ?? 'Unavailable'}</dd>
        <dt>Demand growth</dt><dd>{formatBps(monetary.metrics?.demandGrowthBps) ?? 'Unavailable'}</dd>
      </dl>
      <p class="aggregate-note">Price inflation and money-supply growth are separate measurements. A missing price index is reported as unavailable, never inferred from Orb issuance.</p>
      {#if monetary.events?.length}
        <h4>Recent monetary events</h4>
        <ul>
          {#each monetary.events as event (event.id)}
            <li>Day {event.day}: {event.eventType} · {formatOrbs(event.amount)} · {event.status}</li>
          {/each}
        </ul>
      {/if}
    {:else if monetaryError}
      <p role="alert">Monetary-policy observations could not be loaded: {monetaryError}</p>
    {:else}
      <p role="status">Monetary-policy observations are unavailable.</p>
    {/if}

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
