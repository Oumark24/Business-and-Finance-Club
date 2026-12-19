<script>
  // Explicit review screen shown before any sale, investment, or distribution
  // is posted. Nothing is sent until the member confirms.
  let { title, summary = [], onConfirm, onCancel, busy = false } = $props();
</script>

<section class="transaction-review" aria-labelledby="review-title">
  <h3 id="review-title">{title}</h3>
  <dl>
    {#each summary as item (item.label)}
      <dt>{item.label}</dt>
      <dd class="amount">{item.value}</dd>
    {/each}
  </dl>
  <p class="review-note">Posting records immutable ledger entries. This cannot be undone except by a reversal.</p>
  <div class="review-actions">
    <button type="button" onclick={onConfirm} disabled={busy}>
      {busy ? 'Posting…' : 'Confirm &amp; post'}
    </button>
    <button type="button" onclick={onCancel} disabled={busy}>Cancel</button>
  </div>
</section>

<style>
  .transaction-review {
    border: 1px solid var(--sandbox-accent);
    border-radius: var(--sandbox-radius);
    padding: 1rem;
    margin: 1rem 0;
    background: var(--sandbox-surface);
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1rem;
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .amount {
    font-variant-numeric: tabular-nums;
  }
  .review-note {
    color: var(--sandbox-muted);
    font-size: 0.85rem;
  }
  .review-actions {
    display: flex;
    gap: 0.5rem;
  }
  .review-actions button {
    border-radius: 8px;
    padding: 0.5rem 1rem;
    font: inherit;
    cursor: pointer;
  }
  .review-actions button:first-child {
    background: var(--sandbox-accent);
    color: var(--sandbox-accent-contrast);
    border: none;
  }
  .review-actions button:last-child {
    background: var(--sandbox-raised);
    color: var(--sandbox-text);
    border: 1px solid var(--sandbox-muted);
  }
</style>
