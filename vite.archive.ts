import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'

const { locales } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'src/i18n/texts.json'), 'utf8')) as { locales: string[] }

/** The archive for a computer at home (src/archive): one file that only needs Node, `dist-archive/contacts-archiv.mjs`. */
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  ssr: { noExternal: true },
  publicDir: false,
  build: {
    ssr: 'src/archive/main.ts',
    target: 'node22',
    outDir: 'dist-archive',
    minify: false,
    rolldownOptions: {
      // `ws` is quicker with these two, but does not need them
      external: ['bufferutil', 'utf-8-validate'],
      output: {
        format: 'esm',
        entryFileNames: 'contacts-archiv.mjs',
        codeSplitting: false,
        // the language has to be known before anything else is read (src/i18n/locale.ts)
        banner: `#!/usr/bin/env node\nglobalThis.name = ${JSON.stringify(locales)}.find((l) => (process.env.CONTACTS_LANG || process.env.LC_ALL || process.env.LANG || '').toLowerCase().startsWith(l.slice(0, 2))) || 'en-GB'`,
      },
    },
  },
})
