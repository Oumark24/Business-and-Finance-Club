<script>
  let { publicView = false } = $props();
</script>

<footer class="footer">
  <div class="wrap footer-inner">
    <span>MH Orbs · Business &amp; Finance Club</span>
    {#if publicView}
      <span>Member and financial information are not loaded in this public view.</span>
    {:else}
      <span>Simulated units · No live prices, banking, or real-money activity</span>
    {/if}
  </div>
</footer>
