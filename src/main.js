import '../styles.css';
import '../business-finance-public/look-studio.css';
import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');
if (!target) throw new Error('MH Orbs mount target is missing.');

mount(App, { target });
