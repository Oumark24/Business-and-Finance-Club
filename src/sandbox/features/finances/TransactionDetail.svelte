<script>
  import { formatOrbs } from '../../api-client.js';

  let { transaction } = $props();

  function newYorkDate(iso) {
    return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York' });
  }
</script>

{#if transaction}
  <section aria-labelledby="transaction-detail-heading">
    <h3 id="transaction-detail-heading">Transaction detail</h3>
    <dl class="statement-grid">
      <dt>Entry</dt><dd>{transaction.entryId}</dd>
      <dt>Amount</dt><dd class="amount">{formatOrbs(transaction.amount ?? 0)}</dd>
      <dt>Sender</dt><dd>{transaction.sender ?? '—'}</dd>
      <dt>Recipient</dt><dd>{transaction.recipient ?? '—'}</dd>
      <dt>Reason / rule</dt><dd>{transaction.memo || transaction.description || '—'}</dd>
      <dt>Category</dt><dd>{transaction.category ?? '—'}</dd>
      <dt>Timestamp (America/New_York)</dt><dd>{newYorkDate(transaction.occurredAt)}</dd>
      <dt>Related venture</dt><dd>{transaction.relatedVentureId ?? '—'}</dd>
    </dl>
    <h4>Journal lines</h4>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th scope="col">Account</th><th scope="col">Description</th><th scope="col">Debit</th><th scope="col">Credit</th></tr>
        </thead>
        <tbody>
          {#each transaction.lines as line, index (index)}
            <tr>
              <td>{line.accountId}</td>
              <td>{line.description || '—'}</td>
              <td class="amount">{line.debit > 0 ? formatOrbs(line.debit) : '—'}</td>
              <td class="amount">{line.credit > 0 ? formatOrbs(line.credit) : '—'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{:else}
  <p role="status">Select a transaction to see its journal lines.</p>
{/if}

<style>
  .statement-grid {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1rem;
  }
  .statement-grid dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .table-wrap {
    max-width: 100%;
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    text-align: left;
    padding: 0.25rem 0.5rem;
    border-bottom: 1px solid var(--sandbox-raised);
    overflow-wrap: anywhere;
  }
  td.amount,
  th:nth-child(3),
  th:nth-child(4) {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
