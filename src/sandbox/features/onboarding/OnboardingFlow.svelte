<script>
  import { ONBOARDING_STAGES, nextOnboardingStage } from '../../domain/onboarding.js';

  let { onboarding, onStageComplete } = $props();

  const stageContent = {
    'alias-path': {
      title: 'Choose your alias and starting path',
      body: 'Pick an alias and a starting path (Earner, Operator, or Investor). You will preview expected income, costs, and first-day cash flow before anything is posted.'
    },
    'starting-allocation': {
      title: 'Receive your starting Orbs',
      body: 'Your starting Orbs arrive as a recorded Treasury transaction with a short explanation — never as an unexplained profile balance.'
    },
    'day-review': {
      title: 'Walk through a simulated day',
      body: 'Review where income came from, which costs were paid, and what the new balance means. Normal navigation unlocks when this step completes.'
    }
  };

  let nextStage = $derived(nextOnboardingStage(onboarding));
  let complete = $derived(nextStage === null);

  function completeStage(stage) {
    onStageComplete(stage);
  }
</script>

<section aria-labelledby="onboarding-heading">
  <h2 id="onboarding-heading">Welcome to the NYC Economy Sandbox</h2>
  <p>
    Three required steps unlock the sandbox. Your progress is shown below; normal navigation
    stays locked until all steps are complete.
  </p>

  <ol class="onboarding-stages">
    {#each ONBOARDING_STAGES as stage, index (stage)}
      {@const done = onboarding.completedStages.includes(stage)}
      <li class:done>
        <h3>{index + 1}. {stageContent[stage].title} {#if done}<span aria-label="completed">✓</span>{/if}</h3>
        <p>{stageContent[stage].body}</p>
        {#if !done && nextStage === stage}
          <button type="button" onclick={() => completeStage(stage)}>Complete this step</button>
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
  .onboarding-stages button {
    background: var(--sandbox-accent);
    color: var(--sandbox-accent-contrast);
    border: none;
    border-radius: 8px;
    padding: 0.5rem 1rem;
    font: inherit;
    cursor: pointer;
  }
</style>
