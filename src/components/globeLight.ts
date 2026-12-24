import type { Map as MLMap } from 'maplibre-gl'
import { isDark, onDarkChange } from '@/hooks/useDark'

/*
 * Light on the globe, drawn with CSS instead of MapLibre's atmosphere (whose glow is a thin,
 * hard band): a soft halo in space behind the globe, and over the globe a gentle darkening
 * towards the edge with a faint rim of light. Both follow the globe's size on screen and fade
 * out when zoomed in (then the globe fills the screen anyway).
 */
export function globeLight(map: MLMap) {
  const halo = document.createElement('div')
  const shade = document.createElement('div')
  for (const el of [halo, shade]) Object.assign(el.style, { position: 'absolute', inset: '0', pointerEvents: 'none' })
  const canvas = map.getCanvas()
  // halo behind the canvas (space is transparent there), shade above it but below the pins
  canvas.before(halo)
  canvas.after(shade)

  const update = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    const zoom = map.getZoom()
    // tilted, the globe is no circle around the middle any more
    const fade = Math.max(0, Math.min(1, (6 - zoom) / 2) - map.getPitch() / 20)
    halo.style.opacity = shade.style.opacity = String(fade)
    if (!fade || !w || !h) return
    // globe radius in px: from how far one hundredth of a degree reaches at the centre
    const c = map.getCenter()
    // the centre on screen (not the middle of the canvas: the map is padded beside the list)
    const a = map.project(c), b = map.project([c.lng, Math.min(c.lat + 0.01, 89.99)])
    const R = Math.hypot(a.x - b.x, a.y - b.y) / ((0.01 * Math.PI) / 180)
    // the visible disc is a bit smaller (perspective camera): focal length f, centre at f + R
    const fov = ((map.getVerticalFieldOfView?.() ?? 36.87) * Math.PI) / 180
    const f = h / 2 / Math.tan(fov / 2)
    const r = f * Math.tan(Math.asin(Math.min(1, R / (f + R))))
    const at = `circle at ${a.x}px ${a.y}px`
    const px = (k: number) => `${(r * k).toFixed(1)}px`
    const dark = isDark()
    const glow = dark ? '96 140 230' : '150 195 255'
    halo.style.background = `radial-gradient(${at}, rgb(${glow} / 0.55) ${px(0.98)}, rgb(${glow} / 0.32) ${px(1.04)}, rgb(${glow} / 0.16) ${px(1.12)}, rgb(${glow} / 0.06) ${px(1.25)}, transparent ${px(1.5)})`
    const rim = dark ? '120 165 255' : '200 225 255'
    shade.style.background = [
      // faint rim of light just inside the edge (atmosphere seen from the side)
      `radial-gradient(${at}, transparent ${px(0.86)}, rgb(${rim} / ${dark ? 0.22 : 0.4}) ${px(0.995)}, transparent ${px(1.001)})`,
      // the globe gets darker towards its edge, softly
      `radial-gradient(${at}, transparent ${px(0.45)}, rgb(0 0 0 / ${dark ? 0.16 : 0.07}) ${px(0.8)}, rgb(0 0 0 / ${dark ? 0.38 : 0.2}) ${px(0.995)}, transparent ${px(1.001)})`,
    ].join(', ')
  }
  update()
  map.on('move', update)
  map.on('resize', update)
  const off = onDarkChange(update)
  return () => {
    off()
    map.off('move', update)
    map.off('resize', update)
    halo.remove()
    shade.remove()
  }
}
