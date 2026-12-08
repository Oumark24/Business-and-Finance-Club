<script>
  import Icon from './Icon.svelte';
</script>

<nav class="portal-nav" id="portal-nav" aria-label="App navigation" data-open="false">
  <button class="nav-close" type="button" data-nav-close aria-label="Close navigation">
    <Icon name="X" size={18} strokeWidth={2} />
  </button>
  <div class="nav-group">
    <span class="nav-group-label">Money</span>
    <button class="nav-tab" type="button" data-portal-target="overview" aria-current="page">
      <span class="nav-icon"><Icon name="House" size={19} /></span><span>Overview</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="cash-flow">
      <span class="nav-icon"><Icon name="ArrowLeftRight" size={19} /></span><span>Cash flow</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="savings">
      <span class="nav-icon"><Icon name="PiggyBank" size={19} /></span><span>Savings</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="investing">
      <span class="nav-icon"><Icon name="ChartNoAxesCombined" size={19} /></span><span>Investing</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="business">
      <span class="nav-icon"><Icon name="BriefcaseBusiness" size={19} /></span><span>Business</span>
    </button>
  </div>
  <div class="nav-group" data-member-nav-group>
    <span class="nav-group-label">Activity</span>
    <button class="nav-tab" type="button" data-member-only data-portal-target="activity">
      <span class="nav-icon"><Icon name="List" size={19} /></span><span>Activity</span>
    </button>
  </div>
  <div class="nav-group">
    <span class="nav-group-label">You</span>
    <button class="nav-tab" type="button" data-portal-target="profile">
      <span class="nav-icon"><Icon name="UserRound" size={19} /></span><span>Profile</span>
    </button>
    <button class="nav-tab" type="button" data-member-only data-portal-target="look-studio">
      <span class="nav-icon"><Icon name="Orbit" size={19} /></span><span>Look Studio</span>
    </button>
  </div>
  <div class="nav-group admin-nav-group" id="admin-nav-group" hidden>
    <span class="nav-group-label">Admin center</span>
    <button class="nav-tab" id="admin-nav-tab" type="button" data-portal-target="admin" hidden>
      <span class="nav-icon"><Icon name="ShieldCheck" size={19} /></span><span>Admin center</span>
    </button>
  </div>
</nav>
