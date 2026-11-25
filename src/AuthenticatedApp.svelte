<script>
  import { onMount } from 'svelte';
  import AppFooter from './components/AppFooter.svelte';
  import ConnectivityBanner from './components/ConnectivityBanner.svelte';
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
  <TopBar />
  <main class="wrap">
    <ConnectivityBanner />
    <div class="status-box demo-banner" role="note">
      <strong>Local learning simulation · browser only.</strong> MH Orbs combines student and club tools with a finance-learning simulation. Fictional profiles, balances, prices, and activity stay in this browser. The club roster starts blank in each browser. Its entries are separate from simulation data and stay in this browser. Nothing is shared or synced, and browser storage is not secure account storage. Do not enter personal or financial information.
    </div>
    <p class="small demo-storage-status" id="demo-storage-status" role="status" aria-live="polite">Changes are stored only in this browser.</p>
    <section id="portal-view" aria-label="MH Orbs student and club tools">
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
