import { mount } from 'svelte';
import './styles/base.css';
import './styles/tokens.css';
import App from './app/App.svelte';
import './styles/controls.css';
import './styles/wishlists.css';
import './styles/history.css';
import './styles/sheets.css';
import './styles/glam.css';
import './styles/brut.css';
import './styles/gift-order.css';
import { applyDesign, initialDesign } from './features/appearance/preferences.ts';
import { installReleaseRecovery } from './app/release-recovery.ts';

installReleaseRecovery();
applyDesign(initialDesign ?? 'glam');
const target = document.getElementById('app');
if (target) mount(App, { target });
