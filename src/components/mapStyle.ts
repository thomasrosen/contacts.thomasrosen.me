import { baseOf, locale } from '@/i18n/locale'
import type { FeatureCollection } from 'geojson'
import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap, SourceSpecification, StyleSpecification } from 'maplibre-gl'
import { isDark, onDarkChange } from '@/hooks/useDark'
import landColors from '@/model/land-colors.png'
import satellite from '@/model/satellite.webp'
import { geoEntries } from '@/model/geoCache'
import { HILL_URL, HILL_ZOOMS } from '@/model/hills'
import { TILE_URL, TILE_ZOOMS } from '@/model/tiles'
import { decode, entryFeatures, type DrawFeature, type LngLat } from '@/model/geoData'
import world from '@/model/world.json'

/*
 * How the map looks (roughly like Apple Maps): light land, soft blue water, green parks, white
 * streets, yellow motorways, dashed country borders. Below everything is the built-in world (the
 * continents from Natural Earth, bundled), which works offline and is what the globe shows. From
 * zoom 4 the tiles of OpenStreetMap lie over it (tiles.ts: from this device or the net), and the
 * outlines of the places in the address book (geoCache.ts). No glyph server: labels are drawn with
 * the system font.
 */

export const COLORS = {
  space: '#03050c',
  water: '#9ad1f2',
  land: '#e6efbd',
  /** the land when zoomed in close (satellite gone): plain and quiet, like the ground of the towns */
  landNear: '#f4f0ec',
  urban: '#f3efe8',
  park: '#cfeab2',
  /** fields: they make the land green when seen from further away */
  farmland: '#dcedb1',
  forest: '#b2e285',
  building: '#e3dfda',
  buildingLine: '#d2ccc2',
  road: '#ffffff',
  roadCase: '#dcd7ce',
  motorway: '#ffc983',
  motorwayCase: '#ea9f6e',
  trunk: '#fde5a1',
  trunkCase: '#e8c46c',
  border: '#8f8a9c',
  outline: '#bdb6aa',
  text: '#3c3c43',
  textMuted: '#6e6e73',
  halo: 'rgba(255,255,255,0.9)',
  waterText: '#4a7fb0',
  waterHalo: 'rgba(255,255,255,0.6)',
  parkText: '#4f7a3a',
  sand: '#f0e4c0',
  ice: '#ffffff',
  /** schools, hospitals */
  public: '#efe3dc',
  path: '#c9c1b3',
  rail: '#b9b4ab',
  building3d: '#dedad4',
  countryText: '#7a6f9e',
  focus: '#ff9f0a',
  focusFill: '#ffd9a0',
  hillShadow: 'rgba(45,55,40,0.34)',
  hillLight: 'rgba(255,250,238,0.75)',
  hillAccent: 'rgba(96,120,70,0.45)',
  /** the coloured land picture (land-colors.webp) on top of the land, see layers() */
  texOpacity: 0.8,
  texBrightnessMin: 0.44,
  texBrightnessMax: 1,
  texSaturation: 0.55,
  /** the satellite picture (satellite.webp) when zoomed in */
  satOpacity: 0.24,
  satBrightnessMin: 0.55,
  satBrightnessMax: 1,
  satSaturation: 0.5,
}
type Palette = typeof COLORS
const LIGHT_COLORS = COLORS

