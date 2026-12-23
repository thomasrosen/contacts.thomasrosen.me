import type { FeatureCollection } from 'geojson'
import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap, SourceSpecification, StyleSpecification } from 'maplibre-gl'
import { isDark, onDarkChange } from '@/hooks/useDark'
import landColors from '@/model/land-colors.png'
import satellite from '@/model/satellite.webp'
import { geoEntries } from '@/model/geoCache'
import { decode, entryFeatures, type DrawFeature, type LngLat } from '@/model/geoData'
import world from '@/model/world.json'

/*
 * How the map looks (roughly like Apple Maps): light land, soft blue water, green parks, white
 * streets, yellow motorways, dashed country borders. Everything comes from data on this device:
 * the continents (Natural Earth, bundled) and the places in the cache (geoCache.ts). No tiles,
 * no glyph server: labels are drawn with the system font.
 */

export const COLORS = {
  space: '#03050c',
  water: '#94c8ec',
  land: '#f3f1ec',
  /** the land when zoomed in close (satellite gone): plain and quiet, like the ground of the towns */
  landNear: '#f0efec',
  urban: '#ebe7df',
  park: '#c9e8b6',
  forest: '#bddfa6',
  building: '#e4e0d8',
  buildingLine: '#d2ccc2',
  road: '#ffffff',
  roadCase: '#dcd7ce',
  motorway: '#fcd277',
  motorwayCase: '#e3ad4b',
  trunk: '#fde5a1',
  trunkCase: '#e8c46c',
  border: '#9d90c4',
  outline: '#bdb6aa',
  text: '#3c3c43',
  textMuted: '#6e6e73',
  halo: 'rgba(255,255,255,0.9)',
  waterText: '#4a7fb0',
  waterHalo: 'rgba(255,255,255,0.6)',
  parkText: '#4f7a3a',
  countryText: '#7a6f9e',
  focus: '#ff9f0a',
  focusFill: '#ffd9a0',
  /** the coloured land picture (land-colors.webp) on top of the land, see layers() */
  texOpacity: 0.55,
  texBrightnessMin: 0,
  texBrightnessMax: 1,
  texSaturation: 0,
  /** the satellite picture (satellite.webp) when zoomed in */
  satOpacity: 0.5,
  satBrightnessMin: 0.2,
  satBrightnessMax: 1,
  satSaturation: 0.25,
}
type Palette = typeof COLORS

/** Dark mode (system setting): dark land, deep blue water, dimmed streets, light labels. */
export const DARK_COLORS: Palette = {
  space: '#03050c',
  water: '#0f2446',
  land: '#3a423e',
  landNear: '#2a2b2f',
  urban: '#333438',
  park: '#263a2b',
  forest: '#233528',
  building: '#3b3c41',
  buildingLine: '#4a4b50',
  road: '#4d4e54',
  roadCase: '#2c2d31',
  motorway: '#a07a37',
  motorwayCase: '#6e5425',
  trunk: '#857048',
  trunkCase: '#5a4b2f',
  border: '#8a80b8',
  outline: '#5d5953',
  text: '#e5e5ea',
  textMuted: '#a1a1a6',
  halo: 'rgba(0,0,0,0.7)',
  waterText: '#80b2e0',
  waterHalo: 'rgba(0,0,0,0.5)',
  parkText: '#8fbf78',
  countryText: '#b3a9db',
  focus: '#ff9f0a',
  focusFill: '#7a521a',
  texOpacity: 0.8,
  texBrightnessMin: 0.04,
  texBrightnessMax: 0.7,
  texSaturation: 0.15,
  satOpacity: 0.6,
  satBrightnessMin: 0,
  satBrightnessMax: 0.75,
  satSaturation: -0.1,
}
/*
 * land-colors.png: Natural Earth II (public domain, naturalearthdata.com), 36 × 36 pixels in Web
 * Mercator (~2 KB): the average colour of the land per pixel, spread into the sea. Drawn smoothly
 * under an ocean shape (world minus land), so it only shows on the land and the coasts stay sharp.
 *
 * satellite.webp: NASA Blue Marble Next Generation (August 2004, public domain; via NASA GIBS),
 * 4096 × 4096 in Web Mercator (~5–10 km per pixel), sea flattened to one colour; ~660 KB.
 */
