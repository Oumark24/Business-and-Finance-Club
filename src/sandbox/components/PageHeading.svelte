<script>
  let { id, kicker = '', title, subtitle = '', status = '' } = $props();
</script>

<div class="page-heading">
  <div class="page-heading-copy">
    {#if kicker}<p class="page-kicker">{kicker}</p>{/if}
    <h2 id={id}>{title}</h2>
    {#if subtitle}<p class="page-subtitle">{subtitle}</p>{/if}
  </div>
  {#if status}<span class="pill">{status}</span>{/if}
</div>
