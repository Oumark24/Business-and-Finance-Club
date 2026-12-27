<script>
  import { onMount, tick } from 'svelte';
  import { errorMessage, formatOrbs, sandboxFetch } from '../api-client.js';
  import TransactionReview from '../components/TransactionReview.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let notice = $state('');
  let ventures = $state([]);
  let applications = $state([]);
  let memberDirectory = $state([]);
  let directoryError = $state('');
  let applicationBusy = $state('');
  let review = $state(null);
  let busy = $state(false);
  let ventureBusy = $state(false);
  let ventureSubmitKey = $state('');
  let grantResponseTarget = $state('');
  let grantResponseKey = $state('');
  let selectedVentureId = $state(null);
  let saleQuantity = $state(1);
  let grantAmount = $state(100);
  let requestedShare = $state(10);
  let distributionAmount = $state(100);
  let restockAmount = $state(100);
  let expenseAmount = $state(25);
  let expenseCategory = $state('operating');
  let expenseMemo = $state('');
  let form = $state({ name: '', sector: 'food', borough: 'queens', offer: '', price: 50, unitCost: 20, operatingCosts: 0 });
  let management = $state(null);
  let investmentOptions = $state([]);
  let termsForm = $state({ offer: '', price: 0, unitCost: 0, operatingCosts: 0 });
  let employeeMemberId = $state('');
  let employeeWage = $state(25);
  let investmentKey = $state('capacity');
  let operationBusy = $state(false);
  let operationTarget = $state('');
  let operationKey = $state('');
  let quarter = $state(`${new Date().getUTCFullYear()}-Q${Math.floor(new Date().getUTCMonth() / 3) + 1}`);
  let report = $state(null);
  let reportBusy = $state(false);
  let transfers = $state([]);
  let closure = $state(null);
  let transferForm = $state({ buyerId: '', transferredShare: 100, amount: 0 });

  let selectedVenture = $derived(ventures.find((venture) => venture.id === selectedVentureId) ?? null);

  function memberAlias(memberId) {
    return memberDirectory.find((member) => member.id === memberId)?.alias ?? 'Unknown member';
  }

  async function loadVentures() {
    loading = true;
    error = null;
    directoryError = '';
    try {
      const [bodyResult, applicationResult, directoryResult] = await Promise.allSettled([
        sandboxFetch('/api/sandbox/ventures', identity),
        sandboxFetch('/api/sandbox/ventures/applications', identity),
        sandboxFetch('/api/sandbox/members/directory', identity)
      ]);
      if (bodyResult.status === 'rejected') throw bodyResult.reason;
      if (applicationResult.status === 'rejected') throw applicationResult.reason;
      ventures = bodyResult.value.ventures;
      applications = applicationResult.value.applications;
      if (directoryResult.status === 'fulfilled') {
        memberDirectory = directoryResult.value.members ?? [];
      } else {
        memberDirectory = [];
        directoryError = `Member aliases unavailable: ${errorMessage(directoryResult.reason)}`;
      }
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      loading = false;
    }
  }

  onMount(loadVentures);

  // Element that opened the current review; keyboard focus returns here on
  // cancellation so it is not dropped on the document body.
  let reviewReturnFocus = null;

  function requestReview(kind, venture, payload, summary) {
    reviewReturnFocus = document.activeElement;
    error = null;
    notice = '';
    review = { kind, venture, payload, summary };
  }

  function key() {
    return crypto.randomUUID();
  }

  function operationIdentity(target) {
    if (operationTarget !== target) {
      operationTarget = target;
      operationKey = key();
    }
    return operationKey;
  }

  function finishOperation() {
    operationTarget = '';
    operationKey = '';
  }

  async function loadSelectedOperations(venture = selectedVenture) {
    if (!venture) return;
    try {
      const requests = [sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(venture.id)}/investments`, identity)];
      if (venture.canViewPrivate) {
        requests.push(
          sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(venture.id)}/management`, identity),
          sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(venture.id)}/transfers`, identity),
          sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(venture.id)}/closure`, identity)
        );
      }
      const [optionsBody, managementBody, transferBody, closureBody] = await Promise.all(requests);
      investmentOptions = optionsBody.investments;
      management = venture.canViewPrivate ? managementBody : null;
      transfers = venture.canViewPrivate ? transferBody.transfers : [];
      closure = venture.canViewPrivate ? closureBody : null;
    } catch (cause) {
      error = errorMessage(cause);
    }
  }

  async function selectVenture(venture) {
    selectedVentureId = venture.id;
    management = null;
    report = null;
    transfers = [];
    closure = null;
    termsForm = {
      offer: venture.offer,
      price: venture.price,
      unitCost: venture.unitCost ?? 0,
      operatingCosts: venture.operatingCosts ?? 0
    };
    await loadSelectedOperations(venture);
  }

  async function submitTerms(event) {
    event.preventDefault();
    if (!selectedVenture || operationBusy) return;
    operationBusy = true;
    error = null;
    notice = '';
    try {
      await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/terms`, identity, {
        method: 'POST',
        body: { ...termsForm, idempotencyKey: operationIdentity(`terms:${selectedVenture.id}`) }
      });
      finishOperation();
      notice = `Terms updated for ${selectedVenture.name}.`;
      await loadVentures();
      await loadSelectedOperations();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      operationBusy = false;
    }
  }

  async function submitEmployee(event) {
    event.preventDefault();
    if (!selectedVenture || operationBusy) return;
    operationBusy = true;
    error = null;
    notice = '';
    try {
      await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/employees`, identity, {
        method: 'POST',
        body: {
          memberId: employeeMemberId,
          wage: Number(employeeWage),
          idempotencyKey: operationIdentity(`employee:${selectedVenture.id}:${employeeMemberId}`)
        }
      });
      finishOperation();
      employeeMemberId = '';
      notice = `Employee assignment saved for ${selectedVenture.name}.`;
      await loadVentures();
      await loadSelectedOperations();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      operationBusy = false;
    }
  }

  function reviewInvestment(venture) {
    const option = investmentOptions.find((item) => item.key === investmentKey);
    if (!option) return;
    requestReview('investments', venture, { investmentKey, idempotencyKey: key() }, [
      { label: 'Investment', value: option.name },
      { label: 'Cost', value: formatOrbs(option.cost) },
      { label: 'Expected benefit', value: option.description },
      { label: 'Expected effect', value: 'Venture cash decreases and a recorded investment asset increases. No ownership changes.' }
    ]);
  }

  async function loadReport(privateDetail = false) {
    if (!selectedVenture || reportBusy) return;
    reportBusy = true;
    error = null;
    try {
      const suffix = privateDetail ? '/private' : '';
      report = await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/reports${suffix}?quarter=${encodeURIComponent(quarter)}`, identity);
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      reportBusy = false;
    }
  }

  async function submitTransfer(event) {
    event.preventDefault();
    if (!selectedVenture || operationBusy) return;
    operationBusy = true;
    error = null;
    notice = '';
    try {
      await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/transfers`, identity, {
        method: 'POST',
        body: {
          buyerId: transferForm.buyerId,
          transferredShare: Number(transferForm.transferredShare),
          amount: Number(transferForm.amount),
          idempotencyKey: operationIdentity(`transfer:${selectedVenture.id}:${transferForm.buyerId}`)
        }
      });
      finishOperation();
      transferForm = { buyerId: '', transferredShare: 100, amount: 0 };
      notice = 'Ownership transfer requested; leadership approval is required.';
      await loadSelectedOperations();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      operationBusy = false;
    }
  }

  async function reviewTransfer(transfer, decision) {
    if (!selectedVenture || operationBusy) return;
    operationBusy = true;
    error = null;
    try {
      await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/transfers/${encodeURIComponent(transfer.transferId)}/review`, identity, {
        method: 'POST', body: { decision }
      });
      notice = `Ownership transfer ${decision === 'approve' ? 'approved' : 'rejected'}.`;
      await loadSelectedOperations();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      operationBusy = false;
    }
  }

  async function submitClosure() {
    if (!selectedVenture || operationBusy) return;
    operationBusy = true;
    error = null;
    notice = '';
    try {
      closure = await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/closure`, identity, {
        method: 'POST', body: { idempotencyKey: operationIdentity(`closure:${selectedVenture.id}`) }
      });
      finishOperation();
      notice = closure.approvalRequired ? 'Closure submitted for leadership review.' : 'Business closed; history preserved.';
      await loadVentures();
      await loadSelectedOperations();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      operationBusy = false;
    }
  }

  async function reviewClosure(decision) {
    if (!selectedVenture || !closure || operationBusy) return;
    operationBusy = true;
    error = null;
    try {
      closure = await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(selectedVenture.id)}/closure/review`, identity, {
        method: 'POST', body: { closureId: closure.closureId, decision }
      });
      notice = `Closure ${decision === 'approve' ? 'approved' : 'rejected'}.`;
      await loadVentures();
      await loadSelectedOperations();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      operationBusy = false;
    }
  }

  function focusMarketHeading() {
    document.getElementById('market-heading')?.focus({ preventScroll: true });
  }

  async function cancelReview() {
    if (busy) return;
    review = null;
    await tick();
    if (reviewReturnFocus?.isConnected) reviewReturnFocus.focus({ preventScroll: true });
    else focusMarketHeading();
    reviewReturnFocus = null;
  }

  const REVIEW_LABELS = {
    sales: 'Sale',
    grants: 'Ownership request',
    distributions: 'Distribution',
    restock: 'Restock',
    expenses: 'Expense',
    investments: 'Investment'
  };

  async function confirmReview() {
    if (!review || busy) return;
    busy = true;
    error = null;
    notice = '';
    const { kind, venture, payload } = review;
    try {
      await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(venture.id)}/${kind}`, identity, {
        method: 'POST',
        body: payload
      });
      review = null;
      reviewReturnFocus = null;
      notice = `${REVIEW_LABELS[kind] ?? kind} posted for ${venture.name}.`;
      await loadVentures();
      await loadSelectedOperations();
      await tick();
      focusMarketHeading();
    } catch (cause) {
      // The review stays open with the same payload and idempotency key, so a
      // retry cannot silently post a different transaction. Return focus to
      // the review so keyboard users can retry or cancel.
      error = errorMessage(cause);
      await tick();
      document.querySelector('.transaction-review')?.focus({ preventScroll: true });
    } finally {
      busy = false;
    }
  }

  function resetVentureSubmitKey() {
    // Form edits start a new logical submission; a retained key would dedupe
    // the edited request against the original and silently drop the changes.
    ventureSubmitKey = '';
  }

  async function submitVenture(event) {
    event.preventDefault();
    if (ventureBusy) return;
    error = null;
    notice = '';
    ventureBusy = true;
    try {
      // Retain the key across retries of the same unchanged form so a lost
      // response dedupes instead of double-posting; editing resets it.
      if (!ventureSubmitKey) ventureSubmitKey = key();
      const createdName = form.name;
      await sandboxFetch('/api/sandbox/ventures', identity, {
        method: 'POST',
        body: {
          name: form.name,
          sector: form.sector,
          borough: form.borough,
          offer: form.offer,
          price: Number(form.price),
          unitCost: Number(form.unitCost),
          operatingCosts: Number(form.operatingCosts),
          status: 'draft',
          idempotencyKey: ventureSubmitKey
        }
      });
      ventureSubmitKey = '';
      form = { name: '', sector: 'food', borough: 'queens', offer: '', price: 50, unitCost: 20, operatingCosts: 0 };
      notice = `Application for ${createdName} submitted; it is pending leadership approval.`;
      await loadVentures();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      ventureBusy = false;
    }
  }

  async function reviewApplication(application, decision) {
    if (applicationBusy) return;
    applicationBusy = application.applicationId;
    error = null;
    notice = '';
    try {
      await sandboxFetch(`/api/sandbox/ventures/applications/${encodeURIComponent(application.applicationId)}/review`, identity, {
        method: 'POST',
        body: { decision }
      });
      notice = `Application ${decision === 'approve' ? 'approved' : 'rejected'}: ${application.name}.`;
      await loadVentures();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      applicationBusy = '';
    }
  }

  async function respondToGrant(venture, grant, decision) {
    if (busy) return;
    busy = true;
    error = null;
    notice = '';
    const target = `${venture.id}:${grant.id}:${decision}`;
    try {
      // Retain one key per grant/decision so a retry dedupes; choosing a
      // different response starts a new logical operation.
      if (grantResponseTarget !== target) {
        grantResponseTarget = target;
        grantResponseKey = key();
      }
      await sandboxFetch(
        `/api/sandbox/ventures/${encodeURIComponent(venture.id)}/grants/${encodeURIComponent(grant.id)}/${decision}`,
        identity,
        { method: 'POST', body: { idempotencyKey: grantResponseKey } }
      );
      grantResponseTarget = '';
      grantResponseKey = '';
      notice = `Ownership request ${decision === 'accept' ? 'accepted' : 'rejected'}.`;
      await loadVentures();
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      busy = false;
    }
  }

  function reviewSale(venture) {
    const total = Number(saleQuantity) * venture.price;
    requestReview('sales', venture, { quantity: Number(saleQuantity), idempotencyKey: key() }, [
      { label: 'Payer', value: identity.alias },
      { label: 'Recipient', value: venture.name },
      { label: 'Quantity', value: String(saleQuantity) },
      { label: 'Total payment', value: formatOrbs(total) },
      { label: 'Expected effect', value: 'Buyer cash decreases; venture cash and revenue increase; COGS is recorded separately.' }
    ]);
  }

  function reviewGrantRequest(venture) {
    requestReview('grants', venture, { amount: Number(grantAmount), requestedShare: Number(requestedShare), idempotencyKey: key() }, [
      { label: 'Applicant', value: identity.alias },
      { label: 'Venture', value: venture.name },
      { label: 'Proposed contribution', value: formatOrbs(grantAmount) },
      { label: 'Requested ownership', value: `${requestedShare}%` },
      { label: 'What happens next', value: 'This creates a pending request only. No money moves and no ownership changes until every current owner explicitly accepts. If accepted, your cash decreases, your investment asset increases, venture cash and contributed capital increase, and existing owners are diluted pro-rata so total ownership stays at or below 100%.' }
    ]);
  }

  function reviewDistribution(venture) {
    requestReview('distributions', venture, { amount: Number(distributionAmount), idempotencyKey: key() }, [
      { label: 'Venture', value: venture.name },
      { label: 'Distribution', value: formatOrbs(distributionAmount) },
      { label: 'Recipients', value: 'Recorded owners, pro rata' },
      { label: 'Expected effect', value: 'Venture cash and eligible equity decrease; owners receive cash. This is not an operating expense.' }
    ]);
  }

  function reviewRestock(venture) {
    requestReview('restock', venture, { amount: Number(restockAmount), idempotencyKey: key() }, [
      { label: 'Venture', value: venture.name },
      { label: 'Inventory purchase', value: formatOrbs(restockAmount) },
      { label: 'Expected effect', value: 'Venture inventory increases and venture cash decreases.' }
    ]);
  }

  function reviewExpense(venture) {
    requestReview('expenses', venture, { amount: Number(expenseAmount), category: expenseCategory, memo: expenseMemo, idempotencyKey: key() }, [
      { label: 'Venture', value: venture.name },
      { label: 'Expense', value: `${expenseCategory}: ${formatOrbs(expenseAmount)}` },
      { label: 'Expected effect', value: 'Venture expense increases and venture cash decreases.' }
    ]);
  }
