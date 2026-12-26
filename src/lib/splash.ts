/** Takes away the loading screen of index.html (scripts/boot.ts): there is something to see now. */
export function endSplash() {
  const splash = document.getElementById('splash')
  if (!splash || splash.dataset.done === '') return
  splash.dataset.done = ''
  setTimeout(() => splash.remove(), 300)
}