const MAX_LAT = 85.0511287798
/** zoom levels where the satellite picture fades in (from the globe) and out again (close up) */
const SAT_IN: [number, number] = [2.2, 3.6]
const SAT_OUT: [number, number] = [7, 8.5]
export const FONT = ['system-ui', 'Geist Variable', 'sans-serif']

// ---------------------------------------------------------------- data

let worldCache: { sea: DrawFeature[]; lakes: DrawFeature[] } | null = null
/**
 * The sea (world minus land, cut into 30° cells so every piece is simple to draw) and the big
 * lakes. The land is everything else: a plain rectangle under the sea.
 */
function worldFeatures() {
  if (worldCache) return worldCache
  const w = world as unknown as { p: number; sea: number[][][]; lakes: number[][][] }
  // on the globe MapLibre stretches whatever touches the edge of the map (±85.05°) to the pole:
  // right for the Arctic sea, but the Ross Sea (down to -85.06°) cut a wedge into Antarctica
  const south = -MAX_LAT + 0.1
  const ring = (r: number[]): LngLat[] => decode(r, w.p).map(([x, y]) => [x, Math.max(south, y)])
  const poly = (rings: number[][]): DrawFeature => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: rings.map(ring) } })
  worldCache = { sea: w.sea.map(poly), lakes: w.lakes.map(poly) }
  return worldCache
}
const LAND_RECT: DrawFeature = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [[[-180, -MAX_LAT], [180, -MAX_LAT], [180, MAX_LAT], [-180, MAX_LAT], [-180, -MAX_LAT]]] },
} as DrawFeature

/**
 * A picture of the whole world in Web Mercator, as the one tile of zoom 0 (used at every zoom).
 * Not an image source: on the globe MapLibre stretches only tiles to the poles (beyond ±85°);
 * an image source stops there and left a hole over Antarctica.
 */
const worldPicture = (url: string): SourceSpecification => ({ type: 'raster', tiles: [new URL(url, location.href).href], tileSize: 512, minzoom: 0, maxzoom: 0 })

const fc = (features: unknown[]) => ({ type: 'FeatureCollection' as const, features }) as FeatureCollection

/** All shapes of all cached places, and a label point per place. */
export function placeData() {
  const shapes: DrawFeature[] = []
  const labels: { type: 'Feature'; properties: Record<string, string>; geometry: { type: 'Point'; coordinates: LngLat } }[] = []
  for (const e of geoEntries().values()) {
    if (e.missing) continue
    shapes.push(...entryFeatures(e))
    if (e.kind !== 'house' && e.kind !== 'street') labels.push({ type: 'Feature', properties: { name: e.name, kind: e.kind, key: e.key }, geometry: { type: 'Point', coordinates: e.center } })
  }
  return { shapes: fc(shapes), labels: fc(labels) }
}

// ---------------------------------------------------------------- style

const is = (c: string): ExpressionSpecification => ['==', ['get', 'c'], c]
const kindIs = (k: string): ExpressionSpecification => ['==', ['get', 'kind'], k]
const zoomed = (stops: [number, number][]): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops.flat()] as ExpressionSpecification