</script>

<section class="portal-page" aria-labelledby="market-heading">
  <div class="page-heading">
    <div class="page-heading-copy">
      <p class="page-kicker">Ventures · shared market</p>
      <h2 id="market-heading" tabindex="-1">Business</h2>
      <p class="page-subtitle">Create ventures, review ownership, and understand every financial consequence before posting.</p>
    </div>
    <span class="pill">Server-authorized</span>
  </div>

  {#if error}
    <p role="alert">{error}</p>
    <button type="button" onclick={loadVentures}>Try again</button>
  {/if}
  {#if notice}
    <p role="status">{notice}</p>
  {/if}
  {#if directoryError}
    <p role="alert">{directoryError}</p>
  {/if}

  {#if review}
    <TransactionReview
      title={`Review: ${review.kind} at ${review.venture.name}`}
      summary={review.summary}
      onConfirm={confirmReview}
      onCancel={cancelReview}
      {busy}
    />
  {/if}

  <h3>Venture directory</h3>
  {#if loading}
    <p role="status">Loading ventures…</p>
  {:else if ventures.length === 0}
    <p role="status">No ventures yet. Create the first one below.</p>
  {:else}
    <ul class="venture-list">
      {#each ventures as venture (venture.id)}
        <li>
          <article>
            <h4>{venture.name}</h4>
            <p>{venture.sector}, {venture.borough} · {venture.offer} · {venture.status}</p>
            <p>{formatOrbs(venture.price)}/unit</p>
            {#if venture.canViewPrivate}
              <p>Unit cost {formatOrbs(venture.unitCost)} · routine costs {formatOrbs(venture.operatingCosts)}</p>
              <dl class="venture-metrics">
                <dt>Cash</dt><dd>{formatOrbs(venture.cash)}</dd>
                <dt>Revenue</dt><dd>{formatOrbs(venture.revenue)}</dd>
                <dt>Expenses</dt><dd>{formatOrbs(venture.expenses)}</dd>
                <dt>Margin</dt><dd>{formatOrbs(venture.margin)}</dd>
                <dt>Contributed capital</dt><dd>{formatOrbs(venture.contributedCapital)}</dd>
              </dl>
              {#if venture.lowCash}<p role="status">Low cash: this venture has no available cash buffer.</p>{/if}
            {:else}
              <p>Reputation {venture.reputation}/100 · {venture.employeeCount} employees · capacity {venture.capacity}/day</p>
            {/if}
            <h5>Ownership</h5>
            <ul class="owner-list">
              {#each venture.owners as owner, index (index)}
                <li>{owner.alias}: {owner.share}%</li>
              {/each}
            </ul>
            {#if venture.pendingGrants && venture.pendingGrants.length > 0}
              <h5>Pending ownership requests</h5>
              <ul class="grant-list">
                {#each venture.pendingGrants as grant (grant.id)}
                  <li class="grant-item">
                    <p>
                      <strong>{grant.granteeAlias}</strong> requests
                      {formatOrbs(grant.amount)} for <strong>{grant.requestedShare}%</strong> ownership.
                      Consent: {grant.consentsReceived}/{grant.consentsRequired} owners.
                    </p>
                    <p class="grant-consequences">
                      If all owners accept: {grant.granteeAlias} pays {formatOrbs(grant.amount)},
                      receives {grant.requestedShare}% ownership, and existing owners are diluted
                      pro-rata so total ownership stays at or below 100%. No money moves before
                      unanimous consent.
                    </p>
                    {#if grant.canRespond}
                      <div class="grant-actions">
                        <button type="button" disabled={busy} onclick={() => respondToGrant(venture, grant, 'accept')}>
                          Accept
                        </button>
                        <button type="button" disabled={busy} onclick={() => respondToGrant(venture, grant, 'reject')}>
                          Reject
                        </button>
                      </div>
                    {:else if grant.currentMemberConsented}
                      <p class="aggregate-note">You have consented. Waiting for other owners.</p>
                    {:else}
                      <p class="aggregate-note">Waiting for current owners to consent.</p>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
            <button type="button" onclick={() => selectVenture(venture)}>View details and actions</button>
          </article>
        </li>
      {/each}
    </ul>
  {/if}

  {#if selectedVenture}
    <section aria-labelledby="venture-detail-heading" class="venture-detail">
      <h3 id="venture-detail-heading">{selectedVenture.name} details</h3>
      <p>{selectedVenture.offer} · {selectedVenture.sector} · {selectedVenture.borough}</p>
      {#if selectedVenture.canViewPrivate}
        <p>Inventory: {formatOrbs(selectedVenture.inventory)} · Contributed capital: {formatOrbs(selectedVenture.contributedCapital)}</p>
        <p>Revenue: {formatOrbs(selectedVenture.revenue)} · Expenses: {formatOrbs(selectedVenture.expenses)} · Margin: {formatOrbs(selectedVenture.margin)} · Cash: {formatOrbs(selectedVenture.cash)}</p>
        <p>Profit is not cash. A venture can be profitable and still run out of cash.</p>
      {:else}
        <p>Public profile: reputation {selectedVenture.reputation}/100 · {selectedVenture.employeeCount} employees · capacity {selectedVenture.capacity}/day.</p>
        <p>Detailed transactions and internal financial records are restricted to authorized personnel.</p>
      {/if}

      {#if selectedVenture.canViewPrivate && management}
        <section aria-labelledby="management-heading">
          <h4 id="management-heading">Management records</h4>
          <p>Reputation: {management.reputation.score}/100</p>
          <h5>Employees and wages</h5>
          {#if management.employees.length === 0}
            <p>No employees assigned.</p>
          {:else}
            <ul>
              {#each management.employees as employee (employee.employeeId)}
                <li>{employee.alias ?? employee.memberId} · {formatOrbs(employee.wage)}/day · {employee.active ? 'active' : 'inactive'}</li>
              {/each}
            </ul>
          {/if}
          <h5>Predefined investments</h5>
          {#if management.investments.length === 0}
            <p>No investment purchases yet.</p>
          {:else}
            <ul>
              {#each management.investments as investment (investment.investmentId)}
                <li>{investment.name} · {formatOrbs(investment.cost)} · +{investment.capacityDelta} capacity · +{investment.reputationDelta} reputation</li>
              {/each}
            </ul>
          {/if}
          <h5>Shortfalls and recovery</h5>
          {#if management.distress.length === 0}
            <p>No recorded shortfalls.</p>
          {:else}
            <ul>
              {#each management.distress as item (item.id)}
                <li>Day {item.day}: {item.operation} · {formatOrbs(item.amount)} · {item.status} · {item.memo}</li>
              {/each}
            </ul>
          {/if}
          <h5>Terms history</h5>
          {#if management.termChanges.length === 0}
            <p>No term changes yet.</p>
          {:else}
            <ul>
              {#each management.termChanges as change (change.id)}
                <li>{change.newOffer}: {formatOrbs(change.oldPrice)} → {formatOrbs(change.newPrice)}; unit cost {formatOrbs(change.oldUnitCost)} → {formatOrbs(change.newUnitCost)}</li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}

      <section aria-labelledby="quarterly-report-heading">
        <h4 id="quarterly-report-heading">Quarterly performance</h4>
        <label>Quarter <input bind:value={quarter} placeholder="2026-Q4" required /></label>
        <button type="button" disabled={reportBusy} onclick={() => loadReport(false)}>View public report</button>
        {#if selectedVenture.canViewPrivate}
          <button type="button" disabled={reportBusy} onclick={() => loadReport(true)}>Investigate private records</button>
        {/if}
        {#if report}
          <dl class="venture-metrics">
            <dt>Revenue</dt><dd>{formatOrbs(report.revenue)}</dd>
            <dt>Expenses</dt><dd>{formatOrbs(report.expenses)}</dd>
            <dt>Profit / loss</dt><dd>{formatOrbs(report.profitLoss)}</dd>
            <dt>Sales</dt><dd>{report.saleCount} ({report.unitsSold} units)</dd>
            <dt>Revenue growth</dt><dd>{formatOrbs(report.revenueGrowth)}</dd>
          </dl>
          {#if report.lines}
            <p>{report.lines.length} authorized ledger lines are available for investigation.</p>
            <ul>
              {#each report.lines.slice(0, 20) as line (line.entryId + line.accountId + line.description + line.debit + line.credit)}
                <li>{line.occurredAt} · {line.memo} · {line.accountCode}: debit {formatOrbs(line.debit)}, credit {formatOrbs(line.credit)}</li>
              {/each}
            </ul>
          {/if}
        {/if}
      </section>

      {#if selectedVenture.canViewPrivate}
        <section aria-labelledby="transfer-heading">
          <h4 id="transfer-heading">Ownership transfers</h4>
          {#if selectedVenture.canOperate && selectedVenture.status === 'active'}
            <form onsubmit={submitTransfer} oninput={finishOperation} onchange={finishOperation}>
              <label>Buyer
                <select bind:value={transferForm.buyerId} required>
                  <option value="">Choose a member</option>
                  {#each memberDirectory as member (member.id)}
                    {#if member.id !== identity.id}<option value={member.id}>{member.alias}</option>{/if}
                  {/each}
                </select>
              </label>
              <label>Share % <input type="number" min="1" max="100" step="1" bind:value={transferForm.transferredShare} required /></label>
              <label>Sale price (Orbs) <input type="number" min="0" step="0.01" bind:value={transferForm.amount} required /></label>
              <button type="submit" disabled={operationBusy}>Request transfer</button>
            </form>
          {/if}
          {#if transfers.length === 0}
            <p>No ownership transfers recorded.</p>
          {:else}
            <ul>
              {#each transfers as transfer (transfer.transferId)}
                <li>
                  {memberAlias(transfer.sellerId)} → {memberAlias(transfer.buyerId)}: {transfer.transferredShare}% for {formatOrbs(transfer.amount)} · {transfer.status}
                  {#if transfer.status === 'pending' && ['steward', 'teacher', 'admin'].includes(identity.role)}
                    <button type="button" disabled={operationBusy} onclick={() => reviewTransfer(transfer, 'approve')}>Approve</button>
                    <button type="button" disabled={operationBusy} onclick={() => reviewTransfer(transfer, 'reject')}>Reject</button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        <section aria-labelledby="closure-heading">
          <h4 id="closure-heading">Voluntary closure</h4>
          {#if closure}
            <p>
              Impact: {closure.impactLevel} · revenue {formatOrbs(closure.revenue)} · {closure.employeeCount} employees ·
              {#if closure.customerMeasurement === 'verified'}
                {closure.verifiedCustomerCount ?? closure.customerCount} verified customers
              {:else if closure.customerMeasurement === 'aggregate'}
                {closure.aggregateCustomerCount ?? 0} aggregate buyer identities; unique customers unavailable
              {:else}
                customer measurement unavailable or incomplete
              {/if}
              · status {closure.status}
            </p>
            {#if closure.unitsSold !== null && closure.salesTransactions !== null}
              <p>{closure.unitsSold} units sold across {closure.salesTransactions} sale transactions.</p>
            {/if}
            {#if closure.status === 'pending' && ['steward', 'teacher', 'admin'].includes(identity.role)}
              <button type="button" disabled={operationBusy} onclick={() => reviewClosure('approve')}>Approve closure</button>
              <button type="button" disabled={operationBusy} onclick={() => reviewClosure('reject')}>Reject closure</button>
            {/if}
          {:else if selectedVenture.canOperate && selectedVenture.status === 'active'}
            <p>Closure is blocked while obligations are open. High-impact businesses require leadership approval.</p>
            <button type="button" disabled={operationBusy} onclick={submitClosure}>Request voluntary closure</button>
          {/if}
        </section>
      {/if}

      {#if selectedVenture.canOperate}
        <div class="action-grid">
          <form onsubmit={submitTerms} oninput={finishOperation} onchange={finishOperation}>
            <h4>Update owner terms</h4>
            <label>Offer <input bind:value={termsForm.offer} required maxlength="120" /></label>
            <label>Price (Orbs) <input type="number" min="0.01" step="0.01" bind:value={termsForm.price} required /></label>
            <label>Unit cost (Orbs) <input type="number" min="0" step="0.01" bind:value={termsForm.unitCost} required /></label>
            <label>Routine costs/day (Orbs) <input type="number" min="0" step="0.01" bind:value={termsForm.operatingCosts} required /></label>
            <button type="submit" disabled={operationBusy}>Save terms</button>
          </form>
          <form onsubmit={submitEmployee} oninput={finishOperation} onchange={finishOperation}>
            <h4>Hire or change wage</h4>
            <label>Member
              <select bind:value={employeeMemberId} required>
                <option value="">Choose a member</option>
                {#each memberDirectory as member (member.id)}
                  <option value={member.id}>{member.alias}</option>
                {/each}
              </select>
            </label>
            <label>Wage/day (Orbs) <input type="number" min="0.01" step="0.01" bind:value={employeeWage} required /></label>
            <button type="submit" disabled={operationBusy}>Save employee</button>
          </form>
          {#if investmentOptions.length === 0}
            <p class="aggregate-note">No predefined investments are available for this business.</p>
          {:else}
            <form onsubmit={(event) => { event.preventDefault(); reviewInvestment(selectedVenture); }}>
              <h4>Predefined investment</h4>
              <label>Investment
                <select bind:value={investmentKey}>
                  {#each investmentOptions as option (option.key)}
                    <option value={option.key}>{option.name} — {formatOrbs(option.cost)}</option>
                  {/each}
                </select>
              </label>
              <button type="submit" disabled={operationBusy}>Review investment</button>
            </form>
          {/if}
        </div>
      {/if}

      {#if selectedVenture.status === 'active'}
        <div class="action-grid">
          <form onsubmit={(event) => { event.preventDefault(); reviewSale(selectedVenture); }}>
            <h4>Buy a unit</h4>
            <label>Quantity <input type="number" min="1" step="1" bind:value={saleQuantity} required /></label>
            <button type="submit">Review sale</button>
          </form>
          {#if !selectedVenture.currentMemberOwner}
            <form onsubmit={(event) => { event.preventDefault(); reviewGrantRequest(selectedVenture); }}>
              <h4>Request to join as co-owner</h4>
              <label>Contribution (Orbs) <input type="number" min="0.01" step="0.01" bind:value={grantAmount} required /></label>
              <label>Requested ownership % <input type="number" min="1" max="100" step="1" bind:value={requestedShare} required /></label>
              <button type="submit">Review join request</button>
              <p class="aggregate-note">
                This creates a pending request only. Current owners must all explicitly accept
                before any money moves or ownership changes.
              </p>
            </form>
          {:else}
            <p class="aggregate-note">You are a recorded owner of this venture.</p>
          {/if}
        </div>
      {/if}

      {#if selectedVenture.currentMemberOwner}
        <div class="action-grid">
          <form onsubmit={(event) => { event.preventDefault(); reviewDistribution(selectedVenture); }}>
            <h4>Distribute to owners</h4>
            <label>Amount <input type="number" min="0.01" step="0.01" bind:value={distributionAmount} required /></label>
            <button type="submit">Review distribution</button>
          </form>
          <form onsubmit={(event) => { event.preventDefault(); reviewRestock(selectedVenture); }}>
            <h4>Restock inventory</h4>
            <label>Amount <input type="number" min="0.01" step="0.01" bind:value={restockAmount} required /></label>
            <button type="submit">Review restock</button>
          </form>
          <form onsubmit={(event) => { event.preventDefault(); reviewExpense(selectedVenture); }}>
            <h4>Record operating expense</h4>
            <label>Category
              <select bind:value={expenseCategory}>
                <option value="operating">Operating</option>
                <option value="rent">Rent</option>
                <option value="tax">Tax</option>
                <option value="wages">Wages</option>
              </select>
            </label>
            <label>Amount <input type="number" min="0.01" step="0.01" bind:value={expenseAmount} required /></label>
            <label>Memo <input bind:value={expenseMemo} maxlength="500" /></label>
            <button type="submit">Review expense</button>
          </form>
        </div>
      {:else}
        <p class="aggregate-note">Only recorded owners can distribute, restock, or record venture expenses.</p>
      {/if}
      <button type="button" onclick={() => (selectedVentureId = null)}>Close details</button>
    </section>
  {/if}

  <h3>Create a venture</h3>
  <form onsubmit={submitVenture} class="create-form" oninput={resetVentureSubmitKey} onchange={resetVentureSubmitKey}>
    <label>Name <input bind:value={form.name} required maxlength="80" /></label>
    <label>
      Sector
      <select bind:value={form.sector}>
        <option value="food">Food</option>
        <option value="retail">Retail</option>
        <option value="professional-services">Professional services</option>
        <option value="media">Media</option>
        <option value="logistics">Logistics</option>
      </select>
    </label>
    <label>
      Borough
      <select bind:value={form.borough}>
        <option value="manhattan">Manhattan</option>
        <option value="brooklyn">Brooklyn</option>
        <option value="queens">Queens</option>
        <option value="bronx">Bronx</option>
        <option value="staten-island">Staten Island</option>
      </select>
    </label>
    <label>Offer <input bind:value={form.offer} required maxlength="120" /></label>
    <label>Price (Orbs) <input type="number" min="0.01" step="0.01" bind:value={form.price} required /></label>
    <label>Unit cost (Orbs) <input type="number" min="0" step="0.01" bind:value={form.unitCost} required /></label>
    <label>Operating costs (Orbs) <input type="number" min="0" step="0.01" bind:value={form.operatingCosts} required /></label>
    <button type="submit" disabled={ventureBusy}>{ventureBusy ? 'Submitting…' : 'Apply to own a business'}</button>
  </form>

  <section aria-labelledby="applications-heading">
    <h3 id="applications-heading">Business applications</h3>
    {#if applications.length === 0}
      <p>No business applications yet.</p>
    {:else}
      <ul>
        {#each applications as application (application.applicationId)}
          <li>
            <strong>{application.name}</strong> · {application.status} · {formatOrbs(application.price)}
            {#if application.status === 'pending'}
              <span>Awaiting leadership review.</span>
              {#if ['steward', 'teacher', 'admin'].includes(identity.role)}
                <button type="button" disabled={applicationBusy === application.applicationId} onclick={() => reviewApplication(application, 'approve')}>Approve</button>
                <button type="button" disabled={applicationBusy === application.applicationId} onclick={() => reviewApplication(application, 'reject')}>Reject</button>
              {/if}
            {:else if application.ventureId}
              <span>Venture approved.</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</section>
