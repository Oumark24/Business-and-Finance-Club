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

const target = document.getElementById('app');
if (!target) throw new Error('MH Orbs mount target is missing.');

mount(App, { target });
target.querySelector(':scope > main[role="status"]')?.remove();
initMotionEnhancements();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* Offline support is an enhancement; ignore registration failures. */
    });
  });
}
