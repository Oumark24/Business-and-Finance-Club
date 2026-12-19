<script>
  let { identity } = $props();
</script>

<section aria-labelledby="overview-heading">
  <h2 id="overview-heading">Overview</h2>
  <p>
    Signed in as <strong>{identity.alias}</strong> ({identity.role}).
  </p>
  <div class="notice" role="note">
    <p>
      Ledger-backed balances, the Economy Pulse, and recent transactions arrive with the
      later implementation tasks. Every amount will trace to immutable double-entry
      journal lines; no balance is editable in the browser.
    </p>
  </div>
</section>
