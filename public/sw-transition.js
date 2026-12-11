// Loaded into the generated service worker (workbox importScripts).
// Older app versions updated silently; the current one asks first. The very first
// "asking" worker takes over immediately so that browsers stuck on an old version
// get unstuck with a single reload. Later versions wait for the user's OK.
const MARKER = 'sw-prompt-mode-v1'
self.addEventListener('install', (event) => {
  event.waitUntil(caches.has(MARKER).then((has) => (has ? undefined : self.skipWaiting())))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.open(MARKER))
})
