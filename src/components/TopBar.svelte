<script>
  import Icon from './Icon.svelte';

  const homeUrl = `${import.meta.env.BASE_URL}?page=overview`;
</script>

<header class="topbar">
  <div class="wrap topbar-inner">
    <button class="nav-toggle" id="nav-toggle" type="button" aria-controls="portal-nav" aria-expanded="false" aria-label="Navigation menu">
      <Icon name="Menu" size={20} strokeWidth={1.8} />
    </button>
    <a class="brand" href={homeUrl} aria-label="MH Orbs home">
      <span class="brand-title">MH Orbs</span>
    </a>
    <div class="top-right">
      <span class="pill demo-status-pill"><span class="pill-dot" aria-hidden="true"></span>Local simulation</span>
      <div class="user-area" id="user-area" hidden>
        <span class="avatar" id="user-avatar" aria-hidden="true">D</span>
        <span class="user-email" id="user-email">Local simulation profile</span>
        <button class="btn btn-secondary" id="new-profile-button" type="button" aria-label="Create a new local learning profile in this browser">
          <Icon name="UserRoundPlus" size={16} />
          <span>New profile</span>
        </button>
      </div>
    </div>
  </div>
</header>
