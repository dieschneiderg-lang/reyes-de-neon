import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// base './' → rutas relativas: la misma build sirve en la raíz de un dominio
// o en una subcarpeta de GitHub Pages (usuario.github.io/repo/).
export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Reyes de Neón',
        short_name: 'Reyes de Neón',
        description: 'Ajedrez relámpago en una arena de neón. Reta a tus amigos con un link o practica contra el bot.',
        lang: 'es',
        dir: 'ltr',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#04050d',
        theme_color: '#070916',
        categories: ['games'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Todo el juego queda disponible sin conexión (el bot funciona offline).
        // Los ejercicios de práctica (puzzles/*.json, ~3,4 MB en total, ~270 KB por archivo) también:
        // se practica sin conexión. Ningún archivo pasa del límite por defecto de 2 MB.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}', 'puzzles/*.json', 'openings/*.json'],
        // Solo se precargan las fuentes latinas: el juego está en español.
        // Stockfish (nivel 5, ~2 MB) no se precarga: se descarga al primer uso y se guarda (abajo).
        globIgnores: ['**/*cyrillic*', '**/*vietnamese*', '**/*greek*', '**/stockfish/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/stockfish/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'rdn-stockfish',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: 'index.html',
      },
      devOptions: { enabled: false },
    }),
  ],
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
