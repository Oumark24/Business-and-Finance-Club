<script>
  import { onMount } from 'svelte';
  import {
    APP_INSTALLED_EVENT,
    INSTALL_PROMPT_AVAILABLE_EVENT,
    consumeInstallPrompt,
    hasInstallPromptBeenAttempted,
    markInstallPromptAttempted,
    isAppInstalled
  } from '../features/pwa/install-prompt.js';

  let mode = 'hidden';
  let deferredInstallPrompt = null;
  let dismissedPlatform = null;

  function isIosSafari(userAgent, platform, maxTouchPoints) {
    const isIosDevice = /iPhone|iPad|iPod/i.test(userAgent)
      || (platform === 'MacIntel' && maxTouchPoints > 1);
    const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|FBAN|FBAV|Instagram/i.test(userAgent);
    return isIosDevice && /Safari/i.test(userAgent) && !isOtherIosBrowser;
  }

  function hideGuidance() {
    deferredInstallPrompt = null;
    dismissedPlatform = null;
    mode = 'hidden';
  }

  function dismissGuidance(event) {
    dismissedPlatform = mode === 'ios' ? 'ios' : 'android';
    deferredInstallPrompt = null;
    mode = 'hidden';

    if (event.currentTarget === document.activeElement) {
      document.getElementById('portal-view')?.focus();
    }
  }

  async function requestInstall() {
    const installPrompt = deferredInstallPrompt;
    if (!installPrompt || hasInstallPromptBeenAttempted()) return;

    markInstallPromptAttempted();
    deferredInstallPrompt = null;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {
      /* A stale native prompt should not break the rest of the app. */
    } finally {
      mode = 'hidden';
    }
  }

  onMount(() => {
    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const isInstalled = () => navigator.standalone === true || standaloneQuery?.matches === true || isAppInstalled();

    if (isInstalled()) return;

    if (isIosSafari(navigator.userAgent ?? '', navigator.platform ?? '', navigator.maxTouchPoints ?? 0)) {
      mode = 'ios';
    }

    const captureInstallPrompt = () => {
      const event = consumeInstallPrompt();
      if (!event || isInstalled() || dismissedPlatform === 'android' || hasInstallPromptBeenAttempted()) return;

      deferredInstallPrompt = event;
      mode = 'android';
    };
    const markInstalled = () => hideGuidance();
    const handleDisplayModeChange = (event) => {
      if (event.matches) markInstalled();
    };

    window.addEventListener(INSTALL_PROMPT_AVAILABLE_EVENT, captureInstallPrompt);
    window.addEventListener(APP_INSTALLED_EVENT, markInstalled);
    captureInstallPrompt();
    if (standaloneQuery?.addEventListener) {
      standaloneQuery.addEventListener('change', handleDisplayModeChange);
    } else {
      standaloneQuery?.addListener?.(handleDisplayModeChange);
    }

    return () => {
      window.removeEventListener(INSTALL_PROMPT_AVAILABLE_EVENT, captureInstallPrompt);
      window.removeEventListener(APP_INSTALLED_EVENT, markInstalled);
      if (standaloneQuery?.removeEventListener) {
        standaloneQuery.removeEventListener('change', handleDisplayModeChange);
      } else {
        standaloneQuery?.removeListener?.(handleDisplayModeChange);
      }
    };
  });
</script>

{#if mode === 'ios'}
  <aside
    class="install-guidance panel"
    data-install-guidance
    data-platform="ios"
    role="region"
    aria-labelledby="install-guidance-title"
    aria-live="polite"
  >
    <div class="install-guidance-content">
      <h2 id="install-guidance-title">Add MH Orbs to your Home Screen</h2>
      <ol class="install-guidance-steps">
        <li>
          <span class="install-step-number" aria-hidden="true">1</span>
          <span>Tap <strong>Share</strong> in Safari.</span>
        </li>
        <li>
          <span class="install-step-number" aria-hidden="true">2</span>
          <span>Choose <strong>Add to Home Screen</strong>, then tap Add.</span>
        </li>
      </ol>
    </div>
    <div class="install-guidance-actions">
      <button class="btn btn-secondary" type="button" data-install-dismiss onclick={dismissGuidance}>Not now</button>
    </div>
  </aside>
{:else if mode === 'android'}
  <aside
    class="install-guidance panel"
    data-install-guidance
    data-platform="android"
    role="region"
    aria-labelledby="install-guidance-title"
    aria-live="polite"
  >
    <div class="install-guidance-content">
      <h2 id="install-guidance-title">Install MH Orbs</h2>
      <p>Use your browser’s install prompt. If it doesn’t open, choose Install app from the browser menu.</p>
    </div>
    <div class="install-guidance-actions">
      <button class="btn btn-primary" type="button" data-install-action onclick={requestInstall}>Install</button>
      <button class="btn btn-secondary" type="button" data-install-dismiss onclick={dismissGuidance}>Not now</button>
    </div>
  </aside>
{/if}

<style>
  .install-guidance {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
    width: min(100%, 860px);
    margin: 0 auto var(--space-3);
    padding: var(--space-4);
    box-shadow: none;
  }

  .install-guidance-content {
    min-width: 0;
    flex: 1;
  }

  .install-guidance h2 {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    letter-spacing: var(--tracking-tight);
  }

  .install-guidance p {
    margin: var(--space-2) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: var(--line-height-body);
  }

  .install-guidance-steps {
    display: grid;
    gap: var(--space-2);
    margin: var(--space-3) 0 0;
    padding: 0;
    list-style: none;
  }

  .install-guidance-steps li {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    align-items: start;
    gap: var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: var(--line-height-body);
  }

  .install-step-number {
    display: grid;
    width: 24px;
    height: 24px;
    place-items: center;
    border: 1px solid var(--color-accent-line);
    border-radius: 50%;
    color: var(--color-text-accent);
    background: var(--color-accent-soft);
    font-size: var(--font-size-xs);
    font-weight: 700;
    line-height: 1;
  }

  .install-guidance-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
  }

  .install-guidance-actions .btn {
    min-height: 48px;
  }

  @media (max-width: 520px) {
    .install-guidance {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-3);
      padding: var(--space-3);
    }

    .install-guidance-actions {
      flex-wrap: wrap;
    }
  }

  @media (forced-colors: active) {
    .install-step-number {
      border-color: CanvasText;
      color: CanvasText;
      background: Canvas;
    }
  }
</style>