function layers(focus: string | null, COLORS: Palette): LayerSpecification[] {
  const focused: ExpressionSpecification = ['all', ['==', ['get', 'key'], focus ?? ''], ['get', 'main']]
  const road = (s: string[]): ExpressionSpecification => ['all', is('road'), ['in', ['get', 's'], ['literal', s]]]
  const out: LayerSpecification[] = [
    { id: 'water-bg', type: 'background', paint: { 'background-color': COLORS.water } },
    // the land turns a plain grey when zoomed in, so towns and streets stand on a quiet ground
    { id: 'land', type: 'fill', source: 'world-land', paint: { 'fill-color': ['interpolate', ['linear'], ['zoom'], SAT_OUT[0], COLORS.land, SAT_OUT[1], COLORS.landNear], 'fill-antialias': false } },
    // colour of the land seen from far away (green forests, yellow deserts, white ice): a tiny
    // blurred picture; stays under the satellite picture so the land keeps its colours, and
    // fades out with it when zoomed in close
    {
      id: 'land-colors',
      type: 'raster',
      source: 'land-colors',
      maxzoom: SAT_OUT[1],
      paint: {
        'raster-opacity': ['interpolate', ['linear'], ['zoom'], SAT_OUT[0], COLORS.texOpacity, SAT_OUT[1], 0],
        'raster-brightness-min': COLORS.texBrightnessMin,
        'raster-brightness-max': COLORS.texBrightnessMax,
        'raster-saturation': COLORS.texSaturation,
        'raster-resampling': 'linear',
        'raster-fade-duration': 0,
      },
    },
    // satellite colours in between (a country or a region: mountains, forests, deserts), to find
    // your way; gone again when zoomed in close, where its 5–10 km pixels only look smudgy
    {
      id: 'satellite',
      type: 'raster',
      source: 'satellite',
      minzoom: SAT_IN[0],
      maxzoom: SAT_OUT[1],
      paint: {
        'raster-opacity': ['interpolate', ['linear'], ['zoom'], SAT_IN[0], 0, SAT_IN[1], COLORS.satOpacity, SAT_OUT[0], COLORS.satOpacity, SAT_OUT[1], 0],
        'raster-brightness-min': COLORS.satBrightnessMin,
        'raster-brightness-max': COLORS.satBrightnessMax,
        'raster-saturation': COLORS.satSaturation,
        'raster-resampling': 'linear',
        'raster-fade-duration': 0,
      },
    },
    // the sea over the pictures: cuts them off at the coasts (sharp edges)
    { id: 'sea', type: 'fill', source: 'world-sea', paint: { 'fill-color': COLORS.water } },
    { id: 'lakes', type: 'fill', source: 'world-lakes', paint: { 'fill-color': COLORS.water } },
    // towns: a slightly darker area, like built-up land
    { id: 'urban', type: 'fill', source: 'places', filter: ['all', is('outline'), kindIs('city')], minzoom: 5, paint: { 'fill-color': COLORS.urban, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0, 7, 0.8] } },
    { id: 'forest', type: 'fill', source: 'places', filter: is('forest'), minzoom: 8, paint: { 'fill-color': COLORS.forest } },
    { id: 'park', type: 'fill', source: 'places', filter: is('park'), minzoom: 9, paint: { 'fill-color': COLORS.park } },
    { id: 'water', type: 'fill', source: 'places', filter: is('water'), minzoom: 7, paint: { 'fill-color': COLORS.water } },
    {
      id: 'river',
      type: 'line',
      source: 'places',
      filter: is('river'),
      minzoom: 6,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLORS.water, 'line-width': zoomed([[6, 0.8], [10, 2], [14, 5], [17, 9]]) },
    },
    // outlines of areas and towns, borders of countries and regions
    { id: 'outline', type: 'line', source: 'places', filter: ['all', is('outline'), ['!=', ['get', 'kind'], 'city']], minzoom: 10, paint: { 'line-color': COLORS.outline, 'line-width': 1, 'line-dasharray': [3, 2] } },
    { id: 'city-outline', type: 'line', source: 'places', filter: ['all', is('outline'), kindIs('city')], minzoom: 7, paint: { 'line-color': COLORS.outline, 'line-width': 0.8, 'line-opacity': 0.7 } },
    { id: 'region-border', type: 'line', source: 'places', filter: ['all', is('border'), kindIs('region')], minzoom: 4, paint: { 'line-color': COLORS.border, 'line-width': 0.8, 'line-opacity': 0.6, 'line-dasharray': [2, 2] } },
    {
      id: 'country-border',
      type: 'line',
      source: 'places',
      filter: ['all', is('border'), kindIs('country')],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': COLORS.border, 'line-width': zoomed([[1, 0.6], [5, 1.2], [10, 2]]), 'line-dasharray': [4, 2] },
    },
    // buildings
    { id: 'building', type: 'fill', source: 'places', filter: is('building'), minzoom: 14, paint: { 'fill-color': COLORS.building, 'fill-outline-color': COLORS.buildingLine } },
    // streets: casing below, fill above (main roads wider and coloured)
    {
      id: 'street-case',
      type: 'line',
      source: 'places',
      filter: is('street'),
      minzoom: 12,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLORS.roadCase, 'line-width': zoomed([[12, 1.5], [15, 7], [18, 22]]) },
    },
    {
      id: 'road-case',
      type: 'line',
      source: 'places',
      filter: is('road'),
      minzoom: 7,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 's'], 'motorway', COLORS.motorwayCase, 'trunk', COLORS.trunkCase, COLORS.roadCase],
        'line-width': zoomed([[7, 1], [11, 3], [15, 12], [18, 28]]),
      },
    },
    {
      id: 'street',
      type: 'line',
      source: 'places',
      filter: is('street'),
      minzoom: 12,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLORS.road, 'line-width': zoomed([[12, 0.8], [15, 5], [18, 19]]) },
    },
    {
      id: 'road',
      type: 'line',
      source: 'places',
      filter: is('road'),
      minzoom: 7,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 's'], 'motorway', COLORS.motorway, 'trunk', COLORS.trunk, COLORS.road],
        'line-width': zoomed([[7, 0.5], [11, 1.8], [15, 9], [18, 24]]),
      },
    },
    { id: 'road-major', type: 'line', source: 'places', filter: road(['motorway', 'trunk']), minzoom: 5, maxzoom: 7, paint: { 'line-color': COLORS.motorway, 'line-width': 0.8 } },
    // the place this map is about
    { id: 'focus-fill', type: 'fill', source: 'places', filter: ['all', focused, ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'c'], 'building']], paint: { 'fill-color': COLORS.focusFill, 'fill-outline-color': COLORS.focus } },
    {
      id: 'focus-line',
      type: 'line',
      source: 'places',
      filter: ['all', focused, ['!=', ['get', 'c'], 'building']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLORS.focus, 'line-opacity': 0.75, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['match', ['get', 'c'], 'street', 2, 2.5], 15, ['match', ['get', 'c'], 'street', 6, 2.5], 18, ['match', ['get', 'c'], 'street', 14, 3]] },
    },
    // labels (system font, no glyph server)
    {
      id: 'street-label',
      type: 'symbol',
      source: 'places',
      filter: ['all', is('street'), ['!=', ['get', 'n'], '']],
      minzoom: 15,
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11, 'symbol-spacing': 300 },
      paint: { 'text-color': COLORS.textMuted, 'text-halo-color': COLORS.halo, 'text-halo-width': 1.5 },
    },
    {
      id: 'river-label',
      type: 'symbol',
      source: 'places',
      filter: ['all', is('river'), ['!=', ['get', 'n'], '']],
      minzoom: 11,
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11, 'text-letter-spacing': 0.05, 'symbol-spacing': 400 },
      paint: { 'text-color': COLORS.waterText, 'text-halo-color': COLORS.waterHalo, 'text-halo-width': 1 },
    },
    {
      id: 'lake-label',
      type: 'symbol',
      source: 'places',
      filter: ['all', is('water'), ['!=', ['get', 'n'], '']],
      minzoom: 12,
      layout: { 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11 },
      paint: { 'text-color': COLORS.waterText, 'text-halo-color': COLORS.waterHalo, 'text-halo-width': 1 },
    },
    {
      id: 'park-label',
      type: 'symbol',
      source: 'places',
      filter: ['all', is('park'), ['!=', ['get', 'n'], '']],
      minzoom: 13,
      layout: { 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11 },
      paint: { 'text-color': COLORS.parkText, 'text-halo-color': COLORS.halo, 'text-halo-width': 1 },
    },
    {
      id: 'area-label',
      type: 'symbol',
      source: 'labels',
      filter: kindIs('area'),
      minzoom: 11,
      maxzoom: 16,
      layout: { 'text-field': ['upcase', ['get', 'name']], 'text-font': FONT, 'text-size': 11, 'text-letter-spacing': 0.1 },
      paint: { 'text-color': COLORS.textMuted, 'text-halo-color': COLORS.halo, 'text-halo-width': 1.5 },
    },
    {
      id: 'city-label',
      type: 'symbol',
      source: 'labels',
      filter: kindIs('city'),
      minzoom: 4.5,
      maxzoom: 13,
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': zoomed([[5, 11], [9, 14], [12, 17]]) },
      paint: { 'text-color': COLORS.text, 'text-halo-color': COLORS.halo, 'text-halo-width': 1.5 },
    },
    {
      id: 'country-label',
      type: 'symbol',
      source: 'labels',
      filter: ['in', ['get', 'kind'], ['literal', ['country', 'region']]],
      minzoom: 1.5,
      maxzoom: 7,
      layout: { 'text-field': ['upcase', ['get', 'name']], 'text-font': FONT, 'text-size': ['match', ['get', 'kind'], 'country', 12, 10], 'text-letter-spacing': 0.12 },
      paint: { 'text-color': COLORS.countryText, 'text-halo-color': COLORS.halo, 'text-halo-width': 1.2 },
    },
  ]
  return out
}

