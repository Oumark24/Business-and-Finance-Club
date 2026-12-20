<script>
  import { formatOrbs } from '../../api-client.js';

  let { statements } = $props();

  const tabs = [
    { id: 'income', label: 'Income Statement' },
    { id: 'cashflow', label: 'Cash Flow' },
    { id: 'balance', label: 'Balance Sheet' }
  ];
  let activeTab = $state('income');

  function tabKeydown(event, index) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    activeTab = tabs[next].id;
    document.getElementById(`tab-${activeTab}`)?.focus();
  }
</script>

<div class="statement-tabs">
  <div role="tablist" aria-label="Financial statements">
    {#each tabs as tab, index (tab.id)}
      <button
        type="button"
        role="tab"
        id="tab-{tab.id}"
        aria-selected={activeTab === tab.id}
        aria-controls="panel-{tab.id}"
        tabindex={activeTab === tab.id ? 0 : -1}
        onkeydown={(event) => tabKeydown(event, index)}
        onclick={() => (activeTab = tab.id)}
      >
        {tab.label}
      </button>
    {/each}
  </div>

  {#if activeTab === 'income'}
    <div role="tabpanel" id="panel-income" aria-labelledby="tab-income">
      <h3>Income Statement</h3>
      <dl class="statement-grid">
        <dt>Revenue</dt><dd class="amount">{formatOrbs(statements.incomeStatement.revenue)}</dd>
        <dt>Investment distribution income</dt><dd class="amount">{formatOrbs(statements.incomeStatement.investmentIncome ?? 0)}</dd>
        <dt>Cost of goods sold</dt><dd class="amount">{formatOrbs(-statements.incomeStatement.cogs)}</dd>
        <dt>Operating expenses</dt><dd class="amount">{formatOrbs(-statements.incomeStatement.operatingExpenses)}</dd>
        <dt>Taxes</dt><dd class="amount">{formatOrbs(-statements.incomeStatement.taxes)}</dd>
        <dt>Net income</dt><dd class="amount">{formatOrbs(statements.incomeStatement.netIncome)}</dd>
      </dl>
      <p class="statement-note">Profit is not cash. A profitable period can still lack cash to pay bills.</p>
    </div>
  {:else if activeTab === 'cashflow'}
    <div role="tabpanel" id="panel-cashflow" aria-labelledby="tab-cashflow">
      <h3>Cash Flow</h3>
      <dl class="statement-grid">
        <dt>Operating activities</dt><dd class="amount">{formatOrbs(statements.cashFlow.operating)}</dd>
        <dt>Investing activities</dt><dd class="amount">{formatOrbs(statements.cashFlow.investing)}</dd>
        <dt>Financing activities</dt><dd class="amount">{formatOrbs(statements.cashFlow.financing)}</dd>
        <dt>Total receipts</dt><dd class="amount">{formatOrbs(statements.cashFlow.receipts)}</dd>
        <dt>Total payments</dt><dd class="amount">{formatOrbs(-statements.cashFlow.payments)}</dd>
        <dt>Net change in cash</dt><dd class="amount">{formatOrbs(statements.cashFlow.netChange)}</dd>
      </dl>
      <p class="statement-note">Actual receipts and payments only; investment is not revenue and debt is not income.</p>
    </div>
  {:else}
    <div role="tabpanel" id="panel-balance" aria-labelledby="tab-balance">
      <h3>Balance Sheet</h3>
      <dl class="statement-grid">
        <dt>Assets</dt><dd class="amount">{formatOrbs(statements.balanceSheet.assets)}</dd>
        <dt>Liabilities</dt><dd class="amount">{formatOrbs(statements.balanceSheet.liabilities)}</dd>
        <dt>Equity (contributed)</dt><dd class="amount">{formatOrbs(statements.balanceSheet.equity)}</dd>
        <dt>Retained earnings</dt><dd class="amount">{formatOrbs(statements.balanceSheet.retainedEarnings)}</dd>
        <dt>Liabilities + equity</dt><dd class="amount">{formatOrbs(statements.balanceSheet.totalLiabilitiesAndEquity)}</dd>
      </dl>
      <p class="statement-note">
        {#if statements.balanceSheet.reconciles}
          ✓ Assets equal liabilities plus equity.
        {:else}
          ⚠ Balance sheet does not reconcile — contact a steward.
        {/if}
      </p>
    </div>
  {/if}
</div>

<style>
  .statement-tabs [role='tablist'] {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }
  .statement-tabs [role='tab'] {
    background: var(--sandbox-raised);
    color: var(--sandbox-text);
    border: 1px solid var(--sandbox-muted);
    border-radius: 8px;
    padding: 0.4rem 0.8rem;
    font: inherit;
    cursor: pointer;
  }
  .statement-tabs [role='tab'][aria-selected='true'] {
    background: var(--sandbox-accent);
    color: var(--sandbox-accent-contrast);
  }
  .statement-grid {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1rem;
  }
  .statement-grid dd {
    margin: 0;
    text-align: right;
  }
  .statement-note {
    color: var(--sandbox-muted);
    font-size: 0.85rem;
  }
</style>
