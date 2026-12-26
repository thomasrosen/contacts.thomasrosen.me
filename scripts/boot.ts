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
        if (filename !== path.join(root, 'index.html')) return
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

/** How big each file of the app is, for the progress of an update (public/sw-progress.js). Called by workbox with all it will keep. */
export function writeSizes(entries: { url: string; revision?: string | null; size: number }[]) {
  const sizes = entries.map(({ url, revision, size }) => [revision ? `${url}?__WB_REVISION__=${revision}` : url, size])
  writeFileSync(path.join(root, 'dist/client/sw-sizes.js'), `self.FILE_SIZES = ${JSON.stringify(sizes)}\n`)
}
