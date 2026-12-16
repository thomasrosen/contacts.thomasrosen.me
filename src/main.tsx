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
// screen (index.css, .app-corners). Chrome does not always report display-mode: fullscreen for
// an app window, so a window as large as the screen counts too.
const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)')
const markFullscreen = () => {
  const full =
    matchMedia('(display-mode: fullscreen)').matches ||
    (installed.matches && innerWidth >= screen.width && innerHeight >= screen.height) ||
    !!document.fullscreenElement
  document.documentElement.toggleAttribute('data-fullscreen', full && installed.matches)
}
markFullscreen()
addEventListener('resize', markFullscreen)
installed.addEventListener('change', markFullscreen)
document.addEventListener('fullscreenchange', markFullscreen)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
