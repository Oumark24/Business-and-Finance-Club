import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/shell.css';
import '../styles/components.css';
import '../styles/pages.css';
import '../styles/responsive.css';
import '../styles/motion.css';
import '../styles/accessibility.css';
import './styles.css';
import { applyResolvedMode, resolveSystemMode, watchSystemMode } from '../features/look-studio/system-mode.js';
import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('sandbox-app');
if (!target) throw new Error('NYC Economy Sandbox mount target is missing.');

const syncSystemMode = (mode = resolveSystemMode(document)) => {
  applyResolvedMode(document.documentElement, mode);
};
syncSystemMode();
watchSystemMode(document, syncSystemMode);

mount(App, { target });
target.querySelector(':scope > main[role="status"]')?.remove();
