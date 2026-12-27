import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin, type UserConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { boot, writeSizes } from './scripts/boot.ts'
import { scan } from './scripts/scan.ts'

/** Folder for what only the pages next to the app need; the service worker leaves it out. */
const ownPage = (ids: string[]) =>
  ids.some((id) => /\/3d\/((zeit|gruppen|video|ki)\/)?index|\/src\/scene3d\/|\/splat\.js\//.test(id)) ? '3d/' : ''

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
  plugins: [components(), react(), tailwindcss()],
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
    boot(),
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
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}'],
        navigateFallback: '/index.html',
        importScripts: ['/sw-transition.js', '/sw-progress.js'],
        manifestTransforms: [(manifest) => (writeSizes(manifest), { manifest })],
        // the 3D test is a page of its own; what finds faces is big and loaded when needed
        globIgnores: ['pdf/**', '3d/**', 'assets/3d/**', '**/{featworker,pairworker,picworker,track_worker}-*', '**/vision_*'],
        // reading PDFs: kept once it was needed, so documents open offline too
        runtimeCaching: [{ urlPattern: /\/(pdf\/.+|assets\/pdf\.worker.+\.mjs)$/, handler: 'CacheFirst', options: { cacheName: 'pdf-reader', cacheableResponse: { statuses: [200] } } }],
        navigateFallbackDenylist: [/^\/parties\//, /^\/api\//, /^\/3d(\/|$)/, /^\/components(\/|$)/, /^\/oauth\//, /^\/mcp$/, /^\/\.well-known\//],
      },
    }),
  ],
  environments: {
    client: {
      build: {
        rolldownOptions: {
          input: { index: 'index.html', scene3d: '3d/index.html', scene3dTimed: '3d/zeit/index.html', scene3dGroups: '3d/gruppen/index.html', scene3dVideo: '3d/video/index.html', scene3dAi: '3d/ki/index.html' },
          output: {
            entryFileNames: ({ facadeModuleId }) => `assets/${ownPage([facadeModuleId ?? ''])}[name]-[hash].js`,
            chunkFileNames: ({ moduleIds }) => `assets/${ownPage(moduleIds)}[name]-[hash].js`,
          },
        },
      },
    },
  },
  // finds its workers next to its own files, which bundling it for development would move
  optimizeDeps: { exclude: ['splat.js'] },
}))
