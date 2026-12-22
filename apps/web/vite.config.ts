import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// When this build was made, for the About page.
process.env.VITE_BUILD_DATE ??= new Date().toISOString();

const noop = fileURLToPath(new URL('./src/lib/noop.ts', import.meta.url));

export default defineConfig({
  resolve: {
    // jsPDF declares optional html/svg rendering deps we never invoke in pdf.ts.
    alias: { html2canvas: noop, canvg: noop, dompurify: noop },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'MyDexPoGo',
        short_name: 'MyDexPoGo',
        description: 'Listes de Pokémon GO à partager entre amis',
        lang: 'fr',
        theme_color: '#127688',
        background_color: '#e9f4ea',
        display: 'standalone',
        start_url: '/',
        // A long press on the app's icon (Android, Chrome and Edge on computers; iOS has none).
        shortcuts: [
          { name: 'Ma dernière collection', short_name: 'Collection', url: '/lists/last', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Chercher un Pokémon', short_name: 'Chercher', url: '/dex?focus=search', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Raids du moment', short_name: 'Raids', url: '/game?tab=raids', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Mon code ami', short_name: 'Code ami', url: '/friends?qr=1', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
        ],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Keep SW precache lean (core shell + fonts only) so SW updates install fast and rarely abort on slow networks.
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        globIgnores: ['**/jspdf*.js', '**/jsQR*.js', '**/AdminPage*.js', '**/ReviewPage*.js', '**/FixGuide*.js', '**/CryQuizSheet*.js', '**/BirthIslandSheet*.js', '**/ViridianMazeSheet*.js', '**/JohtoTrialSheet*.js', '**/SinnohUndergroundSheet*.js', '**/CynthiaBattleSheet*.js', '**/SinnohDistortionSheet*.js', '**/SinnohSpearPillarSheet*.js', '**/UnovaFerrisWheelSheet*.js', '**/UnovaNsRoomSheet*.js', '**/UnovaRotationBattleSheet*.js', '**/UnovaFarewellSheet*.js', '**/VivillonMap*.js', '**/shareImage*.js', '**/qrcode*.js'],
        navigateFallbackDenylist: [/^\/api\//, /^\/assets\//, /^\/sounds\//, /^\/fonts\//],
        importScripts: ['push-sw.js'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/icons/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'app-icons', expiration: { maxEntries: 64, maxAgeSeconds: 30 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            // Small standalone egg clips stay CacheFirst with Range support; full-length Sinnoh/Unova OST MP3s
            // bypass SW interception so Safari/iOS/Chrome stream native HTTP 206 Partial Content directly from Caddy.
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/sounds/') &&
              !url.pathname.startsWith('/sounds/sinnoh/') &&
              !url.pathname.startsWith('/sounds/unova/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'egg-sounds',
              rangeRequests: true,
              expiration: { maxEntries: 32, maxAgeSeconds: 90 * 86400 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/fonts/'),
            handler: 'CacheFirst',
            options: { cacheName: 'app-fonts', expiration: { maxEntries: 16, maxAgeSeconds: 365 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'raw.githubusercontent.com' && url.pathname.includes('/ScrapedDuck/'),
            handler: 'NetworkFirst',
            options: { cacheName: 'live', networkTimeoutSeconds: 6, expiration: { maxEntries: 8 } },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'cdn.leekduck.com' || url.hostname === 'leekduck.com',
            handler: 'CacheFirst',
            options: { cacheName: 'leekduck', expiration: { maxEntries: 1000, maxAgeSeconds: 14 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            // Network first: a manager's correction shows on the next page load (the ETag makes it a cheap 304);
            // the cached copy keeps the app working offline or on a slow network.
            urlPattern: ({ url }) => url.pathname.startsWith('/api/data/') && !url.pathname.endsWith('/status'),
            handler: 'NetworkFirst',
            options: { cacheName: 'dataset', networkTimeoutSeconds: 4, expiration: { maxEntries: 4 } },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'raw.githubusercontent.com' || url.hostname === 'play.pokemonshowdown.com' || (url.hostname === 'trade.pokemongopro.com' && url.pathname.startsWith('/assets/')),
            handler: 'CacheFirst',
            options: { cacheName: 'sprites', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url }) => url.hostname.endsWith('.basemaps.cartocdn.com'),
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 600, maxAgeSeconds: 14 * 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  // API_URL lets the test suite point the dev server or the production preview at a throwaway API.
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false } },
  },
});
