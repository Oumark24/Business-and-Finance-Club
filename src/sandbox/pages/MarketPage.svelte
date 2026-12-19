<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../api-client.js';
  import { validateVenture } from '../domain/ventures.js';
  import TransactionReview from '../components/TransactionReview.svelte';

  let { identity } = $props();

  let loading = $state(true);
  let error = $state(null);
  let ventures = $state([]);
  let review = $state(null);
  let busy = $state(false);

  let form = $state({ name: '', sector: 'food', borough: 'queens', offer: '', price: 50, unitCost: 20 });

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

  async function confirmReview() {
    if (!review) return;
    busy = true;
    error = null;
    try {
      const { kind, venture, payload } = review;
      await sandboxFetch(`/api/sandbox/ventures/${venture.id}/${kind}`, identity, {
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
      const model = validateVenture({
        name: form.name,
        sector: form.sector,
        borough: form.borough,
        offer: form.offer,
        price: Number(form.price),
        unitCost: Number(form.unitCost),
        status: 'active',
        ownership: [{ memberId: identity.id, share: 100 }]
      });
      await sandboxFetch('/api/sandbox/ventures', identity, {
        method: 'POST',
        body: model
      });
      form = { name: '', sector: 'food', borough: 'queens', offer: '', price: 50, unitCost: 20 };
      await loadVentures();
    } catch (cause) {
      error = cause.message;
    }
  }
</script>

<section aria-labelledby="market-heading">
  <h2 id="market-heading">Market</h2>

  {#if error}
    <p role="alert">{error}</p>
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
    <ul>
      {#each ventures as venture (venture.id)}
        <li>
          <strong>{venture.name}</strong> — {venture.sector}, {venture.borough} ·
          {formatOrbs(venture.price)}/unit · {venture.status}
          <div>
            <button
              type="button"
              onclick={() =>
                requestReview(
                  'sales',
                  venture,
                  { quantity: 1, idempotencyKey: crypto.randomUUID() },
                  [
                    { label: 'Quantity', value: '1' },
                    { label: 'Total', value: formatOrbs(venture.price) }
                  ]
                )}
            >
              Buy 1 unit
            </button>
            <button
              type="button"
              onclick={() =>
                requestReview(
                  'equity',
                  venture,
                  { amount: 100, ownershipShare: 10, idempotencyKey: crypto.randomUUID() },
                  [
                    { label: 'Contribution', value: formatOrbs(100) },
                    { label: 'Ownership share', value: '10%' }
                  ]
                )}
            >
              Invest 100 Orbs
            </button>
            <button
              type="button"
              onclick={() =>
                requestReview(
                  'distributions',
                  venture,
                  { amount: 100, idempotencyKey: crypto.randomUUID() },
                  [
                    { label: 'Distribution', value: formatOrbs(100) },
                    { label: 'Split', value: 'Pro rata by ownership' }
                  ]
                )}
            >
              Request distribution
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <h3>Create a venture</h3>
  <form onsubmit={submitVenture}>
    <label>Name <input bind:value={form.name} required maxlength="80" /></label>
    <label>
      Sector
      <select bind:value={form.sector}>
        <option value="food">food</option>
        <option value="retail">retail</option>
        <option value="professional-services">professional services</option>
        <option value="media">media</option>
        <option value="logistics">logistics</option>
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
    <label>Price (Orbs) <input type="number" min="1" bind:value={form.price} required /></label>
    <label>Unit cost (Orbs) <input type="number" min="0" bind:value={form.unitCost} /></label>
    <button type="submit">Create venture</button>
  </form>
</section>

<style>
  ul {
    list-style: none;
    padding: 0;
  }
  li {
    border: 1px solid var(--sandbox-raised);
    border-radius: var(--sandbox-radius);
    padding: 0.75rem;
    margin-bottom: 0.75rem;
  }
  li div {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.5rem;
    flex-wrap: wrap;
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
  form {
    display: grid;
    gap: 0.5rem;
    max-width: 24rem;
  }
  form label {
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
  }
</style>
