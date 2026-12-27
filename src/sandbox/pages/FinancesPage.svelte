<script>
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { errorMessage, formatOrbs, sandboxFetch } from '../api-client.js';
  import StatementTabs from '../features/finances/StatementTabs.svelte';
  import TransactionDetail from '../features/finances/TransactionDetail.svelte';
  import SavingsPanel from '../features/finances/SavingsPanel.svelte';
  import PortfolioPanel from '../features/finances/PortfolioPanel.svelte';
  import PageHeading from '../components/PageHeading.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let sectionError = $state('');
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
  let loans = $state([]);
  let monetary = $state(null);
  let loanPrincipal = $state(100);
  let loanTermDays = $state(90);
  let loanRateType = $state('fixed');
  let loanPaymentAmounts = $state({});
  let loanBusy = $state(false);
  let loanNotice = $state('');
  let loanError = $state('');
  let adjustmentLoanId = $state(null);
  let adjustmentType = $state('reduce_payment');
  let adjustmentAmount = $state(10);
  let adjustmentTermDays = $state(180);
  let adjustmentPauseDays = $state(7);
  let adjustmentReason = $state('');
  let cashRequests = $state([]);
  let cashRequestType = $state('deposit');
  let cashRequestAmount = $state(10);
  let cashRequestMemo = $state('');
  let cashBusy = $state(false);
  let cashNotice = $state('');
  let cashError = $state('');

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
    sectionError = '';
    const params = new URLSearchParams({ owner: 'active' });
    if (periodFrom) params.set('from', new Date(periodFrom).toISOString());
    if (periodTo) params.set('to', new Date(periodTo).toISOString());
    const results = await Promise.allSettled([
      sandboxFetch(`/api/sandbox/finances/ledger?${params}`, identity),
      sandboxFetch('/api/sandbox/finances?owner=active', identity),
      sandboxFetch('/api/sandbox/loans', identity),
      sandboxFetch('/api/sandbox/economy/monetary-policy', identity),
      sandboxFetch('/api/sandbox/finances/cash-requests', identity)
    ]);
    const [ledgerResult, financesResult, loansResult, monetaryResult, cashRequestsResult] = results;
    const failures = [];
    if (ledgerResult.status === 'fulfilled') ledger = ledgerResult.value;
    if (financesResult.status === 'fulfilled') finances = financesResult.value;
    else failures.push(`Account summary: ${errorMessage(financesResult.reason)}`);
    if (loansResult.status === 'fulfilled') {
      loans = loansResult.value.loans;
      for (const loan of loans) {
        if (loanPaymentAmounts[loan.loanId] === undefined) loanPaymentAmounts[loan.loanId] = 10;
      }
    } else loanError = errorMessage(loansResult.reason);
    if (monetaryResult.status === 'fulfilled') monetary = monetaryResult.value;
    else failures.push(`Monetary policy: ${errorMessage(monetaryResult.reason)}`);
    if (cashRequestsResult.status === 'fulfilled') cashRequests = cashRequestsResult.value.requests ?? [];
    else cashError = errorMessage(cashRequestsResult.reason);
    if (ledgerResult.status === 'rejected') {
      error = `Transaction history: ${errorMessage(ledgerResult.reason)}`;
    } else if (failures.length > 0) {
      sectionError = failures.join(' · ');
    }
    if (ledgerResult.status === 'fulfilled') {
      if (!fromAccountId && cashAccounts[0]) fromAccountId = cashAccounts[0].accountId;
      if (!toAccountId && assetAccounts[0]) toAccountId = assetAccounts[0].accountId;
      selectedEntryId = null;
    }
    loading = false;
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
      transferError = errorMessage(cause);
    } finally {
      transferring = false;
    }
  }

  async function submitLoanApplication(event) {
    event.preventDefault();
    if (loanBusy) return;
    loanBusy = true;
    loanNotice = '';
    loanError = '';
    try {
      await sandboxFetch('/api/sandbox/loans/applications', identity, {
        method: 'POST',
        body: {
          borrowerType: 'resident',
          principal: Number(loanPrincipal),
          rateType: loanRateType,
          termDays: Number(loanTermDays),
          idempotencyKey: crypto.randomUUID()
        }
      });
      loanNotice = 'Loan application submitted for leadership review.';
      await loadLedger();
    } catch (cause) {
      loanError = errorMessage(cause);
    } finally {
      loanBusy = false;
    }
  }

  async function submitLoanPayment(loan) {
    if (loanBusy) return;
    loanBusy = true;
    loanNotice = '';
    loanError = '';
    try {
      const amount = Number(loanPaymentAmounts[loan.loanId] ?? 10);
      await sandboxFetch(`/api/sandbox/loans/${encodeURIComponent(loan.loanId)}/payments`, identity, {
        method: 'POST',
        body: { amount, idempotencyKey: crypto.randomUUID() }
      });
      loanNotice = `Payment posted for ${formatOrbs(amount)}.`;
      await loadLedger();
    } catch (cause) {
      loanError = errorMessage(cause);
    } finally {
      loanBusy = false;
    }
  }

  async function reviewLoan(loan, decision) {
    if (loanBusy) return;
    loanBusy = true;
    loanError = '';
    try {
      await sandboxFetch(`/api/sandbox/loans/applications/${encodeURIComponent(loan.loanId)}/review`, identity, {
        method: 'POST', body: { decision }
      });
      loanNotice = `Loan application ${decision === 'approve' ? 'approved' : 'rejected'}.`;
      await loadLedger();
    } catch (cause) {
      loanError = errorMessage(cause);
    } finally {
      loanBusy = false;
    }
  }

  async function submitCashRequest(event) {
    event.preventDefault();
    if (cashBusy) return;
    cashBusy = true;
    cashNotice = '';
    cashError = '';
    try {
      await sandboxFetch('/api/sandbox/finances/cash-requests', identity, {
        method: 'POST',
        body: {
          requestType: cashRequestType,
          amount: Number(cashRequestAmount),
          memo: cashRequestMemo,
          idempotencyKey: crypto.randomUUID()
        }
      });
      cashNotice = 'Simulated cash request submitted for leadership review.';
      cashRequestMemo = '';
      await loadLedger();
    } catch (cause) {
      cashError = errorMessage(cause);
    } finally {
      cashBusy = false;
    }
  }

  async function reviewCashRequest(request, decision) {
    if (cashBusy) return;
    cashBusy = true;
    cashNotice = '';
    cashError = '';
    try {
      await sandboxFetch(`/api/sandbox/finances/cash-requests/${encodeURIComponent(request.requestId)}/review`, identity, {
        method: 'POST', body: { decision }
      });
      cashNotice = `Simulated cash request ${decision === 'approve' ? 'approved' : 'rejected'}.`;
      await loadLedger();
    } catch (cause) {
      cashError = errorMessage(cause);
    } finally {
      cashBusy = false;
    }
  }

  async function requestRefinance(loan) {
    if (loanBusy) return;
    loanBusy = true;
    loanNotice = '';
    loanError = '';
    try {
      await sandboxFetch(`/api/sandbox/loans/${encodeURIComponent(loan.loanId)}/refinance`, identity, {
        method: 'POST',
        body: { rateType: loan.rateType, termDays: loan.termDays, idempotencyKey: crypto.randomUUID() }
      });
      loanNotice = 'Refinancing request submitted for leadership review.';
      await loadLedger();
    } catch (cause) {
      loanError = errorMessage(cause);
    } finally {
      loanBusy = false;
    }
  }

  async function requestAdjustment(event) {
    event.preventDefault();
    if (loanBusy || !adjustmentLoanId) return;
    loanBusy = true;
    loanNotice = '';
    loanError = '';
    try {
      const body = { adjustmentType, reason: adjustmentReason, idempotencyKey: crypto.randomUUID() };
      if (adjustmentType === 'reduce_payment') body.amount = Number(adjustmentAmount);
      if (adjustmentType === 'extend_term') body.termDays = Number(adjustmentTermDays);
      if (adjustmentType === 'pause') body.pauseDays = Number(adjustmentPauseDays);
      await sandboxFetch(`/api/sandbox/loans/${encodeURIComponent(adjustmentLoanId)}/adjustments`, identity, {
        method: 'POST', body
      });
      loanNotice = 'Hardship adjustment submitted. Small predefined changes may be approved automatically.';
      adjustmentLoanId = null;
      adjustmentReason = '';
      await loadLedger();
    } catch (cause) {
      loanError = errorMessage(cause);
    } finally {
      loanBusy = false;
    }
  }

  async function reviewAdjustment(adjustment, decision) {
    if (loanBusy) return;
    loanBusy = true;
    loanNotice = '';
    loanError = '';
    try {
      await sandboxFetch(`/api/sandbox/loans/adjustments/${encodeURIComponent(adjustment.adjustmentId)}/review`, identity, {
        method: 'POST', body: { decision }
      });
      loanNotice = `Hardship adjustment ${decision === 'approve' ? 'approved' : 'rejected'}.`;
      await loadLedger();
    } catch (cause) {
      loanError = errorMessage(cause);
    } finally {
      loanBusy = false;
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

  {#if sectionError}<p role="alert">{sectionError}</p>{/if}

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
      {#if finances}
        <p>Available cash: <strong class="amount">{formatOrbs(finances.availableCash)}</strong></p>
        <p>Net worth: <strong class="amount">{formatOrbs(finances.netWorth)}</strong></p>
      {:else}
        <p role="alert">Account summary unavailable.</p>
      {/if}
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

    <SavingsPanel {identity} />
    <PortfolioPanel {identity} />

    <section class="panel" aria-labelledby="cash-requests-heading">
      <h3 id="cash-requests-heading">Simulated Central Bank cash requests</h3>
      <p>Deposits and withdrawals are educational ledger operations. They remain inert until authorized leadership approves them.</p>
      <form onsubmit={submitCashRequest}>
        <label>Request
          <select bind:value={cashRequestType}>
            <option value="deposit">Deposit Orbs</option>
            <option value="withdrawal">Withdraw Orbs</option>
          </select>
        </label>
        <label>Amount (Orbs) <input type="number" min="0.01" step="0.01" bind:value={cashRequestAmount} required /></label>
        <label>Memo <input type="text" maxlength="500" bind:value={cashRequestMemo} /></label>
        <button type="submit" disabled={cashBusy}>Submit cash request</button>
      </form>
      {#if cashNotice}<p role="status">{cashNotice}</p>{/if}
      {#if cashError}<p class="auth-error" role="alert">{cashError}</p>{/if}
      {#if cashRequests.length > 0}
        <ul aria-label="Your simulated cash requests">
          {#each cashRequests as request (request.requestId)}
            <li>
              <strong>{request.subjectAlias ?? request.memberAlias ?? 'Member'}</strong> · {request.requestType} · {formatOrbs(request.amount)} · {request.status}
              {#if request.status === 'pending' && ['steward', 'teacher', 'admin'].includes(identity.role)}
                <button type="button" disabled={cashBusy} onclick={() => reviewCashRequest(request, 'approve')}>Approve</button>
                <button type="button" disabled={cashBusy} onclick={() => reviewCashRequest(request, 'reject')}>Reject</button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="panel" aria-labelledby="loans-heading">
      <h3 id="loans-heading">Central Bank loans</h3>
      {#if monetary}
        <p>Current loan rate: {monetary.policy.loanAprBps / 100}% APR · outstanding supply: {formatOrbs(monetary.supply.outstandingOrbs)}</p>
      {/if}
      <form onsubmit={submitLoanApplication}>
        <label>Principal (Orbs) <input type="number" min="0.01" step="0.01" bind:value={loanPrincipal} required /></label>
        <label>Repayment period
          <select bind:value={loanTermDays}>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={180}>180 days</option>
            <option value={360}>360 days</option>
          </select>
        </label>
        <label>Rate
          <select bind:value={loanRateType}>
            <option value="fixed">Fixed</option>
            <option value="variable">Variable</option>
          </select>
        </label>
        <button type="submit" disabled={loanBusy}>Apply for a resident loan</button>
      </form>
      {#if loanNotice}<p role="status">{loanNotice}</p>{/if}
      {#if loanError}<p role="alert">{loanError}</p>{/if}
      {#if loans.length === 0}
        <p>No loans or applications yet.</p>
      {:else}
        <ul>
          {#each loans as loan (loan.loanId)}
            <li>
              <strong>{loan.borrowerType} loan</strong> · {loan.status} ·
              {formatOrbs(loan.outstandingPrincipal ?? loan.principal)} outstanding ·
              {loan.rateAprBps / 100}% {loan.rateType} · next payment day {loan.nextPaymentDay}
              {#if loan.repaymentAssessment}
                <p class="loan-assessment">
                  Application repayment assessment: {loan.repaymentEligible ? 'eligible' : 'insufficient current capacity'} · {loan.repaymentAssessment.basis}
                </p>
              {/if}
              {#if loan.status === 'pending' && ['steward', 'teacher', 'admin'].includes(identity.role)}
                <button type="button" disabled={loanBusy} onclick={() => reviewLoan(loan, 'approve')}>Approve</button>
                <button type="button" disabled={loanBusy} onclick={() => reviewLoan(loan, 'reject')}>Reject</button>
              {/if}
              {#if ['active', 'overdue', 'defaulted'].includes(loan.status)}
                <form onsubmit={(event) => { event.preventDefault(); submitLoanPayment(loan); }}>
                  <label>Additional payment (Orbs) <input type="number" min="0.01" step="0.01" bind:value={loanPaymentAmounts[loan.loanId]} required /></label>
                  <button type="submit" disabled={loanBusy}>Post payment</button>
                </form>
                <button type="button" disabled={loanBusy} onclick={() => requestRefinance(loan)}>Request refinancing</button>
                <button type="button" disabled={loanBusy} onclick={() => (adjustmentLoanId = loan.loanId)}>Request hardship adjustment</button>
              {/if}
              {#if (loan.adjustments ?? []).length > 0}
                <ul aria-label="Hardship adjustments">
                  {#each loan.adjustments as adjustment (adjustment.adjustmentId)}
                    <li>
                      {adjustment.adjustmentType} · {adjustment.status} · {adjustment.automatic ? 'automatic rule' : 'leadership review'}
                      {#if adjustment.status === 'pending' && ['steward', 'teacher', 'admin'].includes(identity.role)}
                        <button type="button" disabled={loanBusy} onclick={() => reviewAdjustment(adjustment, 'approve')}>Approve adjustment</button>
                        <button type="button" disabled={loanBusy} onclick={() => reviewAdjustment(adjustment, 'reject')}>Reject adjustment</button>
                      {/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if adjustmentLoanId}
        <form onsubmit={requestAdjustment} aria-label="Request hardship adjustment">
          <h4>Hardship adjustment</h4>
          <label>Adjustment
            <select bind:value={adjustmentType}>
              <option value="reduce_payment">Reduce scheduled payment</option>
              <option value="extend_term">Extend repayment term</option>
              <option value="pause">Temporary payment pause</option>
            </select>
          </label>
          {#if adjustmentType === 'reduce_payment'}
            <label>New scheduled principal (Orbs) <input type="number" min="0.01" step="0.01" bind:value={adjustmentAmount} required /></label>
          {:else if adjustmentType === 'extend_term'}
            <label>New repayment period
              <select bind:value={adjustmentTermDays}>
                <option value={90}>90 days</option>
                <option value={180}>180 days</option>
                <option value={360}>360 days</option>
              </select>
            </label>
          {:else}
            <label>Pause length (days) <input type="number" min="1" max="360" step="1" bind:value={adjustmentPauseDays} required /></label>
          {/if}
          <label>Explain your circumstances <textarea bind:value={adjustmentReason} minlength="2" maxlength="2000" required></textarea></label>
          <button type="submit" disabled={loanBusy}>Submit adjustment</button>
          <button type="button" onclick={() => (adjustmentLoanId = null)}>Cancel</button>
        </form>
      {/if}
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
