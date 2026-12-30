import { expect, test } from 'vitest'
import { framesOf, partsOf, type Frame, type Part } from '@/model/areas/frames'

const people = (...of: [string, string[]][]) => of.map(([id, areas]) => ({ id, areas }))
/** Nobody stands in a rectangle of an area they are not in, and everybody in one of each area they are in. */
function sound(parts: Part[], frames: Frame[]) {
  expect(new Set(parts.map((p) => `${p.col},${p.row}`)).size).toBe(parts.length)
  for (const f of frames) {
    const mine = f.parts.map((i) => parts[i]), c0 = Math.min(...mine.map((p) => p.col)), c1 = Math.max(...mine.map((p) => p.col)), r0 = Math.min(...mine.map((p) => p.row)), r1 = Math.max(...mine.map((p) => p.row))
    for (const p of parts) if (p.col >= c0 && p.col <= c1 && p.row >= r0 && p.row <= r1) expect(p.areas).toContain(f.area)
  }
  parts.forEach((p, i) => p.areas.forEach((a) => expect(frames.filter((f) => f.area === a && f.parts.includes(i))).toHaveLength(1)))
}

test('a frame never holds somebody who is not in its area', () => {
  // family and choir overlap in Anna, most are only in the address book, some only in the family or the choir:
  // no row of parts can do that, a grid can
  const shown = ['choir', 'family', 'main']
  const parts = partsOf(people(['anna', ['main', 'family', 'choir']], ['clara', ['family']], ['selma', ['choir']], ['max', ['main', 'choir']], ['ada', ['main']], ['sam', ['main']], ['erika', ['main', 'family']]), shown)
  const frames = framesOf(parts, shown)
  sound(parts, frames)
  // one rectangle each, the biggest area first: it is drawn outermost
  expect(frames.map((f) => f.area)).toEqual(['main', 'choir', 'family'])
})

test('three areas that overlap in pairs, with nobody in all three: still one rectangle each', () => {
  const shown = ['choir', 'family', 'garden', 'main']
  const parts = partsOf(people(['ada', ['main']], ['anna', ['family']], ['max', ['choir']], ['sam', ['choir']], ['erika', ['family', 'choir']], ['selma', ['choir', 'main']], ['clara', ['family', 'main']]), shown)
  const frames = framesOf(parts, shown)
  sound(parts, frames)
  expect(frames.map((f) => f.area).sort()).toEqual(shown)
})

test('an area nobody is in is shown, and whoever is in no shown area stands outside', () => {
  const parts = partsOf(people(['anna', ['main']], ['clara', ['family']]), ['main', 'garden'])
  expect(parts.map((p) => [p.areas.join(), p.ids.join()]).sort()).toEqual([['', 'clara'], ['garden', ''], ['main', 'anna']])
  const frames = framesOf(parts, ['main', 'garden'])
  sound(parts, frames)
  expect(frames.map((f) => f.area)).toEqual(['main', 'garden'])
})

test('where no grid keeps an area together, it gets several rectangles, never a wrong one', () => {
  // four areas, every pair of them overlaps, and each has people of its own
  const shown = ['a', 'b', 'c', 'd'], of: [string, string[]][] = []
  shown.forEach((x, i) => (of.push([x, [x]]), shown.slice(i + 1).forEach((y) => of.push([x + y, [x, y]]))))
  const parts = partsOf(people(...of), shown), frames = framesOf(parts, shown)
  sound(parts, frames)
  expect(frames.length).toBeGreaterThan(4)
  // the same picture whatever order they come in
  expect(partsOf(people(...[...of].reverse()), shown).map((p) => [p.areas.join(), p.col, p.row])).toEqual(parts.map((p) => [p.areas.join(), p.col, p.row]))
})

test('one area alone, or none: one part', () => {
  expect(partsOf(people(['anna', ['main']], ['ada', ['main']]), ['main'])).toEqual([{ areas: ['main'], ids: ['anna', 'ada'], col: 0, row: 0 }])
  expect(partsOf([], [])).toEqual([])
})
