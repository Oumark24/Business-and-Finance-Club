<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';
  import TransactionReview from '../components/TransactionReview.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let ventures = $state([]);
  let review = $state(null);
  let busy = $state(false);
  let selectedVentureId = $state(null);
  let saleQuantity = $state(1);
  let equityAmount = $state(100);
  let ownershipShare = $state(10);
  let distributionAmount = $state(100);
  let restockAmount = $state(100);
  let expenseAmount = $state(25);
  let expenseCategory = $state('operating');
  let expenseMemo = $state('');
  let form = $state({ name: '', sector: 'food', borough: 'queens', offer: '', price: 50, unitCost: 20, operatingCosts: 0 });

  let selectedVenture = $derived(ventures.find((venture) => venture.id === selectedVentureId) ?? null);

  async function loadVentures() {
    loading = true;
    error = null;
    try {
      const body = await sandboxFetch('/api/sandbox/ventures', identity);
      ventures = body.ventures;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  onMount(loadVentures);

  function requestReview(kind, venture, payload, summary) {
    review = { kind, venture, payload, summary };
  }

  function key() {
    return crypto.randomUUID();
  }

  async function confirmReview() {
    if (!review) return;
    busy = true;
    error = null;
    try {
      const { kind, venture, payload } = review;
      await sandboxFetch(`/api/sandbox/ventures/${encodeURIComponent(venture.id)}/${kind}`, identity, {
        method: 'POST',
        body: payload
      });
      review = null;
      await loadVentures();
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }

  async function submitVenture(event) {
    event.preventDefault();
    error = null;
    try {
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
          status: 'active'
        }
      });
      form = { name: '', sector: 'food', borough: 'queens', offer: '', price: 50, unitCost: 20, operatingCosts: 0 };
      await loadVentures();
    } catch (cause) {
      error = cause.message;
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

  function reviewEquity(venture) {
    requestReview('equity', venture, { amount: Number(equityAmount), ownershipShare: Number(ownershipShare), idempotencyKey: key() }, [
      { label: 'Investor', value: identity.alias },
      { label: 'Venture', value: venture.name },
      { label: 'Contribution', value: formatOrbs(equityAmount) },
      { label: 'Ownership share', value: `${ownershipShare}%` },
      { label: 'Expected effect', value: 'Investment asset increases; venture cash and contributed capital increase. This is not revenue.' }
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

<section aria-labelledby="market-heading">
  <h2 id="market-heading">Market</h2>

  {#if error}
    <p role="alert">{error}</p>
    <button type="button" onclick={loadVentures}>Try again</button>
  {/if}

  {#if review}
    <TransactionReview
      title={`Review: ${review.kind} at ${review.venture.name}`}
      summary={review.summary}
      onConfirm={confirmReview}
      onCancel={() => (review = null)}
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
            <p>{formatOrbs(venture.price)}/unit · unit cost {formatOrbs(venture.unitCost)}</p>
            <dl class="venture-metrics">
              <dt>Cash</dt><dd>{formatOrbs(venture.cash)}</dd>
              <dt>Revenue</dt><dd>{formatOrbs(venture.revenue)}</dd>
              <dt>Expenses</dt><dd>{formatOrbs(venture.expenses)}</dd>
              <dt>Margin</dt><dd>{formatOrbs(venture.margin)}</dd>
              <dt>Contributed capital</dt><dd>{formatOrbs(venture.contributedCapital)}</dd>
            </dl>
            {#if venture.lowCash}<p role="status">Low cash: this venture has no available cash buffer.</p>{/if}
            <h5>Ownership</h5>
            <ul class="owner-list">
              {#each venture.owners as owner (owner.alias)}
                <li>{owner.alias}: {owner.share}%</li>
              {/each}
            </ul>
            <button type="button" onclick={() => (selectedVentureId = venture.id)}>View details and actions</button>
          </article>
        </li>
      {/each}
    </ul>
  {/if}

  {#if selectedVenture}
    <section aria-labelledby="venture-detail-heading" class="venture-detail">
      <h3 id="venture-detail-heading">{selectedVenture.name} details</h3>
      <p>{selectedVenture.offer} · {selectedVenture.sector} · {selectedVenture.borough}</p>
      <p>Inventory: {formatOrbs(selectedVenture.inventory)} · Contributed capital: {formatOrbs(selectedVenture.contributedCapital)}</p>
      <p>Revenue: {formatOrbs(selectedVenture.revenue)} · Expenses: {formatOrbs(selectedVenture.expenses)} · Margin: {formatOrbs(selectedVenture.margin)} · Cash: {formatOrbs(selectedVenture.cash)}</p>
      <p>Profit is not cash. A venture can be profitable and still run out of cash.</p>

      {#if selectedVenture.status === 'active'}
        <div class="action-grid">
          <form onsubmit={(event) => { event.preventDefault(); reviewSale(selectedVenture); }}>
            <h4>Buy a unit</h4>
            <label>Quantity <input type="number" min="1" step="1" bind:value={saleQuantity} required /></label>
            <button type="submit">Review sale</button>
          </form>
          <form onsubmit={(event) => { event.preventDefault(); reviewEquity(selectedVenture); }}>
            <h4>Invest capital</h4>
            <label>Amount <input type="number" min="1" step="1" bind:value={equityAmount} required /></label>
            <label>Ownership share <input type="number" min="1" max="100" step="1" bind:value={ownershipShare} required /></label>
            <button type="submit">Review investment</button>
          </form>
        </div>
      {/if}

      {#if selectedVenture.currentMemberOwner}
        <div class="action-grid">
          <form onsubmit={(event) => { event.preventDefault(); reviewDistribution(selectedVenture); }}>
            <h4>Distribute to owners</h4>
            <label>Amount <input type="number" min="1" step="1" bind:value={distributionAmount} required /></label>
            <button type="submit">Review distribution</button>
          </form>
          <form onsubmit={(event) => { event.preventDefault(); reviewRestock(selectedVenture); }}>
            <h4>Restock inventory</h4>
            <label>Amount <input type="number" min="1" step="1" bind:value={restockAmount} required /></label>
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
            <label>Amount <input type="number" min="1" step="1" bind:value={expenseAmount} required /></label>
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
  <form onsubmit={submitVenture} class="create-form">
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
    <label>Price (Orbs) <input type="number" min="1" step="1" bind:value={form.price} required /></label>
    <label>Unit cost (Orbs) <input type="number" min="0" step="1" bind:value={form.unitCost} required /></label>
    <label>Operating costs (Orbs) <input type="number" min="0" step="1" bind:value={form.operatingCosts} required /></label>
    <button type="submit">Create venture</button>
  </form>
</section>

<style>
  .venture-list,
  .owner-list {
    list-style: none;
    padding: 0;
  }
  .venture-list > li {
    border: 1px solid var(--sandbox-raised);
    border-radius: var(--sandbox-radius);
    padding: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .venture-metrics {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 1rem;
  }
  .venture-metrics dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .venture-detail {
    border: 1px solid var(--sandbox-muted);
    border-radius: var(--sandbox-radius);
    padding: 1rem;
    margin-block: 1rem;
  }
  .action-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.75rem;
  }
  .action-grid form,
  .create-form {
    display: grid;
    gap: 0.5rem;
    align-content: start;
  }
  label {
    display: grid;
    gap: 0.25rem;
  }
  input,
  select {
    background: var(--sandbox-raised);
    color: var(--sandbox-text);
    border: 1px solid var(--sandbox-muted);
    border-radius: 8px;
    padding: 0.35rem 0.5rem;
    font: inherit;
    max-width: 100%;
  }
  button {
    background: var(--sandbox-raised);
    color: var(--sandbox-text);
    border: 1px solid var(--sandbox-muted);
    border-radius: 8px;
    padding: 0.4rem 0.8rem;
    font: inherit;
    cursor: pointer;
  }
  .create-form {
    max-width: 28rem;
  }
  .aggregate-note {
    color: var(--sandbox-muted);
  }
</style>
