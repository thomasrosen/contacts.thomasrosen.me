import type { Copy, Media, MediaPatch } from './media'

/*
 * The same file more than once: what has the same checksum is one entry, whatever it is called. Every
 * further one is remembered with its name (`copies`), so the entry is shown once and has several originals.
 * What is in them is the same to the last byte, so it is only stored once; only on the disk of an archive
 * each of them can really be there (`on`, src/archive/scan.ts).
 *
 * Each can be deleted but never the last one. The entry goes by the name of its first original (`id` '').
 */

export type Original = Omit<Copy, 'gone'>
export const MAIN = ''
const live = (m: Media) => (m.props.copies ?? []).filter((c) => !c.gone)
/** All originals of an entry, the one it is named after first. */
export const originalsIn = (m: Media): Original[] => [{ id: MAIN, name: m.name, at: m.createdAt, by: m.createdBy }, ...live(m)]

const plain = (name: string) => name.normalize('NFC').trim().toLowerCase()
export const sameName = (a: string, b: string) => plain(a) === plain(b)
/** The same file came again under this name; undefined: nothing new. */
export function withCopy(m: Media, copy: { name: string; at: number; by: string }, id: string): Copy[] | undefined {
  if (!copy.name || m.props.written || originalsIn(m).some((o) => sameName(o.name, copy.name))) return
  return [...(m.props.copies ?? []), { ...copy, id }]
}

/** The files an archive has of this entry, by name, against what the entry says: which originals it should name, and which files are to go from the disk. `others`: without the one that stands for the entry. */
export function copiesOnDisk(m: Media, server: string, others: { name: string; at: number }[], id: () => string): { copies: Copy[]; drop: Copy[] } {
  const rest = [...others], drop: Copy[] = []
  const take = (name: string) => {
    const i = rest.findIndex((r) => sameName(r.name, name))
    return i < 0 ? undefined : rest.splice(i, 1)[0]
  }
  const copies = (m.props.copies ?? []).flatMap((c): Copy[] => {
    if (c.on && c.on !== server) return [c]
    const file = take(c.name)
    if (file && c.gone) drop.push(c)
    // what was added under this name in the app and lies on the disk, too, is one
    return file ? [c.on ? c : { ...c, on: server }] : c.on ? [] : [c]
  })
  return { copies: [...copies, ...rest.filter((r) => !sameName(r.name, m.name)).map((r) => ({ id: id(), name: r.name, at: r.at, by: '', on: server }))], drop }
}

/** What a device or a program calls a file by itself. */
const NOTHING = /^(img|image|images|dsc|dscn|dscf|pxl|mvimg|vid|video|mov|bild|foto|photo|picture|pic|scan|scanned|scanner|document|dokument|doc|datei|file|unnamed|unbenannt|untitled|download|whatsapp|signal|telegram|screenshot|screen|shot|bildschirmfoto|kopie|copy|von|of|at|um|the|der|die|das|und|and|jpg|jpeg|png|heic|pdf|dng|edited|bearbeitet|final|new|neu)$/
/** How much a file name says: letters in words somebody chose. */
export function nameWorth(name: string): number {
  const bare = name.replace(/\.[a-z0-9]{1,5}$/i, '')
  // a checksum or an ID says nothing, whatever letters are in it
  const words = bare.replace(/[0-9a-f]{8}-[0-9a-f-]{20,}|\b(?=[a-z]*\d)[0-9a-z]{16,}\b/gi, ' ').split(/[^\p{L}]+/u).filter((w) => w.length > 2 && !NOTHING.test(w.toLowerCase()))
  const letters = Math.min(60, words.reduce((n, w) => n + w.length, 0)), dated = /(19|20)\d\d[-_. ]?(0\d|1[0-2])/.test(bare) ? 2 : 0
  return letters + dated - (/(\(\d+\)|\b(kopie|copy)( \d+)?|[ _-]\d)$/i.test(bare) ? 1 : 0)
}
/** The one that can go: whose name says least, of two that say as much the later one. */
export const spare = (m: Media): Original | undefined => {
  const all = originalsIn(m)
  return all.length > 1 ? all.reduce((worst, o) => (nameWorth(o.name) <= nameWorth(worst.name) ? o : worst)) : undefined
}

/** Lets go of one of several originals; undefined: it is the last one, or not there. What lies on the disk of an archive is taken away there, as soon as it hears of it. */
export function dropPatch(m: Media, id: string, by: string, at: number): MediaPatch | undefined {
  const all = originalsIn(m), gone = all.find((o) => o.id === id)
  if (!gone || all.length < 2) return
  const copies = m.props.copies ?? []
  if (id !== MAIN) {
    const it = copies.find((c) => c.id === id)!
    return { by, props: { copies: it.on ? copies.map((c) => (c === it ? { ...c, gone: { by, at } } : c)) : copies.filter((c) => c !== it) } }
  }
  // it is called like the best of the others from now on
  const next = live(m).reduce((best, o) => (nameWorth(o.name) > nameWorth(best.name) ? o : best))
  const left = copies.filter((c) => c !== next)
  return { by, name: next.name, props: { copies: next.on ? [...left, { ...next, name: gone.name, gone: { by, at } }] : left } }
}
