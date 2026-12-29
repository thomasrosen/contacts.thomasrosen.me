// Loaded into the generated service worker (workbox importScripts), before sw-progress.js. While a version
// is being published, some requests are still answered by the one before, or already by the one after. For a
// file that has no such file Cloudflare gives the start page, as for any address, and says that all is well.
// Kept instead of a script it breaks the app until the next version. So a version is only installed with
// exactly its own files: workbox compares their checksums (`integrity`, scripts/boot.ts), the start page,
// into which Cloudflare writes something of its own, has to have the right script in it (START, sw-sizes.js).
{
  const load = self.fetch, match = caches.match, PAUSES = [1000, 3000, 6000]
  let installing = false
  const isPage = (url) => new URL(url).pathname.endsWith('.html')
  const isWrong = (url, res) => /\.(m?js|css|wasm)$/.test(new URL(url).pathname) && /html/.test(res.headers.get('content-type') ?? '')

  self.fetch = async (request, ...more) => {
    if (!installing) return load.call(self, request, ...more)
    for (let i = 0; ; i++) {
      try {
        const res = await load.call(self, i ? new Request(request, { cache: 'reload' }) : request, ...more)
        if (!isPage(request.url) || (await res.clone().text()).includes(self.START)) return res
        throw new Error(`Another version: ${request.url}`)
      } catch (err) {
        if (i === PAUSES.length || !navigator.onLine) throw err
        await new Promise((resolve) => setTimeout(resolve, PAUSES[i]))
      }
    }
  }

  self.addEventListener('install', (event) => {
    installing = true
    // a wrong file that was kept before this was checked is loaded again
    caches.match = async (request, options) => {
      const res = await match.call(caches, request, options)
      return res && isWrong(request.url ?? request, res) ? undefined : res
    }
    // the version that is open can't start with one: nobody can say yes there, so this one takes over
    event.waitUntil(
      (async () => {
        for (const name of (await caches.keys()).filter((n) => n.includes('precache'))) {
          const cache = await caches.open(name)
          for (const file of await cache.keys()) if (/\/(index|server\.worker|sqlite3)-/.test(file.url) && isWrong(file.url, await cache.match(file))) return self.skipWaiting()
        }
      })(),
    )
  })
  self.addEventListener('activate', () => {
    installing = false
    caches.match = match
  })
}
