import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Like an installed app: the page itself never zooms (the graph handles its own zoom and calls
// preventDefault first). Blocks Ctrl/Cmd+wheel (trackpad pinch), Ctrl/Cmd +/−/0 and Safari's gestures.
window.addEventListener('wheel', (e) => (e.ctrlKey || e.metaKey) && e.preventDefault(), { passive: false })
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', '_'].includes(e.key)) e.preventDefault()
})
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault())

// Installed app in full screen on the desktop: html[data-fullscreen] rounds the corners of the
// screen (index.css, .app-corners). Chrome on the Mac does not report display-mode: fullscreen
// after the green button, and below the camera notch the page is shorter than the screen; so a
// window as wide as the screen without a title bar (outer height = inner height) counts too.
const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)')
const markFullscreen = () => {
  const full =
    matchMedia('(display-mode: fullscreen)').matches ||
    !!document.fullscreenElement ||
    (installed.matches && innerWidth >= screen.width && (innerHeight >= screen.height || outerHeight - innerHeight <= 1))
  document.documentElement.toggleAttribute('data-fullscreen', full && installed.matches)
}
markFullscreen()
addEventListener('resize', markFullscreen)
installed.addEventListener('change', markFullscreen)
document.addEventListener('fullscreenchange', markFullscreen)

// Installed app on the iPhone: iOS 26/27 sometimes reports a viewport shorter than the screen by
// the height of the status bar (WebKit bug 301994 and its relatives), so a fixed frame with
// inset: 0 ends above the bottom edge and the page shows through below it. The app always fills
// the whole screen there, so --app-h is the screen height (index.css, .app-frame).
const iosApp = CSS.supports('-webkit-touch-callout', 'none') && matchMedia('(display-mode: standalone)').matches
const fitScreen = () => {
  const long = Math.max(screen.width, screen.height)
  const short = Math.min(screen.width, screen.height)
  const landscape = matchMedia('(orientation: landscape)').matches
  const h = landscape ? short : long
  const gap = h - innerHeight
  // only when the app is as wide as the screen (not an iPad window) and the gap is about a status bar
  const cut = iosApp && innerWidth === (landscape ? long : short) && gap > 0 && gap <= 120
  document.documentElement.style.setProperty('--app-h', cut ? `${h}px` : '')
}
if (iosApp) {
  fitScreen()
  addEventListener('resize', fitScreen)
  visualViewport?.addEventListener('resize', fitScreen)
  matchMedia('(orientation: landscape)').addEventListener('change', fitScreen)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
