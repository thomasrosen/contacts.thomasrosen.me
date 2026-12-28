import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './components/calendar/calendar.css'
import App from './App.tsx'
import { noAutofill } from './lib/noAutofill'
import { watchSeen } from './lib/seen'
import { endSplash } from './lib/splash'
import { watchForUpdates } from './model/appUpdate'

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

noAutofill()
watchSeen()
if (import.meta.env.PROD) void watchForUpdates()
// whatever keeps the app from getting ready: what there is can be seen then
setTimeout(endSplash, 20_000)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
