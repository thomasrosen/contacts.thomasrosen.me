import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Kontakte',
        short_name: 'Kontakte',
        description: 'Gemeinsames Beziehungs-Adressbuch',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}'],
        navigateFallback: '/index.html',
        importScripts: ['/sw-transition.js'],
        // the calendar playground is a page of its own; what finds faces is big and loaded when needed
        globIgnores: ['kalender/**', 'assets/kalender/**', '**/vision_*'],
        navigateFallbackDenylist: [/^\/parties\//, /^\/api\//, /^\/kalender(\/|$)/],
      },
    }),
  ],
  environments: {
    client: {
      build: {
        rolldownOptions: {
          input: { index: 'index.html', kalender: 'kalender/index.html', komponenten: 'kalender/komponenten/index.html' },
          output: {
            entryFileNames: ({ facadeModuleId }) => `assets/${facadeModuleId?.includes('/kalender/') ? 'kalender/' : ''}[name]-[hash].js`,
            chunkFileNames: ({ moduleIds }) => `assets/${moduleIds.some((id) => id.includes('/src/calendar-demo/')) ? 'kalender/' : ''}[name]-[hash].js`,
          },
        },
      },
    },
  },
  worker: { format: 'es' },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
})
