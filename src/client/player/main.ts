import { mount } from 'svelte';
import '../styles/index.css';
import App from './PlayerApp.svelte';

const target = document.getElementById('app');
if (!target) throw new Error('Thiếu #app');
mount(App, { target });
