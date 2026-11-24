<script>
  import Icon from './Icon.svelte';

  const homeUrl = `${import.meta.env.BASE_URL}?page=overview`;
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
      <span class="pill demo-status-pill"><span class="pill-dot" aria-hidden="true"></span>Solo testing · this browser</span>
      <div class="user-area" id="user-area" hidden>
        <span class="avatar" id="user-avatar" aria-hidden="true">D</span>
        <span class="user-email" id="user-email">Solo testing · this browser</span>
        <label class="demo-persona-label" for="demo-persona-select">
          <span>Testing profile</span>
          <select class="control demo-persona-select" id="demo-persona-select" aria-label="Choose a local testing profile">
            <option value="test-student">Local Student · Member</option>
            <option value="test-admin">Local Admin · Admin</option>
          </select>
        </label>
        <button class="btn btn-secondary" id="reset-demo-button" type="button" aria-label="Reset this browser’s app demo data">
          <Icon name="RefreshCw" size={16} />
          <span>Reset app demo data</span>
        </button>
      </div>
    </div>
  </div>
</header>
