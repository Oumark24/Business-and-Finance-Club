<script>
  import Icon from './Icon.svelte';
</script>

<nav class="mobile-bottom-nav" id="mobile-bottom-nav" aria-label="Primary app navigation">
  <button class="mobile-nav-tab" type="button" data-portal-target="overview" aria-current="page">
    <Icon name="House" size={24} /><span>Home</span>
  </button>
  <button class="mobile-nav-tab" type="button" data-member-only data-portal-target="savings">
    <Icon name="PiggyBank" size={24} /><span>Savings</span>
  </button>
  <button class="mobile-nav-tab" type="button" data-member-only data-portal-target="investing">
    <Icon name="ChartNoAxesCombined" size={24} /><span>Invest</span>
  </button>
  <button class="mobile-nav-tab" type="button" data-member-only data-portal-target="activity">
    <Icon name="List" size={24} /><span>Activity</span>
  </button>
</nav>