/** Dark mode (system setting): dark land, deep blue water, dimmed streets, light labels. */
export const DARK_COLORS: Palette = {
  space: '#03050c',
  water: '#0f2446',
  land: '#3a423e',
  landNear: '#2a2b2f',
  urban: '#333438',
  park: '#263a2b',
  farmland: '#2e3832',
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
  sand: '#4a4433',
  ice: '#59616b',
  public: '#3b3538',
  path: '#5c5a55',
  rail: '#6a6a70',
  building3d: '#4a4b51',
  countryText: '#b3a9db',
  focus: '#ff9f0a',
  focusFill: '#7a521a',
  hillShadow: 'rgba(0,0,0,0.55)',
  hillLight: 'rgba(190,215,200,0.22)',
  hillAccent: 'rgba(0,0,0,0.4)',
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
/** MapLibre reads how bold it is out of the first name, which is no font: the next one is taken. */
export const FONT_BOLD = ['semibold', 'system-ui', 'Geist Variable', 'sans-serif']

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

/** The outlines and borders of all known places, and a label point per country. */
export function placeData() {
  const shapes: DrawFeature[] = []
  const labels: { type: 'Feature'; properties: Record<string, string>; geometry: { type: 'Point'; coordinates: LngLat } }[] = []
  for (const e of geoEntries().values()) {
    if (e.missing) continue
    // what is around a place comes from the tiles (older entries still carry it)
    shapes.push(...entryFeatures(e).filter((f) => f.properties?.main || f.properties?.c === 'border'))
    if (e.kind === 'country') labels.push({ type: 'Feature', properties: { name: e.name, kind: e.kind, key: e.key }, geometry: { type: 'Point', coordinates: e.center } })
  }
  return { shapes: fc(shapes), labels: fc(labels) }
}

// ---------------------------------------------------------------- style

/** The satellite pictures (a switch, only online). The key is Thomas's, made for public pages. */
const SATELLITE = 'https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=o3zELAXbKePggwdGFWww'

const is = (c: string): ExpressionSpecification => ['==', ['get', 'c'], c]
const kindIs = (k: string): ExpressionSpecification => ['==', ['get', 'kind'], k]
const cls = (...names: string[]): ExpressionSpecification => ['in', ['get', 'class'], ['literal', names]]
const all = (...f: ExpressionSpecification[]): ExpressionSpecification => ['all', ...f]
const not = (f: ExpressionSpecification): ExpressionSpecification => ['!', f]
const zoomed = (stops: [number, number][]): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops.flat()] as ExpressionSpecification
const faded = (...stops: number[]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops] as unknown as ExpressionSpecification
const NAME: ExpressionSpecification = ['coalesce', ['get', `name:${baseOf(locale)}`], ['get', 'name']]
const ROUND = { 'line-cap': 'round', 'line-join': 'round' } as const

type Look = { focus?: string | null; dark?: boolean; /** satellite pictures over the land */ satellite?: boolean; /** houses stand up when the map is tilted */ solid?: boolean }

