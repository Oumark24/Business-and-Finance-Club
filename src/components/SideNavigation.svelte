<script>
  import Icon from './Icon.svelte';
</script>

<nav class="portal-nav" id="portal-nav" aria-label="Member portal navigation" data-open="false">
  <div class="nav-group">
    <button class="nav-tab" type="button" data-portal-target="overview" aria-current="page">
      <span class="nav-icon"><Icon name="House" size={19} /></span><span>Overview</span>
    </button>
  </div>
  <div class="nav-group" data-member-nav-group hidden>
    <span class="nav-group-label">My economy</span>
    <button class="nav-tab" type="button" data-member-only data-portal-target="savings" hidden>
      <span class="nav-icon"><Icon name="PiggyBank" size={19} /></span><span>Savings</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="investing" hidden>
      <span class="nav-icon"><Icon name="ChartNoAxesCombined" size={19} /></span><span>Investing</span>
    </button>
  </div>
  <div class="nav-group" data-member-nav-group hidden>
    <span class="nav-group-label">Club activity</span>
    <button class="nav-tab" type="button" data-member-only data-portal-target="business" hidden>
      <span class="nav-icon"><Icon name="BriefcaseBusiness" size={19} /></span><span>Business</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="activity" hidden>
      <span class="nav-icon"><Icon name="List" size={19} /></span><span>Activity</span>
    </button>
  </div>
  <div class="nav-group" data-member-nav-group hidden>
    <span class="nav-group-label">Personalize</span>
    <button class="nav-tab" type="button" data-member-only data-portal-target="look-studio" hidden>
      <span class="nav-icon"><Icon name="Orbit" size={19} /></span><span>Look Studio</span>
    </button>
  </div>
  <div class="nav-group">
    <span class="nav-group-label">Account</span>
    <button class="nav-tab" type="button" data-portal-target="profile">
      <span class="nav-icon"><Icon name="UserRound" size={19} /></span><span>Profile</span>
    </button>
  </div>
  <div class="nav-group admin-nav-group" id="admin-nav-group" hidden>
    <span class="nav-group-label">Admin workspace</span>
    <button class="nav-tab" id="admin-nav-tab" type="button" data-portal-target="admin" hidden>
      <span class="nav-icon"><Icon name="ShieldCheck" size={19} /></span><span>Admin center</span>
    </button>
  </div>
</nav>
