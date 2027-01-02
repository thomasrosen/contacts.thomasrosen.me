import { expect, test, vi } from 'vitest'
import { asShown, asStored, type Media, type MediaProps } from '@/model/media'
import { joinPages, turnPiece, type Piece, type Shot } from '@/model/paperJoin'
import { linesOnWhole } from '@/model/paperLines'
import { PIECE_VERSION, piecesOpen } from '@/model/paperTogether'
import { belongs, overlapOf } from '@/model/paperWords'

// what was read comes from the server otherwise
vi.mock('@/model/photoLook', async (real) => ({ ...(await real<object>()), linesOn: (m: { read: unknown[] }) => m.read }))
vi.mock('@/model/mediaText', async (real) => ({ ...(await real<object>()), hasText: () => 'ocr' }))
vi.mock('@/model/paper', async (real) => ({ ...(await real<object>()), paperOpen: (m: Media) => !m.props.paperBy }))

/* Several photos of one sheet of paper (src/model/paperJoin.ts), drawn here: every letter is a pattern of its own. */

const WIDE = 420, ROW = 22, LETTER = 10, GOODS = 'Apfel Birne Kirsche Traube Pflaume Mango Melone Zitrone Orange Feige Dattel Quitte Himbeere Brombeere Erdbeere Banane Ananas Kiwi Papaya Litschi'.split(' ')
type Word = { text: string; x: number; row: number }
/** A receipt: names on the left, prices on the right, and the same top and bottom for all from that shop. */
function receipt(seed: number, goods: number): Word[] {
  let n = seed
  const next = (to: number) => (n = (n * 16807) % 2147483647) % to, row = (i: number, left: string, right = ''): Word[] => [{ text: left, x: 20, row: i }, ...(right ? [{ text: right, x: WIDE - 20 - right.length * LETTER, row: i }] : [])]
  const list = Array.from({ length: goods }, (_, i) => row(i + 3, `${GOODS[next(GOODS.length)]} ${10 + next(90)}`, `${1 + next(30)},${10 + next(90)}`)).flat()
  return [...row(0, 'Markt am Park'), ...row(1, 'Lindenweg 12'), ...list, ...row(goods + 4, 'Vielen Dank')]
}
const dark = (letter: string, x: number, y: number) => letter !== ' ' && ((Math.imul(letter.charCodeAt(0) * 64 + (x >> 1) * 8 + (y >> 1), 2654435761) >>> 24) & 3) < 2
/** A photo of its rows `from` to `to`, turned by some degrees: its pixels, and what was read in them. */
function photo(words: Word[], from: number, to: number, degrees: number): Shot {
  const w = WIDE + 60, h = (to - from) * ROW, a = (degrees * Math.PI) / 180, [cos, sin] = [Math.cos(a), Math.sin(a)], data = new Uint8ClampedArray(w * h * 4).fill(255)
  const onPhoto = (x: number, y: number) => { const [dx, dy] = [x - WIDE / 2, y - ((from + to) / 2) * ROW]; return [w / 2 + cos * dx - sin * dy, h / 2 + sin * dx + cos * dy] }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [dx, dy] = [x - w / 2, y - h / 2], sx = cos * dx + sin * dy + WIDE / 2, sy = -sin * dx + cos * dy + ((from + to) / 2) * ROW, row = Math.floor(sy / ROW), up = sy - row * ROW - 4
    if (up < 0 || up >= 14) continue
    const word = words.find((v) => v.row === row && sx >= v.x && sx < v.x + v.text.length * LETTER), at = word && (sx - word.x) / LETTER
    if (word && dark(word.text[Math.floor(at!)], Math.floor((at! % 1) * LETTER), Math.floor(up))) data.set([0, 0, 0], (y * w + x) * 4)
  }
  const lines = words.flatMap(({ text, x, row }) => {
    const long = text.length * LETTER, [cx, cy] = onPhoto(x + long / 2, row * ROW + 11), wide = long * cos + 14 * Math.abs(sin), high = long * Math.abs(sin) + 14 * cos
    if (cy < 12 || cy > h - 12) return []
    // what is short is only said to be somewhere, as by the real one
    return [{ text, at: [((cx - wide / 2) / w) * 100, ((cy - high / 2) / h) * 100, (wide / w) * 100, (high / h) * 100] as [number, number, number, number], ...(text.length > 6 && { tilt: [degrees, (long / w) * 100, (14 / h) * 100] as [number, number, number] }) }]
  })
  return { lines, ratio: w / h, pixels: { w, h, data } }
}
const one = receipt(5, 34), other = receipt(77, 34)
const parts = [photo(one, -1, 18, 1.5), photo(one, 11, 29, -2), photo(one, 22, 41, 1)]