function layers({ focus, dark = isDark(), satellite = false, solid = false }: Look): LayerSpecification[] {
  const COLORS = dark ? DARK_COLORS : LIGHT_COLORS
  // on pictures the labels are light with a dark edge, whatever the mode
  const T = satellite ? { ...DARK_COLORS, text: '#ffffff', textMuted: '#f2f2f7', halo: 'rgba(0,0,0,0.75)', waterText: '#cfe6ff', waterHalo: 'rgba(0,0,0,0.6)', parkText: '#d9f2cb', countryText: '#ffffff' } : COLORS
  const focused: ExpressionSpecification = ['all', ['==', ['get', 'key'], focus ?? ''], ['get', 'main']]
  const osm = (layer: string) => ({ source: 'osm', 'source-layer': layer }) as const
  const road = (id: string, classes: string[], minzoom: number, color: string, width: [number, number][], more: object = {}): LayerSpecification => ({
    id,
    type: 'line',
    ...osm('transportation'),
    filter: all(cls(...classes), ['!=', ['get', 'brunnel'], 'tunnel']),
    minzoom,
    layout: ROUND,
    paint: { 'line-color': color, 'line-width': zoomed(width), ...more },
  })
  const text = (color: string, halo: string, width = 1.5) => ({ 'text-color': color, 'text-halo-color': halo, 'text-halo-width': width })
  const line = (field: ExpressionSpecification, size: number, spacing: number) => ({ 'symbol-placement': 'line', 'text-field': field, 'text-font': FONT, 'text-size': size, 'symbol-spacing': spacing }) as const
  return [
    // ---- the built-in world: always there, also offline
    { id: 'water-bg', type: 'background', paint: { 'background-color': COLORS.water } },
    // the land turns a plain grey when zoomed in, so towns and streets stand on a quiet ground
    { id: 'land', type: 'fill', source: 'world-land', paint: { 'fill-color': faded(SAT_OUT[0], COLORS.land as unknown as number, SAT_OUT[1], COLORS.landNear as unknown as number), 'fill-antialias': false } },
    // colour of the land seen from far away (green forests, yellow deserts, white ice): a tiny
    // blurred picture; stays under the satellite picture so the land keeps its colours, and
    // fades out with it when zoomed in close
    {
      id: 'land-colors',
      type: 'raster',
      source: 'land-colors',
      maxzoom: SAT_OUT[1],
      paint: {
        'raster-opacity': faded(SAT_OUT[0], COLORS.texOpacity, SAT_OUT[1], 0),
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
        'raster-opacity': faded(SAT_IN[0], 0, SAT_IN[1], COLORS.satOpacity, SAT_OUT[0], COLORS.satOpacity, SAT_OUT[1], 0),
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

    // ---- the tiles. Their own ground hides the rough built-in coasts close up (tileSlim.ts)
    { id: 'ground', type: 'fill', ...osm('ground'), minzoom: 6, paint: { 'fill-color': COLORS.landNear, 'fill-antialias': false, 'fill-opacity': faded(6, 0, SAT_OUT[1], 1) } },
    // the colour of the land also between towns and fields, thinner the closer it gets
    {
      id: 'land-tint',
      type: 'raster',
      source: 'land-colors',
      minzoom: 6,
      maxzoom: 13,
      paint: {
        'raster-opacity': faded(6, 0, SAT_OUT[1], COLORS.texOpacity * 0.75, 11, COLORS.texOpacity * 0.55, 13, 0),
        'raster-brightness-min': COLORS.texBrightnessMin,
        'raster-brightness-max': COLORS.texBrightnessMax,
        'raster-saturation': COLORS.texSaturation,
        'raster-resampling': 'linear',
        'raster-fade-duration': 0,
      },
    },
    { id: 'farmland', type: 'fill', ...osm('landcover'), filter: cls('farmland'), minzoom: 6.5, paint: { 'fill-color': COLORS.farmland, 'fill-antialias': false, 'fill-opacity': faded(6.5, 0, SAT_OUT[1], 1, 13, 1, 15, 0.6) } },
    { id: 'urban', type: 'fill', ...osm('landuse'), filter: cls('residential', 'commercial', 'retail', 'industrial', 'suburb', 'neighbourhood'), minzoom: 6, paint: { 'fill-color': COLORS.urban, 'fill-opacity': faded(6, 0, 8, 0.8, 14, 0.8, 16, 0.4) } },
    { id: 'forest', type: 'fill', ...osm('landcover'), filter: cls('wood'), minzoom: 7, paint: { 'fill-color': COLORS.forest, 'fill-antialias': false, 'fill-opacity': faded(7, 0, 9, 0.85) } },
    { id: 'grass', type: 'fill', ...osm('landcover'), filter: all(cls('grass'), not(['in', ['get', 'subclass'], ['literal', ['park', 'garden', 'recreation_ground', 'village_green']]])), minzoom: 9, paint: { 'fill-color': COLORS.park, 'fill-antialias': false, 'fill-opacity': faded(9, 0, 11, 0.45) } },
    { id: 'park', type: 'fill', ...osm('landcover'), filter: all(cls('grass'), ['in', ['get', 'subclass'], ['literal', ['park', 'garden', 'recreation_ground', 'village_green']]]), minzoom: 9, paint: { 'fill-color': COLORS.park, 'fill-opacity': faded(9, 0, 10, 1) } },
    { id: 'green', type: 'fill', ...osm('landuse'), filter: cls('cemetery', 'pitch', 'stadium', 'playground', 'zoo', 'theme_park', 'track'), minzoom: 11, paint: { 'fill-color': COLORS.park, 'fill-opacity': 0.8 } },
    { id: 'sand', type: 'fill', ...osm('landcover'), filter: cls('sand'), minzoom: 8, paint: { 'fill-color': COLORS.sand, 'fill-opacity': 0.7 } },
    { id: 'ice', type: 'fill', ...osm('landcover'), filter: cls('ice'), minzoom: 6, paint: { 'fill-color': COLORS.ice, 'fill-opacity': 0.7 } },
    { id: 'public', type: 'fill', ...osm('landuse'), filter: cls('school', 'university', 'college', 'hospital', 'kindergarten', 'library'), minzoom: 13, paint: { 'fill-color': COLORS.public, 'fill-opacity': 0.8 } },
    // hills in soft light and shade (heights: hills.ts); streets and houses stand on them
    {
      id: 'hills',
      type: 'hillshade',
      source: 'hills',
      minzoom: HILL_ZOOMS.min,
      layout: { visibility: satellite ? 'none' : 'visible' },
      paint: {
        'hillshade-method': 'combined',
        'hillshade-illumination-direction': 335,
        'hillshade-illumination-anchor': 'viewport',
        'hillshade-shadow-color': COLORS.hillShadow,
        'hillshade-highlight-color': COLORS.hillLight,
        'hillshade-accent-color': COLORS.hillAccent,
        'hillshade-exaggeration': faded(4, 0.4, 6, 0.5, 9, 0.42, 14, 0.7),
      },
    },
    { id: 'water', type: 'fill', ...osm('water'), filter: ['!=', ['get', 'brunnel'], 'tunnel'], minzoom: 4, paint: { 'fill-color': COLORS.water } },
    { id: 'river', type: 'line', ...osm('waterway'), filter: ['!=', ['get', 'brunnel'], 'tunnel'], minzoom: 7, layout: ROUND, paint: { 'line-color': COLORS.water, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 7, 0.6, 10, ['match', ['get', 'class'], ['river', 'canal'], 1.5, 0.4], 14, ['match', ['get', 'class'], ['river', 'canal'], 4, 1.2], 17, ['match', ['get', 'class'], ['river', 'canal'], 8, 3]] } },
    { id: 'runway', type: 'line', ...osm('aeroway'), filter: ['all', ['==', ['geometry-type'], 'LineString'], cls('runway', 'taxiway')], minzoom: 10, paint: { 'line-color': COLORS.roadCase, 'line-width': zoomed([[10, 0.8], [14, 8], [17, 40]]) } },
    { id: 'tunnel', type: 'line', ...osm('transportation'), filter: all(cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'), ['==', ['get', 'brunnel'], 'tunnel']), minzoom: 13, paint: { 'line-color': COLORS.roadCase, 'line-opacity': 0.6, 'line-dasharray': [2, 1.5], 'line-width': zoomed([[13, 1.5], [18, 14]]) } },
    { id: 'path', type: 'line', ...osm('transportation'), filter: all(cls('path', 'track'), ['!=', ['get', 'subclass'], 'platform']), minzoom: 14.5, layout: ROUND, paint: { 'line-color': COLORS.path, 'line-width': zoomed([[14.5, 0.6], [18, 3]]), 'line-dasharray': [2, 2] } },
    road('road-minor-case', ['minor', 'service'], 13, COLORS.roadCase, [[13, 0.8], [15, 5.5], [18, 20]], { 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 13, 0.8, 15, ['match', ['get', 'class'], 'service', 2.6, 5.5], 18, ['match', ['get', 'class'], 'service', 10, 21]] }),
    road('road-case', ['primary', 'secondary', 'tertiary'], 9, COLORS.roadCase, [[9, 0.8], [11, 2.4], [15, 10], [18, 28]]),
    road('road-big-case', ['motorway', 'trunk'], 7, COLORS.motorwayCase, [[7, 1], [11, 3], [15, 12], [18, 30]], { 'line-color': ['match', ['get', 'class'], 'motorway', COLORS.motorwayCase, COLORS.trunkCase] }),
    road('road-minor', ['minor', 'service'], 12, COLORS.road, [[12, 0.5], [15, 4], [18, 18]], { 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.5, 15, ['match', ['get', 'class'], 'service', 1.8, 4.2], 18, ['match', ['get', 'class'], 'service', 8, 18.5]] }),
    road('road', ['primary', 'secondary', 'tertiary'], 8, COLORS.road, [[8, 0.5], [11, 1.4], [15, 8], [18, 25]]),
    road('road-big', ['motorway', 'trunk'], 5, COLORS.motorway, [[5, 0.6], [7, 0.8], [11, 1.8], [15, 9], [18, 26]], { 'line-color': ['match', ['get', 'class'], 'motorway', COLORS.motorway, COLORS.trunk], 'line-opacity': faded(5, 0.35, 7, 1) }),
    { id: 'rail', type: 'line', ...osm('transportation'), filter: all(cls('rail', 'transit'), ['!=', ['get', 'brunnel'], 'tunnel'], not(['has', 'service'])), minzoom: 10, paint: { 'line-color': COLORS.rail, 'line-width': zoomed([[10, 0.5], [15, 1.4], [18, 3]]) } },
    { id: 'ferry', type: 'line', ...osm('transportation'), filter: cls('ferry'), minzoom: 7, paint: { 'line-color': COLORS.waterText, 'line-opacity': 0.5, 'line-width': 1, 'line-dasharray': [3, 3] } },
    { id: 'building', type: 'fill', ...osm('building'), minzoom: 13.5, paint: { 'fill-color': COLORS.building, 'fill-outline-color': COLORS.buildingLine, 'fill-opacity': faded(13.5, 0, 14.5, 1) } },
    // the place this map is about: its house, below what stands on it
    { id: 'focus-fill', type: 'fill', source: 'places', filter: ['all', focused, ['==', ['geometry-type'], 'Polygon'], is('building')], paint: { 'fill-color': COLORS.focusFill, 'fill-outline-color': COLORS.focus } },
    {
      id: 'building-3d',
      type: 'fill-extrusion',
      ...osm('building'),
      filter: ['!=', ['get', 'hide_3d'], true],
      minzoom: 14.5,
      layout: { visibility: solid && !satellite ? 'visible' : 'none' },
      paint: {
        'fill-extrusion-color': COLORS.building3d,
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.5, ['coalesce', ['get', 'render_height'], 5]],
        'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.5, ['coalesce', ['get', 'render_min_height'], 0]],
        'fill-extrusion-opacity': 0.88,
      },
    },
    // pictures over the drawn ground; where none come (offline) the drawing stays
    { id: 'satellite-tiles', type: 'raster', source: 'satellite-tiles', layout: { visibility: satellite ? 'visible' : 'none' }, paint: { 'raster-fade-duration': 200 } },

    // ---- borders and outlines
    { id: 'region-border', type: 'line', ...osm('boundary'), filter: all(['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]), minzoom: 5, paint: { 'line-color': T.border, 'line-width': 0.8, 'line-opacity': 0.55, 'line-dasharray': [2, 2] } },
    { id: 'country-border', type: 'line', ...osm('boundary'), filter: all(['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]), minzoom: 4, layout: { 'line-join': 'round' }, paint: { 'line-color': T.border, 'line-width': zoomed([[4, 1.2], [6, 1.6], [10, 2.2]]), 'line-dasharray': [4, 2] } },
    // from far away only the countries somebody has something to do with
    { id: 'known-border', type: 'line', source: 'places', filter: ['all', is('border'), kindIs('country')], maxzoom: 4, layout: { 'line-join': 'round' }, paint: { 'line-color': T.border, 'line-width': zoomed([[1, 0.6], [4, 0.9]]), 'line-dasharray': [4, 2] } },
    {
      id: 'focus-line',
      type: 'line',
      source: 'places',
      filter: ['all', focused, ['!=', ['get', 'c'], 'building']],
      layout: ROUND,
      paint: { 'line-color': COLORS.focus, 'line-opacity': 0.75, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['match', ['get', 'c'], 'street', 2, 2.5], 15, ['match', ['get', 'c'], 'street', 6, 2.5], 18, ['match', ['get', 'c'], 'street', 14, 3]] },
    },

    // ---- labels (system font, no glyph server)
    { id: 'house-label', type: 'symbol', ...osm('housenumber'), minzoom: 17, layout: { 'text-field': ['get', 'housenumber'], 'text-font': FONT, 'text-size': 10 }, paint: text(T.textMuted, T.halo, 1) },
    { id: 'path-label', type: 'symbol', ...osm('transportation_name'), filter: cls('path', 'track', 'service'), minzoom: 16, layout: line(NAME, 10, 300), paint: text(T.textMuted, T.halo) },
    { id: 'street-label', type: 'symbol', ...osm('transportation_name'), filter: cls('minor', 'tertiary', 'secondary', 'primary', 'trunk'), minzoom: 13, layout: line(NAME, 11, 300), paint: text(T.textMuted, T.halo) },
    { id: 'road-ref', type: 'symbol', ...osm('transportation_name'), filter: all(cls('motorway', 'trunk'), ['has', 'ref']), minzoom: 9, maxzoom: 15, layout: { ...line(['get', 'ref'], 10, 500), 'text-rotation-alignment': 'viewport' }, paint: text(T.textMuted, T.halo) },
    { id: 'river-label', type: 'symbol', ...osm('waterway'), filter: ['has', 'name'], minzoom: 11, layout: { ...line(NAME, 11, 400), 'text-letter-spacing': 0.05 }, paint: text(T.waterText, T.waterHalo, 1) },
    { id: 'lake-label', type: 'symbol', ...osm('water_name'), filter: ['==', ['geometry-type'], 'Point'], minzoom: 4, layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': ['match', ['get', 'class'], ['ocean', 'sea'], 13, 11], 'text-max-width': 7, 'text-letter-spacing': 0.05 }, paint: text(T.waterText, T.waterHalo, 1) },
    { id: 'park-label', type: 'symbol', ...osm('park'), filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'name']], minzoom: 9, layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 11, 'text-max-width': 8 }, paint: text(T.parkText, T.halo, 1) },
    {
      id: 'area-label',
      type: 'symbol',
      ...osm('place'),
      filter: cls('suburb', 'quarter', 'neighbourhood'),
      minzoom: 11,
      maxzoom: 16.5,
      layout: { 'text-field': ['upcase', NAME], 'text-font': FONT, 'text-size': ['match', ['get', 'class'], 'suburb', 11, 10], 'text-letter-spacing': 0.1, 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
      paint: text(T.textMuted, T.halo),
    },
    {
      id: 'village-label',
      type: 'symbol',
      ...osm('place'),
      filter: cls('village', 'hamlet', 'isolated_dwelling'),
      minzoom: 10,
      maxzoom: 16,
      layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': ['match', ['get', 'class'], 'village', 12, 11], 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
      paint: text(T.text, T.halo),
    },
    {
      id: 'city-label',
      type: 'symbol',
      ...osm('place'),
      filter: ['step', ['zoom'], ['all', cls('city'), ['<=', ['get', 'rank'], 4]], 5, ['all', cls('city'), ['<=', ['get', 'rank'], 6]], 7, cls('city'), 8, cls('city', 'town')],
      minzoom: 4,
      maxzoom: 14,
      layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 9, ['match', ['get', 'class'], 'city', 15, 12], 12, ['match', ['get', 'class'], 'city', 19, 14]], 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
      paint: text(T.text, T.halo),
    },
    { id: 'region-label', type: 'symbol', ...osm('place'), filter: cls('state', 'province'), minzoom: 5.5, maxzoom: 8, layout: { 'text-field': ['upcase', NAME], 'text-font': FONT, 'text-size': 10, 'text-letter-spacing': 0.12, 'text-max-width': 8 }, paint: text(T.countryText, T.halo, 1.2) },
    { id: 'country-label', type: 'symbol', ...osm('place'), filter: cls('country'), minzoom: 4, maxzoom: 7.5, layout: { 'text-field': ['upcase', NAME], 'text-font': FONT, 'text-size': 12, 'text-letter-spacing': 0.12, 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] }, paint: text(T.countryText, T.halo, 1.2) },
    { id: 'known-label', type: 'symbol', source: 'labels', filter: kindIs('country'), minzoom: 1.5, maxzoom: 4, layout: { 'text-field': ['upcase', ['get', 'name']], 'text-font': FONT, 'text-size': 12, 'text-letter-spacing': 0.12 }, paint: text(T.countryText, T.halo, 1.2) },
  ]
}

/** The whole style; `focus` highlights one place (its house, street or outline). */
export function mapStyle(opts: Look & { globe: boolean; labels?: boolean }): StyleSpecification {
  const { sea, lakes } = worldFeatures()
  const { shapes, labels } = placeData()
  return {
    version: 8,
    projection: { type: opts.globe ? 'globe' : 'mercator' },
    // no atmosphere from MapLibre: its glow is a thin hard band; globeLight.ts draws a softer one
    sky: { 'atmosphere-blend': 0 },
    // soft shades on the walls of the houses
    light: { anchor: 'map', color: '#ffffff', intensity: 0.22, position: [1.2, 200, 35] },
    sources: {
      'world-land': { type: 'geojson', data: fc([LAND_RECT]) },
      'world-lakes': { type: 'geojson', data: fc(lakes), tolerance: 0.5 },
      'world-sea': { type: 'geojson', data: fc(sea), tolerance: 0.5 },
      satellite: worldPicture(satellite),
      'land-colors': worldPicture(landColors),
      // sparse: where a tile is not on this device the nearest coarser one fills in
      osm: { type: 'vector', tiles: [TILE_URL], minzoom: TILE_ZOOMS.min, maxzoom: TILE_ZOOMS.max, sparse: true },
      // half the pixels the map would ask for: soft shades need no more
      hills: { type: 'raster-dem', tiles: [HILL_URL], minzoom: HILL_ZOOMS.min, maxzoom: HILL_ZOOMS.max, tileSize: 512, encoding: 'terrarium', attribution: '© Mapterhorn' },
      'satellite-tiles': { type: 'raster', tiles: [SATELLITE], tileSize: 512, maxzoom: 20 },
      places: { type: 'geojson', data: shapes, tolerance: 0.3 },
      labels: { type: 'geojson', data: labels },
    },
    layers: layers(opts).filter((l) => opts.labels !== false || l.type !== 'symbol'),
  }
}

/** Changes how an open map looks in place (sources, camera and markers stay). */
export function setLook(map: MapLibreMap, look: Look) {
  for (const l of layers(look)) {
    if (!map.getLayer(l.id)) continue
    for (const [k, v] of Object.entries(l.paint ?? {})) map.setPaintProperty(l.id, k as Parameters<MapLibreMap['setPaintProperty']>[1], v)
    const visibility = l.layout?.visibility
    if (visibility) map.setLayoutProperty(l.id, 'visibility', visibility)
  }
}

/** Keeps an open map in step with dark mode (the system setting). Returns the unsubscribe. */
export function followDark(map: MapLibreMap, look: () => Look) {
  return onDarkChange(() => map.isStyleLoaded() && setLook(map, look()))
}
