import '../styles/tokens.css';
import './styles.css';
import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('sandbox-app');
if (!target) throw new Error('NYC Economy Sandbox mount target is missing.');

mount(App, { target });
target.querySelector(':scope > main[role="status"]')?.remove();
