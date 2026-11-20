<script>
  import { onMount, tick } from 'svelte';
  import Icon from './components/Icon.svelte';
  import AppFooter from './components/AppFooter.svelte';
  import LookStudioPage from './pages/LookStudioPage.svelte';
  import { mountPageRouter, pageFromUrl } from './lib/page-routes.js';

  const homeUrl = import.meta.env.BASE_URL;
  const primaryPages = [
    { id: 'overview', label: 'Overview', mobileLabel: 'Home', icon: 'House' },
    { id: 'savings', label: 'Savings', mobileLabel: 'Savings', icon: 'PiggyBank' },
    { id: 'investing', label: 'Investing', mobileLabel: 'Invest', icon: 'ChartNoAxesCombined' },
    { id: 'activity', label: 'Activity', mobileLabel: 'Activity', icon: 'List' }
  ];
  const secondaryPages = [
    { id: 'business', label: 'Business', icon: 'BriefcaseBusiness' },
    { id: 'profile', label: 'Profile', icon: 'UserRound' },
    { id: 'admin', label: 'Admin', icon: 'ShieldCheck' },
    { id: 'look-studio', label: 'Look Studio', icon: 'Orbit' }
  ];
  const allPages = [...primaryPages, ...secondaryPages];
  const secondaryPageIds = new Set(secondaryPages.map(({ id }) => id));
  const initialPage = pageFromUrl(globalThis.window?.location?.href);
  const pageInfo = {
    overview: {
      title: 'Overview',
      accessMessage: 'Access needed: member records and club financial information are not loaded in this public view.'
    },
    savings: {
      title: 'Savings',
      accessMessage: 'Access needed: personal savings records are not loaded in this public view.'
    },
    investing: {
      title: 'Investing',
      accessMessage: 'Access needed: investment records are not loaded in this public view.'
    },
    business: {
      title: 'Business',
      accessMessage: 'Access needed: club business records are not loaded in this public view.'
    },
    activity: {
      title: 'Activity',
      accessMessage: 'Access needed: member and club activity records are not loaded in this public view.'
    },
    profile: {
      title: 'Profile',
      accessMessage: 'Access needed: account details are not loaded in this public view.'
    },
    admin: {
      title: 'Admin',
      accessMessage: 'Access needed: administrative records and controls are not loaded in this public view.'
    }
  };

  let shell;
  let currentPage = $state(initialPage);
  let isLookStudio = $derived(currentPage === 'look-studio');
  let currentPageInfo = $derived(pageInfo[currentPage] ?? pageInfo.overview);
  let currentPageLabel = $derived(allPages.find(({ id }) => id === currentPage)?.label ?? pageInfo.overview.title);
  let moreOpen = $state(secondaryPageIds.has(initialPage));

  function handlePageChange(page) {
    const changed = currentPage !== page;
    currentPage = page;
    moreOpen = secondaryPageIds.has(page);
    if (shell) shell.dataset.currentPage = page;

    const browserWindow = globalThis.window;
    if (browserWindow?.CustomEvent) {
      browserWindow.dispatchEvent(new browserWindow.CustomEvent('mh-orbs:page-change', { detail: { page } }));
    }

    if (changed) {
      void tick().then(() => {
        const heading = page === 'look-studio'
          ? shell?.querySelector('[data-portal-page="look-studio"] h1')
          : shell?.querySelector('#public-page-title');
        heading?.focus?.({ preventScroll: true });
      });
    }
  }

  onMount(() => {
    if (!shell) return;
    shell.dataset.currentPage = currentPage;
    return mountPageRouter({ root: shell, onPageChange: handlePageChange });
  });
</script>

<div
  bind:this={shell}
  class="app-shell public-access-shell"
  data-public-access-shell
  data-access-state="needed"
  data-current-page={currentPage}
>
  <a class="public-skip-link" href="#public-main">Skip to content</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand" href={homeUrl} aria-label="MH Orbs home">
        <span class="brand-mark" aria-hidden="true">
          <Icon name="Orbit" size={25} strokeWidth={1.7} />
        </span>
        <span>
          <span class="brand-title">MH ORBS</span>
          <span class="brand-sub">Business &amp; Finance Club</span>
        </span>
      </a>
      <div class="top-right">
        <span class="pill"><span class="pill-dot" aria-hidden="true"></span>Public view</span>
      </div>
    </div>
  </header>

  <main class="wrap public-main" id="public-main">
    <div class="public-layout">
      <nav class="portal-nav public-desktop-nav" aria-label="Public navigation">
        <div class="nav-group">
          <span class="nav-group-label">Pages</span>
          {#each allPages as page (page.id)}
            <button
              class="nav-tab"
              type="button"
              data-portal-target={page.id}
              aria-current={currentPage === page.id ? 'page' : undefined}
            >
              <span class="nav-icon"><Icon name={page.icon} size={19} /></span>
              <span>{page.label}</span>
            </button>
          {/each}
        </div>
      </nav>

      <div class="public-content">
        {#if !isLookStudio}
          <header class="dashboard-head public-page-heading">
            <h1 id="public-page-title" tabindex="-1">{currentPageInfo.title}</h1>
          </header>
          <section class="status-box public-access-state" data-access-state="needed" role="status" aria-label="Access needed" aria-live="polite">
            <p>{currentPageInfo.accessMessage}</p>
          </section>
        {/if}
        <LookStudioPage currentPage={currentPage} hidden={!isLookStudio} />
      </div>
    </div>
  </main>

  <nav class="mobile-bottom-nav" id="public-mobile-primary-nav" aria-label="Primary navigation">
    {#each primaryPages as page (page.id)}
      <button
        class="mobile-nav-tab"
        type="button"
        data-portal-target={page.id}
        aria-current={currentPage === page.id ? 'page' : undefined}
      >
        <Icon name={page.icon} size={19} />
        <span>{page.mobileLabel}</span>
      </button>
    {/each}
    <button
      class="mobile-nav-tab mobile-nav-more"
      id="public-more-toggle"
      type="button"
      aria-label={secondaryPageIds.has(currentPage) ? `More pages, current page ${currentPageLabel}` : 'More pages'}
      aria-controls="public-secondary-nav"
      aria-expanded={moreOpen}
      onclick={() => { moreOpen = !moreOpen; }}
    >
      <Icon name="CircleEllipsis" size={19} />
      <span>More</span>
    </button>
  </nav>

  <nav class="public-secondary-nav" id="public-secondary-nav" aria-label="More pages" hidden={!moreOpen}>
    {#each secondaryPages as page (page.id)}
      <button
        class="nav-tab"
        type="button"
        data-portal-target={page.id}
        aria-current={currentPage === page.id ? 'page' : undefined}
      >
        <span class="nav-icon"><Icon name={page.icon} size={19} /></span>
        <span>{page.label}</span>
      </button>
    {/each}
  </nav>

  <AppFooter publicView={true} />
</div>
