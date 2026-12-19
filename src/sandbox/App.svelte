<script>
  import { onMount } from 'svelte';
  import { canAccessSandbox, PUBLIC_AUTH_ROUTES, resolveSandboxRoute } from './domain/onboarding.js';
  import { sandboxFetch } from './api-client.js';
  import OnboardingFlow from './features/onboarding/OnboardingFlow.svelte';
  import EconomyPage from './pages/EconomyPage.svelte';
  import FinancesPage from './pages/FinancesPage.svelte';
  import MarketPage from './pages/MarketPage.svelte';
  import OverviewPage from './pages/OverviewPage.svelte';
  import ResearchPage from './pages/ResearchPage.svelte';
  import StewardRoomPage from './pages/StewardRoomPage.svelte';
  import AdminMembersPage from './pages/auth/AdminMembersPage.svelte';
  import ChangePasswordPage from './pages/auth/ChangePasswordPage.svelte';
  import ForgotPasswordPage from './pages/auth/ForgotPasswordPage.svelte';
  import LoginPage from './pages/auth/LoginPage.svelte';
  import RegisterPage from './pages/auth/RegisterPage.svelte';
  import ResetPasswordPage from './pages/auth/ResetPasswordPage.svelte';
  import VerifyEmailPage from './pages/auth/VerifyEmailPage.svelte';

  // Synthetic local test identities only. This selector exists solely in the
  // development runtime (import.meta.env.DEV) and is never rendered in a
  // production build; it does not grant any production permission. Real
  // sessions (HttpOnly cookie) always take precedence when present.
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

  const isDev = import.meta.env.DEV;

  // realMember = verified session member (from /api/sandbox/auth/me).
  // Null means anonymous. In development the synthetic selector is used
  // only while no real session exists.
  let realMember = $state(null);
  let authLoaded = $state(false);
  let authToken = $state('');
  let activeIdentityId = $state(syntheticIdentities[0].id);

  let activeIdentity = $derived(
    realMember
      ? {
          id: realMember.id,
          alias: realMember.alias,
          role: realMember.role,
          membershipStatus: realMember.membershipStatus,
          synthetic: false
        }
      : (syntheticIdentities.find((identity) => identity.id === activeIdentityId) ?? syntheticIdentities[0])
  );

  // Onboarding gate: normal navigation stays locked until all three required
  // stages complete; auth pages always remain reachable.
  let onboarding = $state({ completedStages: [] });
  let requestedRoute = $state('overview');
  let resolved = $derived(resolveSandboxRoute({ route: requestedRoute, onboarding }));
  let unlocked = $derived(canAccessSandbox(onboarding));

  onMount(async () => {
    // Deep links from verification/recovery emails arrive as
    // /sandbox/verify-email?token=... or /sandbox/reset-password?token=...
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    if (path.includes('verify-email')) {
      requestedRoute = 'verify-email';
      authToken = params.get('token') ?? '';
    } else if (path.includes('reset-password')) {
      requestedRoute = 'reset-password';
      authToken = params.get('token') ?? '';
    } else if (window.location.hash.startsWith('#/')) {
      const route = window.location.hash.slice(2);
      if (route) requestedRoute = route;
    }
    try {
      const body = await sandboxFetch('/api/sandbox/auth/me', null);
      realMember = body.member;
    } catch {
      realMember = null;
    }
    authLoaded = true;
  });

  function selectRoute(route) {
    requestedRoute = route;
  }

  function completeStage(stage) {
    if (!onboarding.completedStages.includes(stage)) {
      onboarding.completedStages = [...onboarding.completedStages, stage];
    }
  }

  function handleLoggedIn(member) {
    realMember = member;
    requestedRoute = 'overview';
  }

  async function logout() {
    try {
      await sandboxFetch('/api/sandbox/auth/logout', null, { method: 'POST' });
    } catch {
      // Even a failed logout request clears the local identity view; the
      // server revokes the session when reachable.
    }
    realMember = null;
    requestedRoute = 'login';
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
    <div class="sandbox-session">
      {#if authLoaded && realMember}
        <p>
          Signed in as <strong>{realMember.alias}</strong> ({realMember.role})
          {#if realMember.membershipStatus === 'suspended'}— account suspended{/if}
        </p>
        <button type="button" onclick={logout}>Sign out</button>
      {:else if authLoaded && !isDev}
        <p>
          <a href="#/login" onclick={(event) => { event.preventDefault(); selectRoute('login'); }}>Sign in</a>
          ·
          <a href="#/register" onclick={(event) => { event.preventDefault(); selectRoute('register'); }}>Create an account</a>
        </p>
      {/if}
    </div>
    {#if isDev && !realMember}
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
      {#if !unlocked && !PUBLIC_AUTH_ROUTES.includes(resolved.route)}
        <li>
          <a href="#/onboarding" aria-current="page">Onboarding</a>
        </li>
      {:else if unlocked}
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
        {#if activeIdentity.role === 'steward' || activeIdentity.role === 'teacher'}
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
        {#if realMember}
          <li>
            <a
              href="#/change-password"
              aria-current={resolved.route === 'change-password' ? 'page' : undefined}
              onclick={(event) => {
                event.preventDefault();
                selectRoute('change-password');
              }}
            >
              Change password
            </a>
          </li>
        {/if}
        {#if realMember && realMember.role === 'admin'}
          <li>
            <a
              href="#/admin"
              aria-current={resolved.route === 'admin' ? 'page' : undefined}
              onclick={(event) => {
                event.preventDefault();
                selectRoute('admin');
              }}
            >
              Account management
            </a>
          </li>
        {/if}
      {/if}
    </ul>
  </nav>

  <main id="sandbox-main" class="sandbox-main">
    {#if resolved.route === 'onboarding'}
      <OnboardingFlow {onboarding} onStageComplete={completeStage} />
    {:else if resolved.route === 'login'}
      <LoginPage onLoggedIn={handleLoggedIn} />
    {:else if resolved.route === 'register'}
      <RegisterPage />
    {:else if resolved.route === 'verify-email'}
      <VerifyEmailPage token={authToken} />
    {:else if resolved.route === 'forgot-password'}
      <ForgotPasswordPage />
    {:else if resolved.route === 'reset-password'}
      <ResetPasswordPage token={authToken} />
    {:else if !realMember && !isDev}
      <section class="auth-page">
        <h2>Sign in required</h2>
        <p>The sandbox requires a verified club account.</p>
        <p>
          <a href="#/login" onclick={(event) => { event.preventDefault(); selectRoute('login'); }}>Sign in</a>
          ·
          <a href="#/register" onclick={(event) => { event.preventDefault(); selectRoute('register'); }}>Create an account</a>
        </p>
      </section>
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
    {:else if resolved.route === 'change-password'}
      <ChangePasswordPage identity={activeIdentity} />
    {:else if resolved.route === 'admin'}
      <AdminMembersPage identity={activeIdentity} />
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

<style>
  .sandbox-session {
    margin-block: 0.5rem;
  }
  .sandbox-session button {
    margin-inline-start: 0.5rem;
  }
</style>
