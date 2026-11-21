<script>
  import { onMount } from 'svelte';
  import AppFooter from './components/AppFooter.svelte';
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
    <div class="status-box demo-banner" role="note">
      <strong>Solo testing mode · local data.</strong> This working app stores fictional sample members, balances, prices, trades, and ideas only in this browser. Nothing is shared or synced, and browser storage is not secure account storage. Do not enter personal or financial information.
    </div>
    <p class="small demo-storage-status" id="demo-storage-status" role="status" aria-live="polite">Changes are stored only in this browser.</p>
    <section id="portal-view" aria-label="MH Orbs local testing app">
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
      <div class="status-box" id="portal-status" role="status" aria-live="polite">Local testing actions affect only this browser.</div>
    </section>
    <div class="status-box error startup-status" id="startup-status" role="status" aria-live="polite" hidden></div>
  </main>
  <AppFooter />
</div>
