import { mount } from 'svelte';
// Load shared foundations before feature and component rules.
import './styles/base.css';
import './styles/components.css';
import App from './app/App.svelte';
import './styles/iwant-visual.css';
import { applyAppearance, readAppearance } from './features/appearance/preferences.ts';
import { installReleaseRecovery } from './app/release-recovery.ts';

installReleaseRecovery();
applyAppearance(readAppearance().appearance);
const target = document.getElementById('app');
if (target) mount(App, { target });