/** The whole style; `focus` highlights one place (its building, street or outline). */
export function mapStyle(opts: { globe: boolean; focus?: string | null; labels?: boolean; dark?: boolean }): StyleSpecification {
  const { sea, lakes } = worldFeatures()
  const { shapes, labels } = placeData()
  return {
    version: 8,
    projection: { type: opts.globe ? 'globe' : 'mercator' },
    // no atmosphere from MapLibre: its glow is a thin hard band; globeLight.ts draws a softer one
    sky: { 'atmosphere-blend': 0 },
    sources: {
      'world-land': { type: 'geojson', data: fc([LAND_RECT]) },
      'world-lakes': { type: 'geojson', data: fc(lakes), tolerance: 0.5 },
      'world-sea': { type: 'geojson', data: fc(sea), tolerance: 0.5 },
      satellite: worldPicture(satellite),
      'land-colors': worldPicture(landColors),
      places: { type: 'geojson', data: shapes, tolerance: 0.3 },
      labels: { type: 'geojson', data: labels },
    },
    layers: layers(opts.focus ?? null, (opts.dark ?? isDark()) ? DARK_COLORS : COLORS).filter((l) => opts.labels !== false || l.type !== 'symbol'),
  }
}

/**
 * Keeps an open map in step with dark mode: when the system setting changes, the colours of all
 * layers are swapped in place (sources, camera and markers stay). Returns the unsubscribe.
 */
export function followDark(map: MapLibreMap, opts: { focus?: string | null }) {
  return onDarkChange(() => {
    if (!map.isStyleLoaded()) return
    for (const l of layers(opts.focus ?? null, isDark() ? DARK_COLORS : COLORS)) {
      if (!map.getLayer(l.id) || !('paint' in l) || !l.paint) continue
      for (const [k, v] of Object.entries(l.paint)) map.setPaintProperty(l.id, k as Parameters<MapLibreMap['setPaintProperty']>[1], v)
    }
  })
}
