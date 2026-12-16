import '@fontsource/russo-one/latin-400.css';
import '@fontsource/russo-one/latin-ext-400.css';
import '@fontsource-variable/exo-2/index.css';
import './ui/styles/base.css';

// Punto de entrada. La app real (src/ui/app.tsx) se monta aquí en la fase de integración.
const root = document.getElementById('app');
if (root) {
  root.innerHTML = '<div class="app-shell" style="align-items:center;justify-content:center"><h1 class="display neon-text-cyan" style="font-size:var(--fs-3xl)">Reyes de Neón</h1></div>';
}
