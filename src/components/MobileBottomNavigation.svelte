<script>
  import Icon from './Icon.svelte';
</script>

<nav class="mobile-bottom-nav" id="mobile-bottom-nav" aria-label="Primary navigation">
  <button class="mobile-nav-tab" type="button" data-portal-target="overview" aria-current="page">
    <Icon name="House" size={19} /><span>Home</span>
  </button>
  <button class="mobile-nav-tab" type="button" data-member-only data-portal-target="savings" hidden>
    <Icon name="PiggyBank" size={19} /><span>Savings</span>
  </button>
  <button class="mobile-nav-tab" type="button" data-member-only data-portal-target="investing" hidden>
    <Icon name="ChartNoAxesCombined" size={19} /><span>Invest</span>
  </button>
  <button class="mobile-nav-tab" type="button" data-member-only data-portal-target="activity" hidden>
    <Icon name="List" size={19} /><span>Activity</span>
  </button>
  <button
    class="mobile-nav-tab mobile-nav-more"
    id="nav-toggle"
    type="button"
    aria-label="Open navigation"
    aria-controls="portal-nav"
    aria-expanded="false"
    hidden
  >
    <Icon name="CircleEllipsis" size={19} /><span>More</span>
  </button>
</nav>
