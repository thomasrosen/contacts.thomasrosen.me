import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const root = path.resolve(import.meta.dirname, '..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

/** The loading screen in index.html, and what loads the app's files while its bar fills (boot-loader.js). */
export function boot(): Plugin {
  const picture = () => read('node_modules/@material-symbols/svg-400/rounded/groups-fill.svg').replace(/<svg[^>]*>/, '<svg class="splash-icon" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true">')
  return {
    name: 'boot',
    transformIndexHtml: {
      order: 'post',
      handler(html, { filename, bundle }) {
        // on Windows the name comes with other slashes than `root` has
        if (path.resolve(filename) !== path.join(root, 'index.html')) return
        const screen = `<style>${read('src/splash.css').replace(/\/\*[\s\S]*?\*\/\s*/, '')}</style>\n    <div id="splash" class="splash"><div class="splash-box">${picture()}<div class="splash-bar"><i></i></div></div></div>`
        let loader = ''
        if (bundle) {
          const take = (tag: RegExp) => {
            const urls: string[] = []
            html = html.replace(tag, (_, url: string) => (urls.push(url), ''))
            return urls
          }
          const [entry] = take(/\s*<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g)
          const modules = take(/\s*<link rel="modulepreload"[^>]*href="([^"]+)"[^>]*>/g)
          const styles = take(/\s*<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)
          const sizeOf = (url: string) => {
            const file = bundle[url.slice(1)]
            if (!file) throw new Error(`boot: ${url} is not in the build`)
            return Buffer.byteLength(file.type === 'chunk' ? file.code : file.source)
          }
          const files = [entry, ...modules, ...styles].map((url) => [url, sizeOf(url)])
          loader = `\n    <script>${read('scripts/boot-loader.js').replace('__FILES__', () => [files, styles, modules, entry].map((x) => JSON.stringify(x)).join(', '))}</script>`
        }
        return html.replace('<div id="root"></div>', (div) => `${div}\n    ${screen}${loader}`)
      },
    },
  }
}

/**
 * What the browser is told about the files of the app (Cloudflare reads `_headers`): it runs no scripts but
 * those of the app itself, shows the app in no other page, and never comes without https.
 *
 * It may ask any server over https: which one somebody signs in to is theirs to choose.
 */
export function safeHeaders(): Plugin {
  return {
    name: 'safe-headers',
    apply: 'build',
    writeBundle: {
      order: 'post',
      handler() {
        if (this.environment.name !== 'client') return
        const inline = [...read('dist/client/index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`)
        if (!inline.length) throw new Error('safe-headers: the script in index.html is not where it was')
        const near = 'http://localhost:* http://127.0.0.1:*'
        const policy = {
          'default-src': "'self'",
          'script-src': `'self' 'wasm-unsafe-eval' ${inline.join(' ')}`,
          'worker-src': "'self' blob:",
          'style-src': "'self' 'unsafe-inline'",
          'img-src': `'self' data: blob: https: ${near}`,
          'media-src': `'self' blob: https: ${near}`,
          'font-src': "'self' data: https:",
          'connect-src': `'self' data: blob: https: wss: ${near} ${near.replace(/http/g, 'ws')}`,
          'frame-src': "'self' blob:",
          'object-src': "'none'",
          'base-uri': "'none'",
          'form-action': "'self'",
          'frame-ancestors': "'self'",
        }
        const headers = {
          'Content-Security-Policy': Object.entries(policy).map((x) => x.join(' ')).join('; '),
          'Strict-Transport-Security': 'max-age=31536000',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Cross-Origin-Opener-Policy': 'same-origin',
        }
        writeFileSync(path.join(root, 'dist/client/_headers'), `/*\n${Object.entries(headers).map(([k, v]) => `  ${k}: ${v}\n`).join('')}`)
      },
    },
  }
}

/** How big each file of the app is, for the progress of an update (public/sw-progress.js). Called by workbox with all it will keep. */
export function writeSizes(entries: { url: string; revision?: string | null; size: number }[]) {
  const sizes = entries.map(({ url, revision, size }) => [revision ? `${url}?__WB_REVISION__=${revision}` : url, size])
  const [, start] = /<script>([\s\S]*?)<\/script>/.exec(read('dist/client/index.html'))!
  writeFileSync(path.join(root, 'dist/client/sw-sizes.js'), `self.FILE_SIZES = ${JSON.stringify(sizes)}\nself.START = ${JSON.stringify(start)}\n`)
}

/** With the checksum of each file, so that no other one is ever kept in its place (public/sw-check.js, also about the start page). */
export const exactly = <T extends { url: string }>(entries: T[]) =>
  entries.map((e) => (e.url.endsWith('.html') ? e : { ...e, integrity: `sha256-${createHash('sha256').update(readFileSync(path.join(root, 'dist/client', e.url))).digest('base64')}` }))
