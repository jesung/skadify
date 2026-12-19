// The app entry. JSX-free, so no injected JSX-runtime import can run before lockdown.
import './lockdown';
import { App } from './ui/App';
import { h, render } from 'preact';

const root = document.getElementById('app');
if (!root) throw new Error('index.html has no #app element');
render(h(App, null), root);
