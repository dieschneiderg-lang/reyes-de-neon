import '@fontsource/russo-one/latin-400.css';
import '@fontsource/russo-one/latin-ext-400.css';
import '@fontsource-variable/exo-2/index.css';
import './ui/styles/base.css';
import { render } from 'preact';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root) render(<App />, root);
