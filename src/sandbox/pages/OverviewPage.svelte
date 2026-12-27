<script>
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { errorMessage, formatOrbs, sandboxFetch } from '../api-client.js';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let finances = $state(null);
  let pulse = $state(null);
  let ledger = $state(null);
  let ventures = $state([]);
  let notifications = $state([]);
  let unreadCount = $state(0);
  let notificationError = $state('');
  let sectionErrors = $state({ finances: '', pulse: '', ledger: '', ventures: '', notifications: '' });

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
  let unreadNotifications = $derived.by(() => {
    const priority = { critical: 0, warning: 1, info: 2 };
    return notifications
      .filter((notification) => !notification.readAt)
      .sort((left, right) => (priority[left.severity] ?? 3) - (priority[right.severity] ?? 3) || right.createdAt.localeCompare(left.createdAt))
      .slice(0, 5);
  });

  function entryAmount(entry) {
    return entry.lines.reduce((sum, line) => {
      if (!cashAccountIds.has(line.accountId)) return sum;
      return sum + line.debit - line.credit;
    }, 0);
  }

  async function loadOverview() {
    loading = true;
    error = null;
    notificationError = '';
    const nextErrors = { finances: '', pulse: '', ledger: '', ventures: '', notifications: '' };
    const results = await Promise.allSettled([
      sandboxFetch('/api/sandbox/finances?owner=active', identity),
      sandboxFetch('/api/sandbox/economy/pulse', identity),
      sandboxFetch('/api/sandbox/finances/ledger?owner=active', identity),
      sandboxFetch('/api/sandbox/ventures', identity),
      sandboxFetch('/api/sandbox/notifications', identity)
    ]);
    const [financesResult, pulseResult, ledgerResult, venturesResult, notificationsResult] = results;
    const failures = [];
    if (financesResult.status === 'fulfilled') finances = financesResult.value;
    else {
      nextErrors.finances = errorMessage(financesResult.reason);
      failures.push(`Financial summary: ${nextErrors.finances}`);
    }
    if (pulseResult.status === 'fulfilled') pulse = pulseResult.value;
    else {
      nextErrors.pulse = errorMessage(pulseResult.reason);
      failures.push(`Economy pulse: ${nextErrors.pulse}`);
    }
    if (ledgerResult.status === 'fulfilled') ledger = ledgerResult.value;
    else {
      nextErrors.ledger = errorMessage(ledgerResult.reason);
      failures.push(`Transaction history: ${nextErrors.ledger}`);
    }
    if (venturesResult.status === 'fulfilled') ventures = venturesResult.value.ventures;
    else {
      nextErrors.ventures = errorMessage(venturesResult.reason);
      failures.push(`Businesses: ${nextErrors.ventures}`);
    }
    if (notificationsResult.status === 'fulfilled') {
      notifications = notificationsResult.value.notifications ?? [];
      unreadCount = notificationsResult.value.unreadCount ?? 0;
    } else {
      nextErrors.notifications = errorMessage(notificationsResult.reason);
      notificationError = `Notifications: ${nextErrors.notifications}`;
    }
    sectionErrors = nextErrors;
    if (financesResult.status === 'rejected' && ledgerResult.status === 'rejected') {
      error = failures.join(' · ');
    }
    loading = false;
  }

  async function markRead(notification) {
    notificationError = '';
    try {
      await sandboxFetch(`/api/sandbox/notifications/${encodeURIComponent(notification.notificationId)}/read`, identity, {
        method: 'POST', body: {}
      });
      await loadOverview();
    } catch (cause) {
      notificationError = errorMessage(cause);
    }
  }

  onMount(loadOverview);
</script>

