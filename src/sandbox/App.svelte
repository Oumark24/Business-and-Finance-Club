<script>
  import { onMount, tick } from 'svelte';
  import {
    ArrowLeftRight,
    BriefcaseBusiness,
    ChartNoAxesCombined,
    House,
    List,
    LogOut,
    Menu,
    ShieldCheck,
    UserRound,
    UserRoundPlus,
    X
  } from '@lucide/svelte';
  import { canAccessSandbox, PUBLIC_AUTH_ROUTES, resolveSandboxRoute } from './domain/onboarding.js';
  import { sandboxFetch } from './api-client.js';
  import OnboardingFlow from './features/onboarding/OnboardingFlow.svelte';
  import EconomyPage from './pages/EconomyPage.svelte';
  import FinancesPage from './pages/FinancesPage.svelte';
  import MarketPage from './pages/MarketPage.svelte';
  import OverviewPage from './pages/OverviewPage.svelte';
  import ProfilePage from './pages/ProfilePage.svelte';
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

  const isDev = import.meta.env.DEV;

  // realMember = verified session member (from /api/sandbox/auth/me).
  // Null means anonymous. In development the synthetic selector is used
  // only while no real session exists.
  let realMember = $state(null);
  let authLoaded = $state(false);
  let authToken = $state('');
  let authNotice = $state('');
  let activeIdentityId = $state(syntheticIdentities[0].id);
  let discoveredMoneyScale = $state(1);
  let navigationOpen = $state(false);
  let navigationToggle = null;
  let navigationPanel = null;

  let activeIdentity = $derived(
    realMember
      ? {
          id: realMember.id,
          alias: realMember.alias,
          role: realMember.role,
          membershipStatus: realMember.membershipStatus,
          seasonId: realMember.seasonId ?? null,
          schoolId: realMember.schoolId ?? null,
          schoolName: realMember.schoolName ?? null,
          moneyScale: realMember.moneyScale ?? 1,
          memberships: realMember.memberships ?? [],
          emailVerified: realMember.emailVerified === true,
          synthetic: false
        }
      : {
          ...(syntheticIdentities.find((identity) => identity.id === activeIdentityId) ?? syntheticIdentities[0]),
          moneyScale: discoveredMoneyScale
        }
  );

  // Onboarding gate: normal navigation stays locked until all three required
  // stages complete; auth pages always remain reachable.
  let onboarding = $state({ completedStages: [] });
  let requestedRoute = $state('overview');
  let requiresSchoolAccess = $derived(Boolean(realMember && realMember.membershipStatus === 'none'));
  let resolved = $derived(
    requiresSchoolAccess && !PUBLIC_AUTH_ROUTES.includes(requestedRoute)
      ? { route: 'profile', locked: false }
      : resolveSandboxRoute({ route: requestedRoute, onboarding })
  );
  let unlocked = $derived(!requiresSchoolAccess && canAccessSandbox(onboarding));

  function handleHashChange() {
    if (!window.location.hash.startsWith('#/')) return;
    const route = window.location.hash.slice(2);
    if (route) requestedRoute = route;
  }

  async function loadOnboarding() {
    if (!realMember && !isDev) return;
    if (requiresSchoolAccess) {
      onboarding = { completedStages: [] };
      return;
    }
    try {
      const body = await sandboxFetch('/api/sandbox/onboarding', activeIdentity);
      if (!body || !Array.isArray(body.completedStages)) {
        throw new Error('Onboarding returned an invalid response.');
      }
      onboarding = body;
      if (body.moneyScale) discoveredMoneyScale = body.moneyScale;
    } catch (cause) {
      // Never fail open with a stale or malformed gate. A malformed/expired
      // response re-locks navigation and leaves an explicit error to display.
      onboarding = { completedStages: [], loadError: cause.message ?? 'Onboarding is unavailable.' };
    }
  }

  async function handleIdentityChange() {
    onboarding = { completedStages: [] };
    requestedRoute = 'overview';
    selectRoute('overview');
    await loadOnboarding();
  }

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
    } else {
      handleHashChange();
    }
    try {
      const body = await sandboxFetch('/api/sandbox/auth/me', null);
      realMember = body.member;
    } catch {
      realMember = null;
    }
    await loadOnboarding();
    authLoaded = true;
  });

  // A 401 from any sandbox request means the session expired or was revoked.
  // Re-lock navigation and explain the redirect to sign-in instead of
  // silently dropping the member onto the login page. Registered in a
  // synchronous onMount so the listener is removed on teardown.
  onMount(() => {
    const handleUnauthorized = () => {
      if (!realMember) return;
      realMember = null;
      onboarding = { completedStages: [] };
      authNotice = 'Your session expired or is no longer valid. Please sign in again.';
      selectRoute('login');
    };
    window.addEventListener('sandbox:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('sandbox:unauthorized', handleUnauthorized);
  });

  async function openNavigation() {
    navigationOpen = true;
    await tick();
    navigationPanel?.querySelector('a[href], button:not(:disabled), select, input')?.focus({ preventScroll: true });
  }

  function closeNavigation(restoreFocus = true) {
    navigationOpen = false;
    if (restoreFocus) navigationToggle?.focus({ preventScroll: true });
  }

  function toggleNavigation() {
    if (navigationOpen) closeNavigation();
    else openNavigation();
  }

  function handleWindowKeydown(event) {
    if (event.key === 'Escape' && navigationOpen) {
      event.preventDefault();
      closeNavigation();
      return;
    }
    if (event.key !== 'Tab' || !navigationOpen || !navigationPanel) return;
    const focusable = [...navigationPanel.querySelectorAll('a[href], button:not(:disabled), select:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function selectRoute(route) {
    navigationOpen = false;
    requestedRoute = route;
    const hash = `#/${route}`;
    if (window.location.hash !== hash) window.location.hash = hash;
  }

  async function completeStage(stage, payload = {}) {
    const endpoints = {
      'alias-path': '/api/sandbox/onboarding/alias-path',
      'starting-allocation': '/api/sandbox/onboarding/starting-allocation',
      'day-review': '/api/sandbox/onboarding/day-review'
    };
    const endpoint = endpoints[stage];
    if (!endpoint) throw new Error('Unknown onboarding stage');
    const body = await sandboxFetch(endpoint, activeIdentity, { method: 'POST', body: payload });
    if (!body || !Array.isArray(body.completedStages)) {
      throw new Error('Onboarding returned an invalid response.');
    }
    onboarding = body;
    if (stage === 'alias-path' && realMember) realMember = { ...realMember, alias: body.alias };
    return body;
  }

  async function refreshMember() {
    const body = await sandboxFetch('/api/sandbox/auth/me', null);
    realMember = body.member;
    await loadOnboarding();
  }

  async function handleSchoolChanged() {
    await refreshMember();
    requestedRoute = 'overview';
    selectRoute('overview');
  }

  async function handleLoggedIn(member) {
    realMember = member;
    onboarding = { completedStages: [] };
    authNotice = '';
    requestedRoute = 'overview';
    selectRoute('overview');
    await loadOnboarding();
  }

  async function logout() {
    try {
      await sandboxFetch('/api/sandbox/auth/logout', null, { method: 'POST' });
    } catch {
      // Even a failed logout request clears the local identity view; the
      // server revokes the session when reachable.
    }
    realMember = null;
    onboarding = { completedStages: [] };
    selectRoute('login');
  }
</script>

<svelte:head>
  <title>MHS ORBS — Business &amp; Finance Club</title>
</svelte:head>

<svelte:window onhashchange={handleHashChange} onkeydown={handleWindowKeydown} />

<div class="app-shell sandbox-shell">
  <a class="skip-link" href="#sandbox-main">Skip to content</a>

  <header class="topbar sandbox-header">
    <div class="wrap topbar-inner">
      <button
        class="nav-toggle"
        id="nav-toggle"
        type="button"
        aria-controls="portal-nav"
        aria-expanded={navigationOpen}
        aria-label="Navigation menu"
        bind:this={navigationToggle}
        onclick={toggleNavigation}
      >
        {#if navigationOpen}<X size={20} />{:else}<Menu size={20} />{/if}
      </button>
      <a
        class="brand"
        href="#/overview"
        aria-label="MHS ORBS home"
        onclick={(event) => { event.preventDefault(); selectRoute('overview'); }}
      >
        <span class="brand-title">MHS ORBS</span>
      </a>
      <div class="top-right">
        <span class="pill demo-status-pill"><span class="pill-dot" aria-hidden="true"></span>Shared simulation</span>
        <div class="user-area sandbox-session">
          {#if authLoaded && realMember}
            <span class="user-email">{realMember.alias} · {realMember.role}{realMember.membershipStatus === 'suspended' ? ' · suspended' : ''}</span>
            <button class="btn btn-secondary" type="button" onclick={logout} aria-label="Sign out">
              <LogOut size={16} /><span>Sign out</span>
            </button>
          {:else if authLoaded && !isDev}
            <a class="btn btn-link" href="#/login" onclick={(event) => { event.preventDefault(); selectRoute('login'); }}>Sign in</a>
            <a class="btn btn-link" href="#/register" onclick={(event) => { event.preventDefault(); selectRoute('register'); }}>Create account</a>
          {:else if isDev && !realMember}
            <div class="sandbox-identity" role="group" aria-label="Synthetic test identity (development only)">
              <label for="sandbox-identity-select">Test identity</label>
              <select id="sandbox-identity-select" class="control" bind:value={activeIdentityId} onchange={handleIdentityChange}>
                {#each syntheticIdentities as identity (identity.id)}
                  <option value={identity.id}>{identity.alias} — {identity.role}</option>
                {/each}
              </select>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </header>

  <main id="sandbox-main" class="wrap sandbox-main" tabindex="-1">
    <details class="demo-banner">
      <summary><strong>Shared fictional economy · simulated Orbs only.</strong> Privacy and data limits</summary>
      <p>NYC Economy is an educational financial-literacy sandbox. Members share one persistent fictional economy; personal finances remain private and aggregate steward views do not expose individual member balances. No real-money deposits, withdrawals, payments, trades, or cash value are involved.</p>
    </details>

    <section id="portal-view" aria-label="NYC Economy tools">
      <nav class="portal-nav sandbox-nav" id="portal-nav" aria-label="Sandbox destinations" data-open={navigationOpen} bind:this={navigationPanel}>
        <button class="nav-close" type="button" data-nav-close onclick={() => closeNavigation()}>Close menu</button>
        {#if !unlocked && !requiresSchoolAccess && !PUBLIC_AUTH_ROUTES.includes(resolved.route)}
          <div class="nav-group">
            <span class="nav-group-label">Get started</span>
            <a class="nav-tab" href="#/onboarding" aria-current="page" onclick={(event) => { event.preventDefault(); selectRoute('onboarding'); }}>
              <span class="nav-icon"><UserRoundPlus size={19} /></span><span>Onboarding</span>
            </a>
          </div>
        {:else if requiresSchoolAccess}
          <div class="nav-group">
            <span class="nav-group-label">School access</span>
            <a class="nav-tab" href="#/profile" aria-current="page" onclick={(event) => { event.preventDefault(); selectRoute('profile'); }}>
              <span class="nav-icon"><UserRound size={19} /></span><span>Join or select a school</span>
            </a>
          </div>
        {:else if unlocked}
          <div class="nav-group">
            <span class="nav-group-label">Economy</span>
            <a class="nav-tab" href="#/overview" aria-current={resolved.route === 'overview' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('overview'); }}>
              <span class="nav-icon"><House size={19} /></span><span>Home</span>
            </a>
            <a class="nav-tab" href="#/finances" aria-current={resolved.route === 'finances' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('finances'); }}>
              <span class="nav-icon"><ArrowLeftRight size={19} /></span><span>My Finances</span>
            </a>
            <a class="nav-tab" href="#/market" aria-current={resolved.route === 'market' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('market'); }}>
              <span class="nav-icon"><BriefcaseBusiness size={19} /></span><span>Business</span>
            </a>
            <a class="nav-tab" href="#/economy" aria-current={resolved.route === 'economy' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('economy'); }}>
              <span class="nav-icon"><ChartNoAxesCombined size={19} /></span><span>The Economy</span>
            </a>
            <a class="nav-tab" href="#/profile" aria-current={resolved.route === 'profile' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('profile'); }}>
              <span class="nav-icon"><UserRound size={19} /></span><span>My Profile</span>
            </a>
            <a class="nav-tab" href="#/research" aria-current={resolved.route === 'research' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('research'); }}>
              <span class="nav-icon"><List size={19} /></span><span>Research</span>
            </a>
          </div>
          {#if activeIdentity.role === 'steward' || activeIdentity.role === 'teacher'}
            <div class="nav-group">
              <span class="nav-group-label">Club</span>
              <a class="nav-tab" href="#/steward" aria-current={resolved.route === 'steward' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('steward'); }}>
                <span class="nav-icon"><ShieldCheck size={19} /></span><span>Steward Room</span>
              </a>
            </div>
          {/if}
          <div class="nav-group">
            <span class="nav-group-label">Account</span>
            <a class="nav-tab" href="#/onboarding" aria-current={resolved.route === 'onboarding' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('onboarding'); }}>
              <span class="nav-icon"><UserRoundPlus size={19} /></span><span>Onboarding</span>
            </a>
            {#if realMember}
              <a class="nav-tab" href="#/change-password" aria-current={resolved.route === 'change-password' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('change-password'); }}>
                <span class="nav-icon"><ShieldCheck size={19} /></span><span>Change password</span>
              </a>
            {/if}
            {#if realMember && realMember.role === 'admin'}
              <a class="nav-tab" href="#/admin" aria-current={resolved.route === 'admin' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('admin'); }}>
                <span class="nav-icon"><UserRound size={19} /></span><span>Account management</span>
              </a>
            {/if}
          </div>
        {:else}
          <div class="nav-group">
            <span class="nav-group-label">Account</span>
            <a class="nav-tab" href="#/login" onclick={(event) => { event.preventDefault(); selectRoute('login'); }}><span class="nav-icon"><UserRound size={19} /></span><span>Sign in</span></a>
            <a class="nav-tab" href="#/register" onclick={(event) => { event.preventDefault(); selectRoute('register'); }}><span class="nav-icon"><UserRoundPlus size={19} /></span><span>Create account</span></a>
          </div>
        {/if}
      </nav>

      <button
        class="nav-backdrop"
        id="nav-backdrop"
        type="button"
        aria-label="Close navigation"
        aria-hidden="true"
        tabindex="-1"
        hidden={!navigationOpen}
        onclick={() => closeNavigation()}
      ></button>

      {#if unlocked}
        <nav class="mobile-bottom-nav" aria-label="Primary app navigation">
          <a class="mobile-nav-tab" href="#/overview" aria-current={resolved.route === 'overview' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('overview'); }}><House size={24} /><span>Home</span></a>
          <a class="mobile-nav-tab" href="#/finances" aria-current={resolved.route === 'finances' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('finances'); }}><ArrowLeftRight size={24} /><span>My Finances</span></a>
          <a class="mobile-nav-tab" href="#/market" aria-current={resolved.route === 'market' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('market'); }}><BriefcaseBusiness size={24} /><span>Business</span></a>
          <a class="mobile-nav-tab" href="#/economy" aria-current={resolved.route === 'economy' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('economy'); }}><ChartNoAxesCombined size={24} /><span>The Economy</span></a>
          <a class="mobile-nav-tab" href="#/profile" aria-current={resolved.route === 'profile' ? 'page' : undefined} onclick={(event) => { event.preventDefault(); selectRoute('profile'); }}><UserRound size={24} /><span>My Profile</span></a>
        </nav>
      {/if}

      {#if !authLoaded}
        <section class="portal-page">
          <p class="status-box" role="status">Loading your sandbox session…</p>
        </section>
      {:else if !realMember && !isDev && !PUBLIC_AUTH_ROUTES.includes(resolved.route)}
        <section class="portal-page auth-page">
          <h2>Sign in required</h2>
          <p>The sandbox requires a verified club account.</p>
          <p>
            <a href="#/login" onclick={(event) => { event.preventDefault(); selectRoute('login'); }}>Sign in</a>
            ·
            <a href="#/register" onclick={(event) => { event.preventDefault(); selectRoute('register'); }}>Create an account</a>
          </p>
        </section>
      {:else if resolved.route === 'onboarding'}
        <OnboardingFlow {onboarding} identity={activeIdentity} onStageComplete={completeStage} />
      {:else if resolved.route === 'login'}
        <LoginPage onLoggedIn={handleLoggedIn} notice={authNotice} />
      {:else if resolved.route === 'register'}
        <RegisterPage />
      {:else if resolved.route === 'verify-email'}
        <VerifyEmailPage token={authToken} />
      {:else if resolved.route === 'forgot-password'}
        <ForgotPasswordPage />
      {:else if resolved.route === 'reset-password'}
        <ResetPasswordPage token={authToken} />
      {:else if resolved.route === 'profile'}
        <ProfilePage identity={activeIdentity} onSchoolChanged={handleSchoolChanged} />
      {:else if resolved.route === 'finances'}
        <FinancesPage identity={activeIdentity} residentId={onboarding.residentAssignment?.residentId ?? null} />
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
        <OverviewPage identity={activeIdentity} residentId={onboarding.residentAssignment?.residentId ?? null} />
      {/if}
    </section>
  </main>

  <footer class="footer sandbox-footer">
    <div class="wrap footer-inner">
      <p>MHS ORBS · Business &amp; Finance Club</p>
      <p>Educational simulation only. Orbs have no cash value; no deposits, withdrawals, trades, or payments are real.</p>
    </div>
  </footer>
</div>
