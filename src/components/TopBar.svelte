<script>
  import Icon from './Icon.svelte';

  const homeUrl = import.meta.env.BASE_URL;
</script>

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
      <span class="pill"><span class="pill-dot"></span><span id="economy-label">Simulated economy</span></span>
      <div class="user-area" id="user-area" hidden>
        <span class="avatar" id="user-avatar">M</span>
        <span class="user-email" id="user-email"></span>
        <button class="btn btn-secondary" id="signout-button" type="button">
          <Icon name="LogOut" size={16} />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  </div>
</header>
