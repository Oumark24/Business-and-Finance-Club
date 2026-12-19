<script>
  import OverviewPage from './pages/OverviewPage.svelte';

  // Synthetic local test identities only. This selector exists solely in the
  // development runtime (import.meta.env.DEV) and is never rendered in a
  // production build; it does not grant any production permission.
  const syntheticIdentities = [
    { id: 'test-member-ada', alias: 'Ada (test)', role: 'member' },
    { id: 'test-member-grace', alias: 'Grace (test)', role: 'member' },
    { id: 'test-steward-line', alias: 'Line (test steward)', role: 'steward' }
  ];

  const destinations = [
    { id: 'overview', label: 'Overview', implemented: true },
    { id: 'finances', label: 'My Finances', implemented: false },
    { id: 'market', label: 'Market', implemented: false },
    { id: 'economy', label: 'Economy', implemented: false },
    { id: 'research', label: 'Research', implemented: false }
  ];

  let activePage = $state('overview');
  let activeIdentityId = $state(syntheticIdentities[0].id);
  let activeIdentity = $derived(
    syntheticIdentities.find((identity) => identity.id === activeIdentityId) ?? syntheticIdentities[0]
  );
  const isDev = import.meta.env.DEV;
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
      {#each destinations as destination (destination.id)}
        <li>
          {#if destination.implemented}
            <a
              href="#/{destination.id}"
              aria-current={activePage === destination.id ? 'page' : undefined}
              onclick={(event) => {
                event.preventDefault();
                activePage = destination.id;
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
    </ul>
  </nav>

  <main id="sandbox-main" class="sandbox-main">
    {#if activePage === 'overview'}
      <OverviewPage identity={activeIdentity} />
    {:else}
      <p role="status">This destination is not implemented yet.</p>
    {/if}
  </main>

  <footer class="sandbox-footer">
    <p>
      Educational simulation only. Orbs have no cash value; no deposits, withdrawals,
      trades, or payments are real.
    </p>
  </footer>
</div>
