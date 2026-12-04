export const INSTALL_PROMPT_AVAILABLE_EVENT = 'mh-orbs:install-prompt-available';
export const APP_INSTALLED_EVENT = 'mh-orbs:app-installed';

let pendingInstallPrompt = null;
let appInstalled = false;
let installPromptAttempted = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault?.();
    if (appInstalled || installPromptAttempted) return;

    pendingInstallPrompt = event;
    window.dispatchEvent(new window.Event(INSTALL_PROMPT_AVAILABLE_EVENT));
  });

  window.addEventListener('appinstalled', () => {
    pendingInstallPrompt = null;
    appInstalled = true;
    window.dispatchEvent(new window.Event(APP_INSTALLED_EVENT));
  });
}

export function consumeInstallPrompt() {
  const event = pendingInstallPrompt;
  pendingInstallPrompt = null;
  return event;
}

export function isAppInstalled() {
  return appInstalled;
}

export function hasInstallPromptBeenAttempted() {
  return installPromptAttempted;
}

export function markInstallPromptAttempted() {
  installPromptAttempted = true;
  pendingInstallPrompt = null;
}
