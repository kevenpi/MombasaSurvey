import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

const API_TARGET = process.env.VITE_API_PROXY || 'http://localhost:4000';

export default defineConfig({
  resolve: { alias: { '@shared': path.resolve(__dirname, '../shared') } },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: { '/api': { target: API_TARGET, changeOrigin: false } },
  },
  preview: { proxy: { '/api': { target: API_TARGET } } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['assets/*.svg', 'icons/*.png'],
      devOptions: { enabled: true, type: 'module', navigateFallback: 'index.html' },
      manifest: {
        name: 'Mombasa County Health – Service Improvement & Rewards',
        short_name: 'CHSIRS',
        description: 'Anonymous staff survey, patient feedback and facility scorecards – Mombasa County Department of Health',
        theme_color: '#333e37',
        background_color: '#f5f5f2',
        display: 'standalone',
        start_url: '/',
        lang: 'en',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Facility list & active cycle: usable offline at rural dispensaries.
            urlPattern: ({ url }) => url.pathname === '/api/facilities' || url.pathname === '/api/cycle',
            handler: 'NetworkFirst',
            options: { cacheName: 'chsirs-reference', networkTimeoutSeconds: 4, expiration: { maxEntries: 10, maxAgeSeconds: 30 * 86400 } },
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
