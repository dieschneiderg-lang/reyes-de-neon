import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// base './' → rutas relativas: la misma build sirve en la raíz de un dominio
// o en una subcarpeta de GitHub Pages (usuario.github.io/repo/).
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  worker: {
    format: 'es',
  },
  server: {
    host: true,
  },
  preview: {
    host: true,
  },
});
