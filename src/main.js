import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/pages.css';
import './styles/look-studio.css';
import './styles/responsive.css';
import './styles/motion.css';
import './styles/accessibility.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { initMotionEnhancements } from './features/motion/enhance.js';
import { initButtonFeedback } from './features/interaction/button-state.js';
import { initToastFeedback } from './features/interaction/toast.js';

document.documentElement.dataset.platform =
  /android/i.test(navigator.userAgent) ? 'android' : 'ios';

const target = document.getElementById('app');
if (!target) throw new Error('MH Orbs mount target is missing.');

mount(App, { target });
target.querySelector(':scope > main[role="status"]')?.remove();
initMotionEnhancements();
initButtonFeedback();
initToastFeedback();

if ('serviceWorker' in navigator) {
  const hadControllerOnLoad = Boolean(navigator.serviceWorker.controller);
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) {
          window.dispatchEvent(new CustomEvent('mh-orbs:sw-update-ready'));
        }
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              window.dispatchEvent(new CustomEvent('mh-orbs:sw-update-ready'));
            }
          });
        });
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (hadControllerOnLoad) {
            window.dispatchEvent(new CustomEvent('mh-orbs:sw-controller-changed'));
          }
        });
      })
      .catch((error) => {
        console.warn('MH Orbs: service worker unavailable; running online-only.', error);
      });
  });
}