<section id="overview-page" class="portal-page" aria-labelledby="overview-heading">
  <PageHeading
    id="overview-heading"
    kicker="Home · shared economy"
    title="Home"
    subtitle={`Signed in as ${identity.alias} (${identity.role}).`}
    status="Member view"
  />

  {#if loading}
    <p role="status">Loading your overview…</p>
  {:else if error}
    <p role="alert">Could not load the overview: {error}</p>
    <button type="button" onclick={loadOverview}>Try again</button>
  {:else}
    <section class="mh-balance" aria-label="Your cash">
      {#if finances}
        <p class="mh-balance__label">Your cash</p>
        <p class="mh-balance__value amount">{formatOrbs(finances.availableCash)}</p>
        <p class="mh-balance__caption">Available cash · derived from the immutable ledger</p>
        <dl class="mh-kpi-grid">
          <div class="mh-kpi">
            <dt class="mh-kpi__label">Net worth</dt>
            <dd class="mh-kpi__value amount">{formatOrbs(finances.netWorth)}</dd>
          </div>
        </dl>
      {:else}
        <p role="alert">Financial summary unavailable{sectionErrors.finances ? `: ${sectionErrors.finances}` : '.'}</p>
        <button type="button" onclick={loadOverview}>Retry</button>
      {/if}
      {#if ledger}
        <dl class="mh-kpi-grid">
          <div class="mh-kpi">
            <dt class="mh-kpi__label">Today’s inflows</dt>
            <dd class="mh-kpi__value amount">{formatOrbs(dailyTotals.receipts)}</dd>
          </div>
          <div class="mh-kpi">
            <dt class="mh-kpi__label">Today’s outflows</dt>
            <dd class="mh-kpi__value amount">{formatOrbs(dailyTotals.payments)}</dd>
          </div>
        </dl>
      {:else}
        <p role="alert">Daily cash flow unavailable{sectionErrors.ledger ? `: ${sectionErrors.ledger}` : '.'}</p>
      {/if}
    </section>

    {#if notificationError}<p role="alert">{notificationError}</p>{/if}

    {#if unreadNotifications.length > 0}
      <section class="panel notice" aria-labelledby="attention-heading">
        <h3 id="attention-heading">Needs your attention {unreadCount > unreadNotifications.length ? `(${unreadCount})` : ''}</h3>
        <ul>
          {#each unreadNotifications as notification (notification.notificationId)}
            <li class={notification.severity}>
              <strong>{notification.title}</strong>
              <p>{notification.body}</p>
              <button type="button" onclick={() => markRead(notification)}>Mark read</button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if pulse}
      <div class="panel notice" role="note">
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
        <a href="#/economy">Open The Economy for full indicators</a>
      </div>
    {:else if sectionErrors.pulse}
      <div class="panel notice" role="alert">
        <h3>Economy Pulse</h3>
        <p>Economy pulse unavailable: {sectionErrors.pulse}</p>
        <button type="button" onclick={loadOverview}>Retry</button>
      </div>
    {/if}

    <div class="panel notice" role="note">
      <h3>Recent transactions</h3>
      {#if !ledger}
        <p role="alert">Transaction history unavailable{sectionErrors.ledger ? `: ${sectionErrors.ledger}` : '.'}</p>
        <button type="button" onclick={loadOverview}>Retry</button>
      {:else if recentEntries.length === 0}
        <p role="status">No transactions yet. Complete onboarding to receive your starting Orbs, then explore savings, transfers, and club businesses.</p>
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

    <div class="panel notice" role="note">
      <h3>Active ventures</h3>
      {#if sectionErrors.ventures}
        <p role="alert">Businesses unavailable: {sectionErrors.ventures}</p>
        <button type="button" onclick={loadOverview}>Retry</button>
      {:else if activeVentures.length === 0}
        <p role="status">No active ventures yet. Check back as club businesses launch or explore opportunities in Business.</p>
      {:else}
        <ul>
          {#each activeVentures as venture (venture.id)}
            <li>
              <a href="#/market">{venture.name}</a> — cash {formatOrbs(venture.cash)}, margin {formatOrbs(venture.margin)}
            </li>
          {/each}
        </ul>
      {/if}
      <a href="#/market">Open Business</a>
    </div>
  {/if}
</section>
