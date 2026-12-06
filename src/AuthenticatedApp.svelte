<script>
  import { onMount } from 'svelte';
  import AppFooter from './components/AppFooter.svelte';
  import ConnectivityBanner from './components/ConnectivityBanner.svelte';
  import InstallGuidance from './components/InstallGuidance.svelte';
  import MobileBottomNavigation from './components/MobileBottomNavigation.svelte';
  import SideNavigation from './components/SideNavigation.svelte';
  import TopBar from './components/TopBar.svelte';
  import ActivityPage from './pages/ActivityPage.svelte';
  import AdminPage from './pages/AdminPage.svelte';
  import BusinessPage from './pages/BusinessPage.svelte';
  import InvestingPage from './pages/InvestingPage.svelte';
  import LookStudioPage from './pages/LookStudioPage.svelte';
  import OverviewPage from './pages/OverviewPage.svelte';
  import ProfilePage from './pages/ProfilePage.svelte';
  import SavingsPage from './pages/SavingsPage.svelte';
  import { pageFromUrl, urlWithPage } from './lib/page-routes.js';
  import { readUiPrefs, rememberLastPage } from './lib/ui-prefs.js';

  let showFirstRunHint = $state(false);

  onMount(() => {
    try {
      const key = 'mh-orbs-first-run-hint:v1';
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, '1');
        showFirstRunHint = true;
      }
    } catch {
      /* The first-run hint is an enhancement; ignore storage failures. */
    }
  });

  onMount(() => {
    /* Resume the last visited page when arriving without an explicit route. */
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('page')) {
        const saved = readUiPrefs().lastPage;
        if (saved && saved !== pageFromUrl(window.location.href)) {
          window.history.replaceState({ page: saved }, '', urlWithPage(window.location.href, saved));
        }
      }
    } catch {
      /* Route resume is an enhancement. */
    }
    const remember = () => {
      try {
        rememberLastPage(pageFromUrl(window.location.href));
      } catch {
        /* Ignore */
      }
    };
    remember();
    window.addEventListener('popstate', remember);
    document.addEventListener(
      'click',
      (event) => {
        if (event.target?.closest?.('[data-portal-target]')) setTimeout(remember, 0);
      },
      true
    );
    return () => window.removeEventListener('popstate', remember);
  });

  onMount(async () => {
    try {
      await import('../app.js');
    } catch {
      const status = document.getElementById('startup-status');
      if (status) {
        status.hidden = false;
        status.textContent = 'MH Orbs could not start. Refresh the page; if the problem remains, review the deployment configuration.';
      }
    }
  });
</script>

<div class="app-shell">
  <svg class="liquid-definitions" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="liquid-bevel-map" cx="50%" cy="50%" r="68%">
        <stop offset="0" stop-color="#808080" />
        <stop offset=".68" stop-color="#808080" />
        <stop offset=".82" stop-color="#b8b8b8" />
        <stop offset=".92" stop-color="#f2f2f2" />
        <stop offset="1" stop-color="#606060" />
      </radialGradient>
      <filter id="liquid-refract" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
        <feImage href="#liquid-bevel-map" x="0" y="0" width="100%" height="100%" result="displacement" />
        <feDisplacementMap in="SourceGraphic" in2="displacement" scale="5" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>
  <TopBar />
  <main class="wrap">
    <ConnectivityBanner />
    <InstallGuidance />
    <details class="status-box demo-banner">
      <summary><strong>Local learning simulation · browser only.</strong> Privacy and data limits</summary>
      <p>Fictional profiles, balances, prices, and activity stay in this browser. Club roster entries also stay in this browser; the roster starts blank and is separate from simulation data. Information is not shared or synced with any other device or service. Browser storage is not secure account storage, so do not enter personal or financial information.</p>
    </details>
    {#if showFirstRunHint}
      <div class="status-box first-run-hint" id="first-run-hint">
        <strong>New here?</strong> Switch pages with the four tabs in the bottom bar. On phones you can also open the full menu (it lists every page) with the menu button in the header or a swipe from the left screen edge, then swipe left, tap outside it, or press Escape to close. On wider screens the same menu is a side panel. Every control works with a keyboard or screen reader. Open Look Studio to make MH Orbs yours. This tip shows only once.
        <button class="btn btn-secondary" type="button" onclick={() => (showFirstRunHint = false)}>Got it</button>
      </div>
    {/if}
    <p class="small demo-storage-status" id="demo-storage-status" role="status" aria-live="polite" hidden></p>
    <section id="portal-view" aria-label="MH Orbs student and club tools" tabindex="-1">
      <SideNavigation />
      <button class="nav-backdrop" id="nav-backdrop" type="button" aria-label="Close navigation" aria-hidden="true" tabindex="-1" hidden></button>
      <MobileBottomNavigation />
      <OverviewPage />
      <SavingsPage />
      <InvestingPage />
      <BusinessPage />
      <ActivityPage />
      <ProfilePage />
      <AdminPage />
      <LookStudioPage />
      <div class="status-box" id="portal-status" role="status" aria-live="polite">Local learning simulation · browser-only data.</div>
    </section>
    <div class="status-box error startup-status" id="startup-status" role="status" aria-live="polite" hidden></div>
  </main>
  <AppFooter />
</div>
