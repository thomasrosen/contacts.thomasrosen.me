import { beforeEach, describe, expect, test } from 'vitest'
import { tieOf } from '@/model/closest'
import { createFact } from '@/model/facts'
import { byMatter, likelyPeople, matters } from '@/model/matters'
import { takenAt, type Media } from '@/model/media'
import { addLink, createCategory, createThing, liveThings } from '@/model/ops'
import { countElsewhere, type Used } from '@/model/relevance'
import { KIND } from '@/model/schema'
import { createTask } from '@/model/tasks'
import { relevantPeople } from '@/model/together'
import type * as Y from 'yjs'
import { addInvented, date, ME, newBook, parent, person } from './book'

/* What every list sorted by relevance begins with (src/model/matters.ts). */

const DAY = 86_400_000, two = (n: number) => String(n).padStart(2, '0')
/** The day so many days from today. */
const day = (n: number) => {
  const d = new Date(Date.now() + n * DAY)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
let doc: Y.Doc, used: Record<string, Partial<Used>>, photos: Media[], named: Record<string, string[]>

/** Everybody from tests/invented.json, added long ago, so that only what a test says makes a difference. */
beforeEach(async () => {
  doc = await newBook()
  addInvented(doc)
  person(doc, 'Mira Sommer', ME)
  used = {}
  photos = []
  named = {}
  countElsewhere(() => (id) => ({ views: 0, changes: 0, at: 0, ...used[id] }), { live: () => photos, one: (id) => photos.find((m) => m.id === id), with: (_, id) => photos.filter((m) => m.links.some((l) => l.thing === id)), named: () => new Map(Object.entries(named)), state: () => 0 })
})
const longAgo = () => {
  for (const [, t] of liveThings(doc)) for (const key of ['createdAt', 'updatedAt']) t.set(key, Date.now() - 300 * DAY)
}
const meet = (id: string, start: string, guests: string[]) => {
  createThing(doc, ME, KIND.event, [{ key: 'title', value: 'Treffen' }, ...guests.map((value) => ({ key: 'guest', value }))], id)
  date(doc, id, 'Beginn', start)
}
const friend = (id: string) => addLink(doc, ME, id, ME, createCategory(doc, ME, { label: 'befreundet', fromKinds: ['person'], toKinds: ['person'] }), 'both')
const order = (...ids: string[]) => byMatter(doc, ME, ids, (x) => x, (x) => x)

describe('Was gerade wichtig ist', () => {
  test('Wen man bald trifft oder gerade getroffen hat, steht vor der Familie, auch wenn man die viel öfter bearbeitet hat', () => {
    parent(doc, { parent: 'erika', child: ME })
    meet('gestern', day(-1), [ME, 'nele'])
    meet('morgen', day(1), [ME, 'sam'])
    meet('damals', day(-200), [ME, 'yuki'])
    longAgo()
    used = { erika: { views: 60, changes: 200 } }
    expect(order('erika', 'yuki', 'nele', 'sam').slice(0, 2).sort()).toEqual(['nele', 'sam'])
    expect(order('erika', 'yuki')).toEqual(['erika', 'yuki'])
  })

  test('Je näher, desto wichtiger, und das Treffen selbst gehört dazu', () => {
    for (const [n, who] of [[2, 'nele'], [9, 'sam'], [25, 'yuki']] as const) meet(`in${n}`, day(n), [ME, who])
    longAgo()
    expect(order('yuki', 'sam', 'nele')).toEqual(['nele', 'sam', 'yuki'])
    expect(order('in25', 'in9', 'in2')).toEqual(['in2', 'in9', 'in25'])
  })

  test('Zuletzt geöffnet zählt mehr als früher oft geöffnet', () => {
    longAgo()
    used = { nele: { views: 2, at: Date.now() - DAY / 4 }, yuki: { views: 40, at: Date.now() - 60 * DAY }, sam: {} }
    expect(order('sam', 'yuki', 'nele')).toEqual(['nele', 'yuki', 'sam'])
  })

  test('Viel bearbeitet sagt weniger als oft angesehen', () => {
    longAgo()
    used = { nele: { views: 20 }, yuki: { changes: 150 } }
    expect(order('yuki', 'nele')).toEqual(['nele', 'yuki'])
  })

  test('Freunde stehen vor entfernter Familie und vor denen, die gestorben sind', () => {
    parent(doc, { parent: 'erika', child: ME })
    parent(doc, { parent: 'yuki', child: 'erika' })
    parent(doc, { parent: 'ada', child: ME })
    friend('nele')
    longAgo()
    expect(order('yuki', 'ada', 'erika', 'nele').slice(0, 2)).toEqual(['nele', 'erika'])
  })

  test('Aufgaben, Geburtstage, Fakten und Fotos dieser Tage zählen mit', () => {
    friend('nele')
    date(doc, 'nele', 'Geburtstag', `1992${day(2).slice(4)}`)
    friend('sam')
    const task = createTask(doc, ME, { title: 'Kuchen backen', due: day(1), who: 'yuki' })
    createFact(doc, ME, { text: 'Selma singt gern', about: ['selma'] })
    const written = [...liveThings(doc, KIND.fact)].at(-1)![1]
    longAgo()
    written.set('createdAt', Date.now())
    photos = [{ id: 'foto001', name: 'a.jpg', mime: 'image/jpeg', createdAt: Date.now(), links: [{ id: 'l1', thing: 'ömer' }], props: { dates: [{ id: 'd1', label: 'Aufgenommen', value: day(-1) }] } } as unknown as Media]
    expect(takenAt(photos[0])).toBe(day(-1))
    const { of } = matters(doc, ME)
    expect(of('nele')).toBeGreaterThan(of('sam'))
    for (const id of ['yuki', 'selma', 'ömer', 'foto001', task]) expect(of(id), id).toBeGreaterThan(of('laura-m') + 0.3)
  })

  test('Wen ein Text nennt, den man gestern geöffnet hat, rückt etwas auf, und von vielen Genannten jeder weniger', () => {
    const text = (id: string) => ({ id, name: `${id}.md`, mime: 'text/markdown', createdAt: Date.now() - 300 * DAY, links: [], props: {} }) as unknown as Media
    photos = [text('notiz'), text('liste'), text('alt')]
    named = { notiz: [ME, 'nele'], liste: ['sam', ...Array.from({ length: 40 }, (_, i) => `x${i}`)], alt: ['yuki'] }
    used = { notiz: { views: 1, at: Date.now() - DAY }, liste: { views: 1, at: Date.now() - DAY }, alt: { views: 1, at: Date.now() - 90 * DAY } }
    meet('morgen', day(1), [ME, 'selma'])
    longAgo()
    expect(order('yuki', 'sam', 'nele', 'selma')).toEqual(['selma', 'nele', 'sam', 'yuki'])
    expect(matters(doc, ME).of('nele')).toBeGreaterThan(matters(doc, ME).of('sam') + 0.1)
  })

  test('Ein Text über jemanden, den man morgen trifft, rückt etwas auf, aber nicht vor ihn und keinen Schritt weiter', () => {
    const text = (id: string) => ({ id, name: `${id}.md`, mime: 'text/markdown', createdAt: Date.now() - 300 * DAY, links: [], props: {} }) as unknown as Media
    photos = [text('notiz'), text('andere')]
    named = { notiz: ['sam', 'yuki'], andere: ['yuki'] }
    meet('morgen', day(1), [ME, 'sam'])
    longAgo()
    const { of } = matters(doc, ME)
    expect(of('sam')).toBeGreaterThan(of('notiz') * 2)
    expect(of('notiz')).toBeGreaterThan(of('andere') + 0.3)
    expect(of('yuki')).toBeCloseTo(of('selma'), 1)
  })

  test('Wen man beim Schreiben vorgeschlagen bekommt, ist dieselbe Reihenfolge, ohne einen selbst', () => {
    meet('morgen', day(1), [ME, 'sam'])
    longAgo()
    expect(likelyPeople(doc, ME, 3)[0]).toBe('sam')
    expect(likelyPeople(doc, ME, 50)).not.toContain(ME)
    expect(likelyPeople(doc, ME, 3, new Set(['sam']))).not.toContain('sam')
  })

  test('Auf der Seite von jemandem zählt, was die beiden verbindet, und Familie allein nicht mehr als viel Gemeinsames', () => {
    parent(doc, { parent: 'yuki', child: 'erika' })
    parent(doc, { parent: 'erika', child: 'nele' })
    for (let i = 0; i < 12; i++) meet(`treff${i}`, day(-200 - i), ['nele', 'sam'])
    meet('einmal', day(-200), ['nele', 'yuki'])
    longAgo()
    expect(tieOf(doc, 'nele', 'yuki')).toBeGreaterThan(tieOf(doc, 'nele', 'sam'))
    expect(relevantPeople(doc, 'nele', []).map((x) => x.id)).toEqual(['yuki', 'sam'])
    for (let i = 0; i < 30; i++) meet(`mehr${i}`, day(-300 - i), ['nele', 'sam'])
    expect(relevantPeople(doc, 'nele', []).map((x) => x.id)).toEqual(['sam', 'yuki'])
    expect(relevantPeople(doc, 'nele', [], undefined, (id) => (id === 'yuki' ? 4 : 0)).map((x) => x.id)).toEqual(['yuki', 'sam'])
  })
})
