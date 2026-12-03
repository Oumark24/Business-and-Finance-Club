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
      <span class="brand-mark" aria-hidden="true">
        <Icon name="Orbit" size={25} strokeWidth={1.7} />
      </span>
      <span>
        <span class="brand-title">MH ORBS</span>
        <span class="brand-sub">Business &amp; Finance Club</span>
      </span>
    </a>
    <div class="top-right">
      <span class="pill demo-status-pill"><span class="pill-dot" aria-hidden="true"></span>Local simulation</span>
      <div class="user-area" id="user-area" hidden>
        <span class="avatar" id="user-avatar" aria-hidden="true">D</span>
        <span class="user-email" id="user-email">Local simulation profile</span>
        <label class="demo-persona-label" for="demo-persona-select">
          <span>Learning profile</span>
          <select class="control demo-persona-select" id="demo-persona-select" aria-label="Choose a learning profile">
            <option value="test-student">Student view</option>
            <option value="sample-jordan">Sample Jordan (practice)</option>
            <option value="sample-riley">Sample Riley (practice)</option>
            <option value="sample-casey">Sample Casey (practice)</option>
            <option value="test-admin">Admin view</option>
          </select>
        </label>
        <button class="btn btn-secondary" id="new-profile-button" type="button" aria-label="Create a new local learning profile in this browser">
          <Icon name="UserRoundPlus" size={16} />
          <span>New profile</span>
        </button>
        <button class="btn btn-secondary" id="reset-demo-button" type="button" aria-label="Reset this browser’s simulation data">
          <Icon name="RefreshCw" size={16} />
          <span>Reset simulation data</span>
        </button>
      </div>
    </div>
  </div>
</header>
