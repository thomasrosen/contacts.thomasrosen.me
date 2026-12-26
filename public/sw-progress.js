// Loaded into the generated service worker (workbox importScripts). While a new version is being
// downloaded it tells the open pages how far it is (src/model/appUpdate.ts).
// FILE_SIZES: [key in the cache, bytes] of every file, written by the build (scripts/boot.ts).
importScripts('/sw-sizes.js')
{
  const load = self.fetch
  self.addEventListener('install', () => {
    const channel = new BroadcastChannel('app-update')
    let loaded = 0, last = 0
    // only what this device doesn't have yet is downloaded
    const total = (async () => {
      const kept = new Set()
      for (const name of await caches.keys()) if (name.includes('precache')) for (const { url } of await (await caches.open(name)).keys()) kept.add(url)
      return self.FILE_SIZES.reduce((sum, [key, size]) => (kept.has(new URL(key, self.location.origin).href) ? sum : sum + size), 0)
    })()
    const tell = async () => channel.postMessage({ loaded, total: await total })
    void tell()
    self.fetch = async (...args) => {
      const res = await load(...args)
      void count(res.clone()).catch(() => {})
      return res
    }
    async function count(res) {
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        loaded += value.length
        if (Date.now() - last < 80) continue
        last = Date.now()
        void tell()
      }
      void tell()
    }
  })
  self.addEventListener('activate', () => (self.fetch = load))
}
