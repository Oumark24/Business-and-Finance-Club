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
      <dt>Reason / rule</dt><dd>{transaction.memo || transaction.description || '—'}</dd>
      <dt>Timestamp (America/New_York)</dt><dd>{newYorkDate(transaction.occurredAt)}</dd>
      <dt>Category</dt><dd>{transaction.category ?? '—'}</dd>
      <dt>Related venture</dt><dd>{transaction.ventureId ?? '—'}</dd>
    </dl>
    <h4>Journal lines</h4>
    <table>
      <thead>
        <tr><th scope="col">Account</th><th scope="col">Debit</th><th scope="col">Credit</th></tr>
      </thead>
      <tbody>
        {#each transaction.lines as line (line.accountId + line.debit + line.credit)}
          <tr>
            <td>{line.accountId}</td>
            <td class="amount">{line.debit > 0 ? formatOrbs(line.debit) : '—'}</td>
            <td class="amount">{line.credit > 0 ? formatOrbs(line.credit) : '—'}</td>
          </tr>
        {/each}
      </tbody>
    </table>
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
  }
  td.amount,
  th:nth-child(2),
  th:nth-child(3) {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
