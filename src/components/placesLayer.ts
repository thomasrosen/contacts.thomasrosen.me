import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import { isDark, onDarkChange } from '@/hooks/useDark'
import type { LngLat } from '@/model/geoData'
import { COLORS, DARK_COLORS, FONT } from './mapStyle'

/** A place as the big map draws it. `beside`: people are on the same spot, so it goes above them. */
export type PlaceSpotFeature = { id: string; at: LngLat; emoji: string; name: string; selected: boolean; past: boolean; /** only roughly there */ rough: boolean; beside: boolean }

const LAYER = 'place-spots'
const SIZE = 30
const PIN = '📍'

/** The emoji on a white (dark mode: grey) disc, as a picture for the map. */
function disc(emoji: string, dark: boolean, rough: boolean) {
  const ratio = 3, r = SIZE / 2, pad = 4, full = SIZE + 2 * pad
  const c = document.createElement('canvas')
  c.width = c.height = full * ratio
  const x = c.getContext('2d')!
  x.scale(ratio, ratio)
  if (!rough) {
    x.shadowColor = 'rgba(0,0,0,.35)'
    x.shadowBlur = 3 * ratio
    x.shadowOffsetY = ratio
  }
  x.fillStyle = rough ? (dark ? 'rgba(72,72,74,.6)' : 'rgba(255,255,255,.6)') : dark ? '#48484a' : '#fff'
  x.beginPath()
  x.arc(full / 2, full / 2, r, 0, 2 * Math.PI)
  x.fill()
  x.shadowColor = 'transparent'
  if (rough) {
    // a dashed edge: somewhere around here
    x.strokeStyle = dark ? '#aeaeb2' : '#8e8e93'
    x.lineWidth = 1.5
    x.setLineDash([3.5, 3])
    x.stroke()
    x.setLineDash([])
    x.globalAlpha = 0.75
  }
  x.font = `${SIZE * 0.56}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
  x.textAlign = 'center'
  x.textBaseline = 'alphabetic'
  // by its real size: emojis sit differently in every font
  const m = x.measureText(emoji)
  x.fillText(emoji, full / 2, full / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  return { data: x.getImageData(0, 0, c.width, c.height), ratio }
}

/** The places on the big map: drawn by the map itself (there can be thousands), crowded ones appear when zoomed in. */
export function placesLayer(map: MLMap, onOpen: (id: string) => void) {
  map.addSource(LAYER, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  const colors = () => (isDark() ? DARK_COLORS : COLORS)
  map.addLayer({
    id: LAYER,
    type: 'symbol',
    source: LAYER,
    minzoom: 4,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 4, ['case', ['get', 'selected'], 1, 0.6], 13, ['case', ['get', 'selected'], 1.3, 0.85], 16, ['case', ['get', 'selected'], 1.4, 1]],
      'icon-offset': ['case', ['get', 'beside'], ['literal', [0, -46]], ['literal', [0, 0]]],
      'icon-padding': 1,
      // zoomed in to a few streets none is left out
      'icon-overlap': ['step', ['zoom'], 'never', 15, 'always'],
      // first come, first served: those with only one possible place for their name go first
      'symbol-sort-key': ['case', ['get', 'selected'], 0, ['get', 'beside'], 1, ['get', 'past'], 3, 2],
      'text-field': ['step', ['zoom'], '', 14, ['get', 'name']],
      'text-font': FONT,
      'text-size': 12,
      'text-max-width': 9,
      'text-optional': true,
      // to the side when there is no room below
      'text-variable-anchor-offset': ['case', ['get', 'beside'], ['literal', ['left', [1.6, -3.7]]], ['literal', ['top', [0, 1.5], 'left', [1.6, 0], 'right', [-1.6, 0]]]],
      'text-justify': 'auto',
    },
    paint: { 'text-color': colors().text, 'text-halo-color': colors().halo, 'text-halo-width': 1.5, 'icon-opacity': ['case', ['all', ['get', 'past'], ['!', ['get', 'selected']]], 0.55, 1] },
  })
  const icon = (emoji: string, dark: boolean, rough: boolean) => {
    const name = `place:${dark ? 'd' : 'l'}${rough ? '~' : ''}:${emoji}`
    if (!map.hasImage(name)) {
      const { data, ratio } = disc(emoji, dark, rough)
      map.addImage(name, data, { pixelRatio: ratio })
    }
    return name
  }
  map.on('click', LAYER, (e) => {
    const id = e.features?.[0]?.properties.id as string | undefined
    if (id && !e.defaultPrevented) onOpen(id)
  })
  map.on('mouseenter', LAYER, () => void (map.getCanvas().style.cursor = 'pointer'))
  map.on('mouseleave', LAYER, () => void (map.getCanvas().style.cursor = ''))

  let shown: PlaceSpotFeature[] = []
  const draw = () => {
    const dark = isDark()
    ;(map.getSource(LAYER) as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: shown.map(({ at, emoji, ...p }) => ({ type: 'Feature', properties: { ...p, icon: icon(emoji || PIN, dark, p.rough) }, geometry: { type: 'Point', coordinates: at } })),
    })
  }
  const offDark = onDarkChange(() => {
    map.setPaintProperty(LAYER, 'text-color', colors().text)
    map.setPaintProperty(LAYER, 'text-halo-color', colors().halo)
    draw()
  })
  return {
    set(features: PlaceSpotFeature[]) {
      shown = features
      draw()
    },
    stop: offDark,
  }
}
