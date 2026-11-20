<script>
  import { onMount } from 'svelte';
  import AppFooter from './components/AppFooter.svelte';
  import MobileBottomNavigation from './components/MobileBottomNavigation.svelte';
  import SideNavigation from './components/SideNavigation.svelte';
  import TopBar from './components/TopBar.svelte';
  import ActivityPage from './pages/ActivityPage.svelte';
  import AdminPage from './pages/AdminPage.svelte';
  import AuthPage from './pages/AuthPage.svelte';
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
    <AuthPage />
    <section id="portal-view" hidden aria-label="MH Orbs member portal">
      <SideNavigation />
      <div id="demo-banner" hidden aria-live="off"></div>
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
      <div class="status-box" id="portal-status" role="status" aria-live="polite">Balances are simulated club units, not real money.</div>
    </section>
    <div class="status-box error startup-status" id="startup-status" role="status" aria-live="polite" hidden></div>
  </main>
  <AppFooter />
</div>
