import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin, type UserConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { boot, exactly, safeHeaders, writeSizes } from './scripts/boot.ts'
import { changelog } from './scripts/changelog.ts'
import { scan } from './scripts/scan.ts'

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

/** `virtual:components`: what the page /components/ shows, read from the code as it is now. */
function components(): Plugin {
  const name = 'virtual:components', id = `\0${name}`
  return {
    name: 'components',
    enforce: 'pre',
    resolveId: (source) => (source === name ? id : undefined),
    load(x) {
      if (x === id) return `export default ${JSON.stringify(scan(import.meta.dirname))}`
    },
    handleHotUpdate({ file, server }) {
      const module = /\/src\/components\/.+\.tsx?$/.test(file) && server.moduleGraph.getModuleById(id)
      if (module) server.moduleGraph.invalidateModule(module)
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

const shared = {
  // it finds its wasm beside itself
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es', plugins: () => [withoutRuntime] },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
} satisfies UserConfig

/**
 * The page /components/ (`vite build --mode components`, after the app). It is built on its own because
 * it loads every component by itself, which would cut the files of the app into many small ones.
 */
// models and fonts are the same files the app has
const assetFileNames = ({ names }: { names: string[] }) => `assets/${/\.(css|webp)$/.test(names[0] ?? '') ? 'components/' : ''}[name]-[hash][extname]`
const componentsPage: UserConfig = {
  ...shared,
  worker: { ...shared.worker, rolldownOptions: { output: { assetFileNames } } },
  plugins: [components(), changelog(), react(), tailwindcss()],
  publicDir: false,
  build: {
    outDir: 'dist/client',
    emptyOutDir: false,
    assetsDir: 'assets/components',
    rolldownOptions: { input: { index: 'components/index.html', glass: 'components/glass/index.html' }, output: { assetFileNames } },
  },
}

export default defineConfig(({ command, mode }) => mode === 'components' && command === 'build' ? componentsPage : ({
  ...shared,
  plugins: [
    pdfFiles(),
    components(),
    changelog(),
    boot(),
    safeHeaders(),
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
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icons/192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/mono.png', sizes: '512x512', type: 'image/png', purpose: 'monochrome' },
        ],
      },
      workbox: {
        // sqlite3: the database, without which nothing opens
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}', '**/sqlite3*.wasm'],
        navigateFallback: '/index.html',
        importScripts: ['/sw-transition.js', '/sw-check.js', '/sw-progress.js'],
        manifestTransforms: [(manifest) => (writeSizes(manifest), { manifest: exactly(manifest) })],
        // the app itself, with the texts and help of all languages, is one file of about 4.6 MB; the limit is
        // 2 MB unless said otherwise, and a file over it would be missing offline
        maximumFileSizeToCacheInBytes: 8_000_000,
        // what finds faces is big and loaded when needed
        globIgnores: ['pdf/**', '**/vision_*'],
        // reading PDFs: kept once it was needed, so documents open offline too
        runtimeCaching: [{ urlPattern: /\/(pdf\/.+|assets\/pdf\.worker.+\.mjs)$/, handler: 'CacheFirst', options: { cacheName: 'pdf-reader', cacheableResponse: { statuses: [200] } } }],
        navigateFallbackDenylist: [/^\/parties\//, /^\/api\//, /^\/components(\/|$)/, /^\/oauth\//, /^\/mcp$/, /^\/\.well-known\//],
      },
    }),
  ],
}))
