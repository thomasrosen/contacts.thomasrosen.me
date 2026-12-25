import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Folder for what only the pages next to the app need; the service worker leaves it out. */
const ownPage = (ids: string[]) =>
  ids.some((id) => /\/kalender\/|\/src\/calendar-demo\//.test(id)) ? 'kalender/' : ids.some((id) => /\/3d\/((zeit|gruppen|video|ki)\/)?index|\/src\/scene3d\/|\/splat\.js\//.test(id)) ? '3d/' : ''

/** What pdf.js loads by name when a PDF needs it: decoders of scanned pages, fonts, character maps. Under /pdf/. */
function pdfFiles(): Plugin {
  const root = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist')
  const files = ['wasm', 'standard_fonts', 'cmaps', 'iccs'].flatMap((dir) => readdirSync(path.join(root, dir)).filter((f) => !/LICENSE|quickjs/.test(f)).map((f) => `${dir}/${f}`))
  return {
    name: 'pdf-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files.find((f) => req.url?.split('?')[0] === `/pdf/${f}`)
        if (!file) return next()
        if (file.endsWith('.wasm')) res.setHeader('content-type', 'application/wasm')
        else if (file.endsWith('.js')) res.setHeader('content-type', 'text/javascript')
        res.end(readFileSync(path.join(root, file)))
      })
    },
    generateBundle() {
      if (this.environment.name !== 'client') return
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdf/${f}`, source: readFileSync(path.join(root, f)) })
    },
  }
}

/** Workers AI only runs at Cloudflare: locally only after `wrangler login`, with CLOUDFLARE_AI=1 (it uses up the real daily amount). */
const withAi = !!process.env.CLOUDFLARE_AI

/** What runs the model on this device is downloaded with it (src/model/aiLocalFiles.ts): Cloudflare takes no files over 25 MB. */
const withoutRuntime: Plugin = {
  name: 'without-webgpu-runtime',
  enforce: 'pre',
  transform: (code, id) => (id.includes('ort.webgpu.bundle') ? code.replace(/new URL\("ort-wasm-simd-threaded\.asyncify\.wasm",\s*import\.meta\.url\)/g, 'new URL("about:blank")') : undefined),
}

export default defineConfig(({ command }) => ({
  plugins: [
    pdfFiles(),
    react(),
    tailwindcss(),
    cloudflare({ config: (config) => void (command === 'serve' && !withAi && delete config.ai) }),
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
        // the calendar playground and the 3D test are pages of their own; what finds faces is big and loaded when needed
        globIgnores: ['pdf/**', 'kalender/**', 'assets/kalender/**', '3d/**', 'assets/3d/**', '**/{featworker,pairworker,picworker,track_worker}-*', '**/vision_*'],
        // reading PDFs: kept once it was needed, so documents open offline too
        runtimeCaching: [{ urlPattern: /\/(pdf\/.+|assets\/pdf\.worker.+\.mjs)$/, handler: 'CacheFirst', options: { cacheName: 'pdf-reader', cacheableResponse: { statuses: [200] } } }],
        navigateFallbackDenylist: [/^\/parties\//, /^\/api\//, /^\/kalender(\/|$)/, /^\/3d(\/|$)/],
      },
    }),
  ],
  environments: {
    client: {
      build: {
        rolldownOptions: {
          input: { index: 'index.html', kalender: 'kalender/index.html', komponenten: 'kalender/komponenten/index.html', scene3d: '3d/index.html', scene3dTimed: '3d/zeit/index.html', scene3dGroups: '3d/gruppen/index.html', scene3dVideo: '3d/video/index.html', scene3dAi: '3d/ki/index.html' },
          output: {
            entryFileNames: ({ facadeModuleId }) => `assets/${ownPage([facadeModuleId ?? ''])}[name]-[hash].js`,
            chunkFileNames: ({ moduleIds }) => `assets/${ownPage(moduleIds)}[name]-[hash].js`,
          },
        },
      },
    },
  },
  worker: { format: 'es', plugins: () => [withoutRuntime] },
  // finds its workers next to its own files, which bundling it for development would move
  optimizeDeps: { exclude: ['splat.js'] },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
}))
