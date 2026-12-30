import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'

const { locales } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'src/i18n/texts.json'), 'utf8')) as { locales: string[] }

/** The files the app for the computer loads (src/desktop): `vite build --config vite.desktop.ts --mode app | preload`, see scripts/desktop.ts. */
export default defineConfig(({ mode }) => ({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  ssr: { noExternal: true },
  publicDir: false,
  build: {
    ssr: `src/desktop/${mode === 'preload' ? 'preload' : 'main'}.ts`,
    target: 'node24',
    outDir: 'dist-desktop',
    emptyOutDir: false,
    minify: false,
    rolldownOptions: {
      external: ['electron'],
      output: {
        format: 'cjs',
        entryFileNames: mode === 'preload' ? 'preload.cjs' : 'app.cjs',
        codeSplitting: false,
        // as in vite.archive.ts
        banner: mode === 'preload' ? '' : `globalThis.name = ${JSON.stringify(locales)}.find((l) => (process.env.CONTACTS_LANG || require('electron').app.getPreferredSystemLanguages()[0] || '').toLowerCase().startsWith(l.slice(0, 2))) || 'en-GB'`,
      },
    },
  },
}))
