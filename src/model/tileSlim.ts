import { baseOf, LOCALES } from '../i18n/locale'

/*
 * Map tiles (Mapbox Vector Tile, protobuf) made small for storing: OpenMapTiles carries every name
 * in some seventy languages, routes, colours and thousands of shops. Only what the map draws
 * (mapStyle.ts) stays; shapes are copied as they are.
 */

/** Names in the languages of the app, "name:de". */
const NAMES = LOCALES.map((l) => `name:${baseOf(l)}`)
/** Layer → what its features keep. Layers that are not here go. */
const KEEP: Record<string, string[]> = {
  water: ['class', 'intermittent'],
  waterway: ['class', 'name', ...NAMES, 'intermittent'],
  water_name: ['class', 'name', ...NAMES],
  landcover: ['class', 'subclass'],
  landuse: ['class'],
  park: ['class', 'name', ...NAMES, 'rank'],
  boundary: ['admin_level', 'maritime', 'disputed'],
  aeroway: ['class'],
  transportation: ['class', 'subclass', 'brunnel', 'ramp', 'service'],
  transportation_name: ['class', 'subclass', 'name', ...NAMES, 'ref'],
  building: ['render_height', 'render_min_height', 'hide_3d'],
  housenumber: ['housenumber'],
  mountain_peak: ['class', 'name', ...NAMES],
  place: ['class', 'name', ...NAMES, 'rank', 'capital', 'iso_a2'],
}

const text = new TextDecoder()

class Reader {
  at = 0
  buf: Uint8Array
  constructor(buf: Uint8Array) {
    this.buf = buf
  }
  varint() {
    let out = 0, mul = 1
    for (;;) {
      const b = this.buf[this.at++]
      out += (b & 0x7f) * mul
      if (b < 0x80) return out
      mul *= 128
    }
  }
  bytes() {
    const n = this.varint()
    this.at += n
    return this.buf.subarray(this.at - n, this.at)
  }
  skip(wire: number) {
    if (wire === 0) this.varint()
    else if (wire === 2) this.bytes()
    else this.at += wire === 1 ? 8 : 4
  }
  get more() {
    return this.at < this.buf.length
  }
}

class Writer {
  parts: Uint8Array[] = []
  size = 0
  raw(b: Uint8Array) {
    this.parts.push(b)
    this.size += b.length
  }
  varint(n: number) {
    const out: number[] = []
    while (n >= 128) {
      out.push((n % 128) | 0x80)
      n = Math.floor(n / 128)
    }
    out.push(n)
    this.raw(Uint8Array.from(out))
  }
  field(no: number, b: Uint8Array) {
    this.varint(no * 8 + 2)
    this.varint(b.length)
    this.raw(b)
  }
  number(no: number, n: number) {
    this.varint(no * 8)
    this.varint(n)
  }
  done() {
    const out = new Uint8Array(this.size)
    let at = 0
    for (const p of this.parts) {
      out.set(p, at)
      at += p.length
    }
    return out
  }
}

function slimLayer(layer: Uint8Array): Uint8Array | null {
  const r = new Reader(layer)
  let name = '', version = 2, extent = 4096
  const keys: string[] = [], values: Uint8Array[] = [], features: Uint8Array[] = []
  while (r.more) {
    const tag = r.varint(), no = tag >> 3
    if (no === 1) name = text.decode(r.bytes())
    else if (no === 2) features.push(r.bytes())
    else if (no === 3) keys.push(text.decode(r.bytes()))
    else if (no === 4) values.push(r.bytes())
    else if (no === 5) extent = r.varint()
    else if (no === 15) version = r.varint()
    else r.skip(tag & 7)
  }
  const keep = KEEP[name]
  if (!keep || !features.length) return null
  const newKeys = new Map<number, number>(), newValues = new Map<number, number>()
  const id = (map: Map<number, number>, old: number) => map.get(old) ?? (map.set(old, map.size), map.size - 1)
  const local = keys.indexOf('name')
  const w = new Writer()
  w.number(15, version)
  w.field(1, new TextEncoder().encode(name))
  for (const f of features) {
    const fr = new Reader(f), fw = new Writer()
    while (fr.more) {
      const start = fr.at, tag = fr.varint(), no = tag >> 3
      if (no !== 2) {
        fr.skip(tag & 7)
        // the id is not used by anything
        if (no !== 1) fw.raw(f.subarray(start, fr.at))
        continue
      }
      const tags = new Reader(fr.bytes()), pairs: [number, number][] = []
      while (tags.more) pairs.push([tags.varint(), tags.varint()])
      const own = pairs.find(([k]) => k === local)?.[1]
      const tw = new Writer()
      for (const [k, v] of pairs) {
        // a translated name only where it is another one
        if (!keep.includes(keys[k]) || (NAMES.includes(keys[k]) && v === own)) continue
        tw.varint(id(newKeys, k))
        tw.varint(id(newValues, v))
      }
      if (tw.size) fw.field(2, tw.done())
    }
    w.field(2, fw.done())
  }
  const encoder = new TextEncoder()
  for (const old of newKeys.keys()) w.field(3, encoder.encode(keys[old]))
  for (const old of newValues.keys()) w.field(4, values[old])
  w.number(5, extent)
  return w.done()
}

export function slimTile(tile: Uint8Array): Uint8Array {
  const r = new Reader(tile), w = new Writer()
  while (r.more) {
    const tag = r.varint()
    if (tag >> 3 !== 3) {
      r.skip(tag & 7)
      continue
    }
    const layer = slimLayer(r.bytes())
    if (layer) w.field(3, layer)
  }
  return w.done()
}

/**
 * One more layer, a square over the whole tile: OpenMapTiles has no land, only what is on it. With
 * it the plain ground is drawn exactly where a tile is there; elsewhere the built-in world shows.
 */
const GROUND = (() => {
  const f = new Writer()
  f.number(3, 3) // polygon
  const zig = (n: number) => (n < 0 ? -n * 2 - 1 : n * 2)
  const geometry = new Writer()
  for (const n of [9, zig(-32), zig(-32), 26, zig(4160), 0, 0, zig(4160), zig(-4160), 0, 15]) geometry.varint(n)
  f.field(4, geometry.done())
  const l = new Writer()
  l.number(15, 2)
  l.field(1, new TextEncoder().encode('ground'))
  l.field(2, f.done())
  l.number(5, 4096)
  const w = new Writer()
  w.field(3, l.done())
  return w.done()
})()

export function withGround(tile: Uint8Array): ArrayBuffer {
  const out = new Uint8Array(tile.length + GROUND.length)
  out.set(tile)
  out.set(GROUND, tile.length)
  return out.buffer
}
