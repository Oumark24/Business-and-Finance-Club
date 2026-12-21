<script>
  // Explicit review screen shown before any sale, investment, or distribution
  // is posted. Nothing is sent until the member confirms.
  let { title, summary = [], onConfirm, onCancel, busy = false } = $props();

  // The review renders above the form that triggered it in DOM order, so
  // keyboard and screen-reader focus must be moved to it explicitly when it
  // opens; otherwise tabbing forward from the trigger never reaches it.
  function focusOnAttach(element) {
    element.focus();
  }

  function confirm() {
    if (busy) return;
    onConfirm?.();
  }
</script>

<section class="transaction-review panel" aria-labelledby="review-title" tabindex="-1" {@attach focusOnAttach}>
  <h3 id="review-title">{title}</h3>
  <dl class="statement-grid">
    {#each summary as item (item.label)}
      <dt>{item.label}</dt>
      <dd class="amount">{item.value}</dd>
    {/each}
  </dl>
  <p class="review-note">Posting records immutable ledger entries. This cannot be undone except by a reversal.</p>
  <div class="review-actions">
    <button type="button" class="btn-primary" onclick={confirm} aria-disabled={busy}>
      {busy ? 'Posting…' : 'Confirm & post'}
    </button>
    <button type="button" onclick={onCancel} disabled={busy}>Cancel</button>
  </div>
</section>
