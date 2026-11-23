<script>
  import { onMount } from 'svelte';

  let online = true;
  let updateReady = false;
  let cleanup = () => {};

  onMount(() => {
    online = navigator.onLine !== false;
    const goOnline = () => { online = true; };
    const goOffline = () => { online = false; };
    const markUpdate = () => { updateReady = true; };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('mh-orbs:sw-update-ready', markUpdate);
    window.addEventListener('mh-orbs:sw-controller-changed', markUpdate);
    cleanup = () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('mh-orbs:sw-update-ready', markUpdate);
      window.removeEventListener('mh-orbs:sw-controller-changed', markUpdate);
    };
    return cleanup;
  });
</script>

{#if !online || updateReady}
  <div class="connectivity-banner" role="status" aria-live="polite">
    {#if !online}
      <span class="banner-dot offline" aria-hidden="true"></span>
      <span>Offline: showing locally stored data. All activity stays in this browser.</span>
    {:else}
      <span class="banner-dot update" aria-hidden="true"></span>
      <span>A new version of MH Orbs is ready.</span>
      <button class="btn btn-secondary banner-action" type="button" onclick={() => window.location.reload()}>Reload</button>
    {/if}
  </div>
{/if}

<style>
  .connectivity-banner {
    display: flex;
    align-items: center;
    gap: 10px;
    width: min(100%, 860px);
    margin: 0 auto 14px;
    padding: 9px 14px;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-panel);
    background: var(--color-rail);
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .banner-dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }

  .banner-dot.offline {
    background: var(--color-warning, #f59e0b);
  }

  .banner-dot.update {
    background: var(--color-info, #38bdf8);
  }

  .banner-action {
    margin-left: auto;
    min-height: 36px;
    padding: 6px 12px;
  }
</style>
