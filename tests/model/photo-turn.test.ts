import { describe, expect, test } from 'vitest'
import { applyPatch, asShown, asStored, turnOf, turnPatch, type Media, type MediaPatch } from '@/model/media'

/** 400 × 200 px: somebody at the top left, a sign at the bottom right. */
const photo = (): Media => ({
  id: 'm', seq: 1, name: 'a.jpg', mime: 'image/jpeg', size: 1, hash: 'h', w: 400, h: 200, ready: true, preview: 'ok',
  props: { faces: [{ t: 'circle', x: 10, y: 20, r: 5 }], facesBy: 2, looks: [{ x: 10, y: 20, r: 5, q: 80 }], looksBy: 1 },
  links: [
    { id: 'anna', thing: 'anna', shape: { t: 'circle', x: 10, y: 20, r: 5 } },
    { id: 'sign', thing: 'org', shape: { t: 'rect', x: 70, y: 60, w: 20, h: 30 } },
    { id: 'loose', thing: 'ben' },
  ],
  createdAt: 0, createdBy: 'ich', updatedAt: 0, updatedBy: 'ich',
})
/** What the app does: the change is made in what is seen and kept in what is stored. */
const change = (m: Media, p: MediaPatch) => applyPatch(m, asStored(p, m), 1)
const turn = (m: Media, by: number) => change(m, turnPatch(m, 'ich', by))

describe('a turned photo', () => {
  test('keeps everything stored about it, whichever way it is turned', () => {
    const was = photo(), m = turn(was, -90)
    expect(turnOf(m)).toBe(270)
    expect([m.w, m.h, m.links, m.props.faces]).toEqual([was.w, was.h, was.links, was.props.faces])
  })

  test('shows every spot where it is seen', () => {
    // clockwise: what was at the top left is at the top right
    const right = asShown(turn(photo(), 90))
    expect([right.w, right.h]).toEqual([200, 400])
    expect(right.links[0].shape).toEqual({ t: 'circle', x: 80, y: 10, r: 10 })
    expect(right.links[1].shape).toEqual({ t: 'rect', x: 10, y: 70, w: 30, h: 20 })
    expect(right.links[2].shape).toBeUndefined()
    expect(right.props.faces![0]).toEqual({ t: 'circle', x: 80, y: 10, r: 10 })
    expect(right.props.looks![0]).toEqual({ x: 80, y: 10, r: 10, q: 80 })
    const left = asShown(turn(photo(), -90))
    expect(left.links[0].shape).toEqual({ t: 'circle', x: 20, y: 90, r: 10 })
    const over = asShown(turn(photo(), 180))
    expect([over.w, over.h, over.links[0].shape]).toEqual([400, 200, { t: 'circle', x: 90, y: 80, r: 5 }])
  })

  test('takes a spot marked in it and shows it there again', () => {
    for (const by of [90, 180, 270]) {
      const m = turn(photo(), by), shape = { t: 'circle' as const, x: 30, y: 40, r: 8 }, sign = { t: 'rect' as const, x: 5, y: 15, w: 25, h: 35 }
      const shown = asShown(change(m, { by: 'ich', links: [{ id: 'new', thing: 'cora', shape }, { id: 'sign', thing: 'org', shape: sign }], props: { faces: [shape] } }))
      expect(shown.links.find((l) => l.id === 'new')!.shape).toEqual(shape)
      expect(shown.links.find((l) => l.id === 'sign')!.shape).toEqual(sign)
      expect(shown.props.faces).toEqual([shape])
    }
  })

  test('is as it was after four times, with nothing left of it', () => {
    let m = photo()
    for (let i = 0; i < 4; i++) m = turn(m, -90)
    expect(m.props.edits).toBeUndefined()
    expect(asShown(m)).toBe(m)
  })

  test('is looked at once more for faces, and counts as changed by whoever turned it', () => {
    const m = turn(photo(), 90)
    expect([m.props.facesBy, m.props.looksBy, m.updatedBy, m.updatedAt]).toEqual([undefined, undefined, 'ich', 1])
  })
})
