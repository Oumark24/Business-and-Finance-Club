<script>
  import { canAccessSandbox, resolveSandboxRoute } from './domain/onboarding.js';
  import OnboardingFlow from './features/onboarding/OnboardingFlow.svelte';
  import EconomyPage from './pages/EconomyPage.svelte';
  import FinancesPage from './pages/FinancesPage.svelte';
  import MarketPage from './pages/MarketPage.svelte';
  import OverviewPage from './pages/OverviewPage.svelte';
  import ResearchPage from './pages/ResearchPage.svelte';
  import StewardRoomPage from './pages/StewardRoomPage.svelte';

  // Synthetic local test identities only. This selector exists solely in the
  // development runtime (import.meta.env.DEV) and is never rendered in a
  // production build; it does not grant any production permission.
  const syntheticIdentities = [
    { id: 'test-member-ada', alias: 'Ada (test)', role: 'member', synthetic: true },
    { id: 'test-member-grace', alias: 'Grace (test)', role: 'member', synthetic: true },
    { id: 'test-steward-line', alias: 'Line (test steward)', role: 'steward', synthetic: true }
  ];

  const destinations = [
    { id: 'overview', label: 'Overview', implemented: true },
    { id: 'finances', label: 'My Finances', implemented: true },
    { id: 'market', label: 'Market', implemented: true },
    { id: 'economy', label: 'Economy', implemented: true },
    { id: 'research', label: 'Research', implemented: true }
  ];

  let activeIdentityId = $state(syntheticIdentities[0].id);
  let activeIdentity = $derived(
    syntheticIdentities.find((identity) => identity.id === activeIdentityId) ?? syntheticIdentities[0]
  );
  const isDev = import.meta.env.DEV;

  // Onboarding gate: normal navigation stays locked until all three required
  // stages complete; direct route selection cannot bypass it.
  let onboarding = $state({ completedStages: [] });
  let requestedRoute = $state('overview');
  let resolved = $derived(resolveSandboxRoute({ route: requestedRoute, onboarding }));
  let unlocked = $derived(canAccessSandbox(onboarding));

  function selectRoute(route) {
    requestedRoute = route;
  }

  function completeStage(stage) {
    if (!onboarding.completedStages.includes(stage)) {
      onboarding.completedStages = [...onboarding.completedStages, stage];
    }
  }
</script>

<svelte:head>
  <title>NYC Economy Sandbox — Business &amp; Finance Club</title>
</svelte:head>

<div class="sandbox-shell">
  <a class="skip-link" href="#sandbox-main">Skip to content</a>

  <header class="sandbox-header">
    <p class="sandbox-kicker">Business &amp; Finance Club</p>
    <h1>NYC Economy Sandbox</h1>
    <p class="sandbox-notice">
      Shared fictional economy · simulated Orbs only · no real-money activity
    </p>
    {#if isDev}
      <div class="sandbox-identity" role="group" aria-label="Synthetic test identity (development only)">
        <label for="sandbox-identity-select">Test identity (local only)</label>
        <select id="sandbox-identity-select" bind:value={activeIdentityId}>
          {#each syntheticIdentities as identity (identity.id)}
            <option value={identity.id}>{identity.alias} — {identity.role}</option>
          {/each}
        </select>
      </div>
    {/if}
  </header>

  <nav class="sandbox-nav" aria-label="Sandbox destinations">
    <ul>
      {#if !unlocked}
        <li>
          <a href="#/onboarding" aria-current="page">Onboarding</a>
        </li>
      {:else}
        {#each destinations as destination (destination.id)}
          <li>
            {#if destination.implemented}
              <a
                href="#/{destination.id}"
                aria-current={resolved.route === destination.id ? 'page' : undefined}
                onclick={(event) => {
                  event.preventDefault();
                  selectRoute(destination.id);
                }}
              >
                {destination.label}
              </a>
            {:else}
              <span class="nav-pending" aria-disabled="true" title="Coming in a later implementation task">
                {destination.label} <span class="nav-soon">soon</span>
              </span>
            {/if}
          </li>
        {/each}
        {#if activeIdentity.role === 'steward'}
          <li>
            <a
              href="#/steward"
              aria-current={resolved.route === 'steward' ? 'page' : undefined}
              onclick={(event) => {
                event.preventDefault();
                selectRoute('steward');
              }}
            >
              Steward Room
            </a>
          </li>
        {/if}
      {/if}
    </ul>
  </nav>

  <main id="sandbox-main" class="sandbox-main">
    {#if resolved.route === 'onboarding'}
      <OnboardingFlow {onboarding} onStageComplete={completeStage} />
    {:else if resolved.route === 'finances'}
      <FinancesPage identity={activeIdentity} />
    {:else if resolved.route === 'market'}
      <MarketPage identity={activeIdentity} />
    {:else if resolved.route === 'economy'}
      <EconomyPage identity={activeIdentity} />
    {:else if resolved.route === 'research'}
      <ResearchPage identity={activeIdentity} />
    {:else if resolved.route === 'steward'}
      <StewardRoomPage identity={activeIdentity} />
    {:else}
      <OverviewPage identity={activeIdentity} />
    {/if}
  </main>

  <footer class="sandbox-footer">
    <p>
      Educational simulation only. Orbs have no cash value; no deposits, withdrawals,
      trades, or payments are real.
    </p>
  </footer>
</div>
