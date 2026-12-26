<script>
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { formatOrbs, sandboxFetch } from '../api-client.js';
  import StatementTabs from '../features/finances/StatementTabs.svelte';
  import TransactionDetail from '../features/finances/TransactionDetail.svelte';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let ledger = $state(null);
  let finances = $state(null);
  let selectedEntryId = $state(null);
  let periodFrom = $state('');
  let periodTo = $state('');
  let fromAccountId = $state('');
  let toAccountId = $state('');
  let transferAmount = $state('');
  let transferMemo = $state('');
  let transferNotice = $state('');
  let transferError = $state('');
  let transferring = $state(false);

  // Statement totals are calculated by the Worker from posted journal lines;
  // the browser only renders the server response.
  let statements = $derived(ledger?.statements ?? null);
  let statementError = $derived(ledger?.statementError ?? null);
  let cashAccountIds = $derived(new Set((ledger?.accounts ?? [])
    .filter((account) => account.code === 'member-cash' || account.statementGroup === 'cash')
    .map((account) => account.accountId)));
  let assetAccounts = $derived((finances?.accounts ?? []).filter((account) => account.category === 'asset'));
  let cashAccounts = $derived(assetAccounts.filter((account) => account.code === 'member-cash' || account.statementGroup === 'cash'));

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
      const [ledgerResult, financesResult] = await Promise.all([
        sandboxFetch(`/api/sandbox/finances/ledger?${params}`, identity),
        sandboxFetch(`/api/sandbox/finances?owner=${encodeURIComponent(identity.id)}`, identity)
      ]);
      ledger = ledgerResult;
      finances = financesResult;
      if (!fromAccountId && cashAccounts[0]) fromAccountId = cashAccounts[0].accountId;
      if (!toAccountId && assetAccounts[0]) toAccountId = assetAccounts[0].accountId;
      selectedEntryId = null;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  async function submitTransfer(event) {
    event.preventDefault();
    transferNotice = '';
    transferError = '';
    transferring = true;
    try {
      const result = await sandboxFetch('/api/sandbox/finances/transfers', identity, {
        method: 'POST',
        body: {
          fromAccountId,
          toAccountId,
          amount: transferAmount,
          memo: transferMemo,
          idempotencyKey: crypto.randomUUID()
        }
      });
      transferNotice = `Transfer posted: ${formatOrbs(result.amount)}`;
      transferAmount = '';
      transferMemo = '';
      await loadLedger();
    } catch (cause) {
      transferError = cause.message;
    } finally {
      transferring = false;
    }
  }

  function clearPeriod() {
    periodFrom = '';
    periodTo = '';
    loadLedger();
  }

  onMount(loadLedger);
</script>

<section class="portal-page" aria-labelledby="finances-heading">
  <PageHeading
    id="finances-heading"
    kicker="Personal finance · private"
    title="My Finances"
    subtitle="Statements and transaction details derived from your posted journal lines."
    status="Private"
  />

  {#if loading}
    <p role="status">Loading your finances…</p>
  {:else if error}
    <p role="alert">Could not load your finances: {error}</p>
    <button type="button" onclick={loadLedger}>Try again</button>
  {:else if ledger}
    <div class="period-selector panel">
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

    <section class="panel" aria-labelledby="account-summary-heading">
      <h3 id="account-summary-heading">Accounts</h3>
      <p>Available cash: <strong class="amount">{formatOrbs(finances?.availableCash ?? 0)}</strong></p>
      <p>Net worth: <strong class="amount">{formatOrbs(finances?.netWorth ?? 0)}</strong></p>
      <ul>
        {#each finances?.accounts ?? [] as account (account.accountId)}
          <li>{account.code} · {account.category} · <span class="amount">{formatOrbs(account.balance)}</span></li>
        {/each}
      </ul>
    </section>

    <section class="panel" aria-labelledby="transfer-heading">
      <h3 id="transfer-heading">Transfer between your accounts</h3>
      <form onsubmit={submitTransfer}>
        <label>
          From
          <select bind:value={fromAccountId} required>
            {#each cashAccounts as account (account.accountId)}
              <option value={account.accountId}>{account.code} · {formatOrbs(account.balance)}</option>
            {/each}
          </select>
        </label>
        <label>
          To
          <select bind:value={toAccountId} required>
            {#each assetAccounts as account (account.accountId)}
              <option value={account.accountId}>{account.code} · {formatOrbs(account.balance)}</option>
            {/each}
          </select>
        </label>
        <label>
          Amount (Orbs)
          <input type="number" min="0.01" step="0.01" bind:value={transferAmount} required />
        </label>
        <label>
          Memo
          <input type="text" maxlength="500" bind:value={transferMemo} />
        </label>
        <button type="submit" disabled={transferring || !fromAccountId || !toAccountId}>
          {transferring ? 'Posting…' : 'Post transfer'}
        </button>
      </form>
      {#if transferNotice}<p role="status">{transferNotice}</p>{/if}
      {#if transferError}<p role="alert">{transferError}</p>{/if}
    </section>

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
