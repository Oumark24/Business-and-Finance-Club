<script>
  import { tick } from 'svelte';
  import { ONBOARDING_STAGES, nextOnboardingStage } from '../../domain/onboarding.js';
  import { formatOrbs } from '../../api-client.js';

  let { onboarding, identity, onStageComplete } = $props();

  const stageContent = {
    'alias-path': {
      title: 'Choose your alias and starting path',
      body: 'Pick an alias and a starting path. You will preview expected income, costs, and first-day cash flow before anything is posted.'
    },
    'starting-allocation': {
      title: 'Receive your starting Orbs',
      body: 'Your starting Orbs arrive as a recorded Treasury transaction with a short explanation — never as an unexplained profile balance.'
    },
    'day-review': {
      title: 'Walk through a simulated day',
      body: 'Review where income came from, which costs were paid, and what the resulting balance means. Normal navigation unlocks when this step completes.'
    }
  };

  // Derived values are writable in Svelte 5, so the form can edit a local
  // draft while continuing to track the saved onboarding props.
  let alias = $derived(onboarding.alias ?? identity.alias ?? '');
  let path = $derived(onboarding.path ?? 'earner');
  let busy = $state(false);
  let error = $state(null);
  let nextStage = $derived(nextOnboardingStage(onboarding));
  let complete = $derived(nextStage === null);
  let completed = $derived(onboarding.completedStages ?? []);

  async function runStage(stage, payload = {}) {
    if (busy) return;
    busy = true;
    error = null;
    try {
      await onStageComplete(stage, payload);
      // Stage controls are replaced when a step completes; return focus to
      // the flow heading so keyboard focus is not dropped on the body.
      await tick();
      document.getElementById('onboarding-heading')?.focus();
    } catch (cause) {
      error = cause.message ?? 'Could not complete this step.';
    } finally {
      busy = false;
    }
  }

  async function submitAliasPath(event) {
    event.preventDefault();
    await runStage('alias-path', { alias, path });
  }
</script>

<section aria-labelledby="onboarding-heading">
  <h2 id="onboarding-heading" tabindex="-1">Welcome to the NYC Economy Sandbox</h2>
  <p>
    Three required steps unlock the sandbox. Your progress is saved to your club account;
    normal navigation stays locked until all steps are complete.
  </p>

  {#if error || onboarding.loadError}
    <p role="alert">{error ?? onboarding.loadError}</p>
  {/if}

  <ol class="onboarding-stages">
    {#each ONBOARDING_STAGES as stage, index (stage)}
      {@const done = completed.includes(stage)}
      <li class={done ? 'done' : ''}>
        <h3>
          {index + 1}. {stageContent[stage].title}
          {#if done}<span aria-label="completed">✓</span>{/if}
        </h3>
        <p>{stageContent[stage].body}</p>

        {#if stage === 'alias-path' && !done}
          <form onsubmit={submitAliasPath} class="path-form">
            <label>
              Alias
              <input bind:value={alias} required maxlength="40" autocomplete="nickname" />
            </label>
            <label>
              Starting path
              <select bind:value={path}>
                <option value="earner">Earner / Service Worker</option>
                <option value="operator">Operator / Entrepreneur</option>
                <option value="investor">Capital Builder / Investor</option>
              </select>
            </label>
            <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save path and preview'}</button>
          </form>
        {:else if stage === 'alias-path' && done}
          <p>Saved path: <strong>{onboarding.path}</strong></p>
        {/if}

        {#if stage === 'alias-path' && onboarding.preview}
          <div class="preview" aria-label="Starting path preview">
            <h4>First-day preview</h4>
            <p>Starting allocation: {formatOrbs(onboarding.preview.startingCash)}</p>
            <p>Expected income: {formatOrbs(onboarding.preview.expectedIncome)}</p>
            <p>Expected costs: {formatOrbs(onboarding.preview.expectedCosts)}</p>
            <p>Projected first-day cash flow: {formatOrbs(onboarding.preview.projectedFirstDayCashFlow)}</p>
          </div>
        {/if}

        {#if stage === 'starting-allocation' && !done && completed.includes('alias-path')}
          <p>The configured allocation is {formatOrbs(onboarding.preview?.startingCash ?? 0)}.</p>
          <button type="button" disabled={busy} onclick={() => runStage('starting-allocation')}>
            {busy ? 'Posting allocation…' : 'Receive starting Orbs'}
          </button>
        {:else if stage === 'starting-allocation' && done}
          <p role="status">Recorded Treasury allocation: {onboarding.startingAllocationEntryId}</p>
        {/if}

        {#if stage === 'day-review' && !done && completed.includes('starting-allocation')}
          <button type="button" disabled={busy} onclick={() => runStage('day-review')}>
            {busy ? 'Building review…' : 'Complete guided day review'}
          </button>
        {:else if stage === 'day-review' && onboarding.dayReview}
          <div class="review-snapshot">
            <h4>Saved day review</h4>
            <p>Available cash: {formatOrbs(onboarding.dayReview.availableCash)}</p>
            {#if onboarding.dayReview.statements}
              <p>Net income: {formatOrbs(onboarding.dayReview.statements.incomeStatement.netIncome)}</p>
              <p>Balance sheet reconciles: {onboarding.dayReview.statements.balanceSheet.reconciles ? 'yes' : 'no'}</p>
            {:else}
              <p role="alert">Statement totals are unavailable because an entry has an ambiguous cash-flow classification. The saved cash review is still preserved.</p>
            {/if}
            <p>Captured {new Date(onboarding.dayReview.capturedAt).toLocaleString('en-US', { timeZone: 'America/New_York' })}</p>
          </div>
        {/if}
      </li>
    {/each}
  </ol>

  {#if complete}
    <p role="status">Onboarding complete — all sandbox destinations are now unlocked.</p>
  {:else}
    <p role="status">Next step: {stageContent[nextStage].title}</p>
  {/if}
</section>

<style>
  .onboarding-stages {
    padding-left: 1.25rem;
  }
  .onboarding-stages li {
    margin-bottom: 1rem;
  }
  .onboarding-stages li.done h3 {
    color: var(--sandbox-muted);
  }
  .path-form,
  .preview,
  .review-snapshot {
    display: grid;
    gap: 0.5rem;
    max-width: 32rem;
    margin-block: 0.75rem;
  }
  .path-form label {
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
  button {
    background: var(--sandbox-accent);
    color: var(--sandbox-accent-contrast);
    border: none;
    border-radius: 8px;
    padding: 0.5rem 1rem;
    font: inherit;
    cursor: pointer;
    max-width: 18rem;
  }
  button:disabled {
    cursor: wait;
    opacity: 0.7;
  }
  .preview,
  .review-snapshot {
    border: 1px solid var(--sandbox-raised);
    border-radius: var(--sandbox-radius);
    padding: 0.75rem;
  }
</style>
