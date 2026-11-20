<script>
  import PublicAccessShell from './PublicAccessShell.svelte';

  const authEnabled = import.meta.env.VITE_MH_ORBS_AUTH_ENABLED === 'true';
</script>

{#if authEnabled}
  {#await import('./AuthenticatedApp.svelte')}
    <main class="wrap">
      <div class="status-box" role="status" aria-live="polite">Opening the authenticated application…</div>
    </main>
  {:then authenticatedModule}
    {@const AuthenticatedShell = authenticatedModule.default}
    <AuthenticatedShell />
  {:catch}
    <main class="wrap">
      <div class="status-box error" role="alert">MH Orbs could not start. Refresh the page; if the problem remains, review the deployment configuration.</div>
    </main>
  {/await}
{:else}
  <PublicAccessShell />
{/if}