test('Fotos desselben Blatts gehören zusammen, Quittungen desselben Ladens nicht', () => {
  expect(belongs(overlapOf(parts[0], parts[1]))).toBe(true)
  expect(belongs(overlapOf(parts[0], parts[2]))).toBe(false)
  for (const p of parts) expect(belongs(overlapOf(p, photo(other, -1, 18, 0)))).toBe(false)
})

test('Aus drei Fotos wird ein Blatt, egal in welcher Reihenfolge, mit Name und Preis auf einer Höhe', () => {
  for (const order of [[0, 1, 2], [2, 0, 1]]) {
    const shots = order.map((i) => parts[i]), [found, ...more] = joinPages(shots)
    expect(more).toEqual([])
    expect(found.of.map((i) => order[i]).sort()).toEqual([0, 1, 2])
    const of = (i: number) => found.pieces[found.of.indexOf(order.indexOf(i))]
    expect(of(0).box[1]).toBeLessThan(of(1).box[1])
    expect(of(1).box[1]).toBeLessThan(of(2).box[1])
    // every line once, from the top to the bottom, and a price beside its name
    const lines = linesOnWhole({ ratio: of(0).ratio, parts: found.pieces.map((piece, n) => ({ piece: { ...piece, all: [] }, m: { w: shots[n].pixels.w, h: shots[n].pixels.h, read: shots[n].lines } as unknown as Media })) })
    expect(lines.map((l) => l.text)).toEqual(one.map((w) => w.text))
    const middle = (text: string) => { const [, y, , h] = lines.find((l) => l.text === text)!.at!; return y + h / 2 }, row = (middle('Vielen Dank') - middle('Markt am Park')) / 38
    for (const r of new Set(one.map((w) => w.row))) { const [left, right] = one.filter((w) => w.row === r); if (right) expect(Math.abs(middle(left.text) - middle(right.text)) / row).toBeLessThan(0.3) }
  }
})

test('Ein Teil dreht sich mit seinem Foto, hin und zurück', () => {
  const piece: Piece = { all: ['a', 'b'], ...joinPages(parts)[0].pieces[0] }, m = { id: 'a', w: 30, h: 40, props: { piece, edits: { turn: 90 } }, links: [] } as unknown as Media
  const turned = asShown(m).props.piece!
  expect(turned.corners).not.toEqual(piece.corners)
  expect(turned.box).toEqual(piece.box)
  asStored({ by: 'me', props: { piece: turned } }, m).props!.piece!.corners.flat().forEach((v, i) => expect(v).toBeCloseTo(piece.corners.flat()[i], 1))
  expect(turnPiece(piece, 4).corners.flat().every((v, i) => Math.abs(v - piece.corners.flat()[i]) < 0.1)).toBe(true)
})

test('Verglichen wird, was kurz nacheinander aufgenommen wurde, und erst, wenn alle angesehen sind', () => {
  const photo = (id: string, minute: number, props: MediaProps = {}) => ({ id, name: 'a.jpg', mime: 'image/jpeg', w: 3, h: 4, ready: true, createdAt: minute * 60_000, links: [], props: { paper: { corners: [], ratio: 1 }, paperBy: 99, ...props } }) as unknown as Media
  const taken = (time: string): MediaProps => ({ dates: [{ id: 'd', label: 'Aufgenommen', value: `2026-05-04T${time}` }] }), ids = (all: Media[], waiting = false) => piecesOpen(all, waiting).map((m) => m.id)
  expect(ids([photo('a', 0), photo('b', 10), photo('c', 60)])).toEqual(['a', 'b'])
  // when they were taken counts, not when they were added
  expect(ids([photo('a', 0, taken('10:00')), photo('b', 0, taken('10:05')), photo('c', 0, taken('12:00'))])).toEqual(['a', 'b'])
  expect(ids([photo('a', 0, { geo: '52.5,13.4' }), photo('b', 1, { geo: '52.6,13.4' })])).toEqual([])
  // somebody took them apart, or it was compared
  expect(ids([photo('a', 0, { pieceOff: true }), photo('b', 1)])).toEqual([])
  expect(ids([photo('a', 0, { pieceBy: PIECE_VERSION }), photo('b', 1)])).toEqual(['b'])
  const some = [photo('a', 0), photo('b', 1), photo('c', 2, { paper: undefined, paperBy: undefined })]
  expect(ids(some)).toEqual([])
  expect(ids(some, true)).toEqual(['a', 'b'])
})
