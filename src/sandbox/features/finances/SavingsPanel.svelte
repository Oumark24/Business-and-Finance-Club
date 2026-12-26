<script>
  import { onMount } from 'svelte';
  import { formatOrbs, sandboxFetch } from '../../api-client.js';

  let { identity } = $props();
  let savings = $state(null);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let direction = $state('wallet_to_savings');
  let amount = $state(10);
  let goalName = $state('');
  let targetAmount = $state(100);
  let monthlyContribution = $state(10);
  let contributionAmount = $state(10);

  async function load() {
    loading = true;
    error = '';
    try {
      savings = await sandboxFetch('/api/sandbox/finances/savings', identity);
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
    }
  }

  async function moveFunds(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    try {
      await sandboxFetch('/api/sandbox/finances/savings/transfer', identity, {
        method: 'POST',
        body: { direction, amount: Number(amount), idempotencyKey: crypto.randomUUID() }
      });
      notice = 'Savings transfer posted.';
      await load();
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }

  async function createGoal(event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    try {
      await sandboxFetch('/api/sandbox/finances/savings/goals', identity, {
        method: 'POST',
        body: {
          name: goalName,
          targetAmount: Number(targetAmount),
          monthlyContribution: Number(monthlyContribution),
          idempotencyKey: crypto.randomUUID()
        }
      });
      goalName = '';
      notice = 'Savings goal created.';
      await load();
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }

  async function contribute(goal) {
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    try {
      await sandboxFetch(`/api/sandbox/finances/savings/goals/${encodeURIComponent(goal.goalId)}/contributions`, identity, {
        method: 'POST',
        body: { amount: Number(contributionAmount), idempotencyKey: crypto.randomUUID() }
      });
      notice = `Contribution posted to ${goal.name}.`;
      await load();
    } catch (cause) {
      error = cause.message;
    } finally {
      busy = false;
    }
  }

  onMount(load);
</script>

<section class="panel" aria-labelledby="savings-heading">
  <h3 id="savings-heading">Savings & goals</h3>
  {#if loading}
    <p role="status">Loading savings…</p>
  {:else if error && !savings}
    <p class="auth-error" role="alert">{error}</p>
    <button type="button" onclick={load}>Try again</button>
  {:else if savings}
    <dl class="snapshot-grid">
      <dt>General savings</dt><dd>{formatOrbs(savings.savingsBalance)}</dd>
      <dt>Total saved including goals</dt><dd>{formatOrbs(savings.totalSaved)}</dd>
      <dt>Interest APR</dt><dd>{savings.aprBps / 100}%</dd>
      <dt>Next interest day</dt><dd>{savings.nextInterestDay}</dd>
    </dl>
    <form onsubmit={moveFunds}>
      <label>Transfer
        <select bind:value={direction}>
          <option value="wallet_to_savings">Checking → savings</option>
          <option value="savings_to_wallet">Savings → checking</option>
        </select>
      </label>
      <label>Amount (Orbs) <input type="number" min="0.01" step="0.01" bind:value={amount} required /></label>
      <button type="submit" disabled={busy}>Move funds</button>
    </form>

    <h4>Create a goal</h4>
    <form onsubmit={createGoal}>
      <label>Goal name <input type="text" maxlength="80" bind:value={goalName} required /></label>
      <label>Target (Orbs) <input type="number" min="0.01" step="0.01" bind:value={targetAmount} required /></label>
      <label>Monthly contribution (Orbs) <input type="number" min="0.01" step="0.01" bind:value={monthlyContribution} required /></label>
      <button type="submit" disabled={busy}>Create goal</button>
    </form>

    {#if savings.goals.length > 0}
      <h4>Your goals</h4>
      <label>Contribution amount (Orbs) <input type="number" min="0.01" step="0.01" bind:value={contributionAmount} /></label>
      <ul>
        {#each savings.goals as goal (goal.goalId)}
          <li>
            <strong>{goal.name}</strong> · {formatOrbs(goal.savedAmount)} of {formatOrbs(goal.targetAmount)}
            <span>{goal.plan.months} months remaining at {formatOrbs(goal.monthlyContribution)}/month</span>
            <button type="button" disabled={busy} onclick={() => contribute(goal)}>Contribute</button>
          </li>
        {/each}
      </ul>
    {:else}
      <p>No savings goals yet.</p>
    {/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if error}<p class="auth-error" role="alert">{error}</p>{/if}
  {/if}
</section>
