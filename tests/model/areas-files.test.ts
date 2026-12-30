import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { areasForFile, mayChangeFile, mayTakeFileOut, refusesFileChange } from '@/model/areas/files'
import { areasIn, createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea, intoAreas, workIn } from '@/model/areas/route'
import { MAIN, ownAreaId } from '@/model/areas/scope'
import type { Media } from '@/model/media'
import { addProp, propsOf } from '@/model/ops'
import { person, thing } from './book'

/* Where a new photo or file goes when nobody says, and what somebody may do with one (src/model/areas/files.ts). */

function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const family = createArea(doc, 'anna', { name: 'Familie' }, 'fam'), choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
  viewAs(doc, { user: 'anna' })
  person(doc, 'Laura Müller')
  intoArea(doc, family, () => person(doc, 'Clara Becker'))
  intoArea(doc, choir, () => person(doc, 'Selma Vogt'))
  intoArea(doc, family, () => addProp(doc, 'anna', thing(doc, 'selma'), 'note', { value: 'singt im Alt' }))
  return { doc, family, choir, own: ownAreaId('anna')! }
}
const file = (areas?: string[], createdBy = 'anna') => ({ createdBy, props: areas ? { areas } : {} }) as Pick<Media, 'props' | 'createdBy'>

test('something new that belongs to nothing is only for whoever adds it: their own area, made if it is not there', () => {
  const { doc, own } = book()
  expect(areasIn(doc).map((a) => a.id)).not.toContain(own)
  expect(areasForFile(doc, 'anna', {})).toEqual([own])
  expect(areasIn(doc).map((a) => a.id)).toContain(own)
})

test('added to somebody it lies in all the areas they are in; a note, a comment and a transcript where theirs is', () => {
  const { doc, family, choir, own } = book()
  expect(areasForFile(doc, 'anna', { things: ['clara'] })).toEqual([family])
  expect(areasForFile(doc, 'anna', { things: ['clara', 'laura'] }).sort()).toEqual([family, MAIN].sort())
  expect(areasForFile(doc, 'anna', { things: ['selma'] }).sort()).toEqual([choir, family].sort())
  // the note of her that is only in the family's area
  const [note] = propsOf(thing(doc, 'selma'), 'note')[0]
  expect(areasForFile(doc, 'anna', { id: note, props: { noteOf: 'selma' } })).toEqual([family])
  expect(areasForFile(doc, 'anna', { props: { comment: { on: 'selma', prop: note } } })).toEqual([family])
  // on a file: where the file lies
  const other = (id: string) => (id === 'recording' ? file([choir]) : undefined)
  expect(areasForFile(doc, 'anna', { props: { transcriptOf: 'recording' } }, other)).toEqual([choir])
  expect(areasForFile(doc, 'anna', { props: { comment: { on: 'recording' } } }, other)).toEqual([choir])
  // somebody nobody knows here: as if it belonged to nothing
  expect(areasForFile(doc, 'anna', { things: ['nobody'] })).toEqual([own])
})

test('what was chosen wins: for this one thing, or as where new things go', () => {
  const { doc, family, choir } = book()
  workIn(doc, [choir])
  expect(areasForFile(doc, 'anna', {})).toEqual([choir])
  // somebody it belongs to still says more
  expect(areasForFile(doc, 'anna', { things: ['clara'] })).toEqual([family])
  expect(intoAreas(doc, [family, choir], () => areasForFile(doc, 'anna', { things: ['laura'] })).sort()).toEqual([choir, family].sort())
})

test('only where they may write: reading an area does not put anything there', () => {
  const { doc, family, own } = book()
  setMember(doc, family, 'ben', 'read')
  viewAs(doc, { user: 'ben' })
  expect(areasForFile(doc, 'ben', { things: ['clara'] })).toEqual([ownAreaId('ben')])
  expect(mayChangeFile(doc, file([family]))).toBe(false)
  expect(refusesFileChange(doc, file([family]), { by: 'ben', props: { title: 'x' } })?.what).toBe('read')
  // with the right to write: change and add, take out only their own
  const give = (right: 'write' | 'moderate') => (viewAs(doc, { user: 'anna' }), setMember(doc, family, 'ben', right), viewAs(doc, { user: 'ben' }))
  give('write')
  expect(mayChangeFile(doc, file([family]))).toBe(true)
  expect(refusesFileChange(doc, file([family]), { by: 'ben', props: { title: 'x' } })).toBeUndefined()
  expect(mayTakeFileOut(doc, file([family]), family)).toBe(false)
  expect(mayTakeFileOut(doc, file([family], 'ben'), family)).toBe(true)
  expect(refusesFileChange(doc, file([family, own]), { by: 'ben', deleted: true })?.what).toBe('file')
  expect(refusesFileChange(doc, file([family]), { by: 'ben', areas: { out: [family] } })?.what).toBe('file')
  // who moderates takes out what others added, who sees everything too
  give('moderate')
  expect(refusesFileChange(doc, file([family]), { by: 'ben', deleted: true })).toBeUndefined()
  viewAs(doc, { user: 'anna', admin: true })
  expect(refusesFileChange(doc, file([own]), { by: 'anna', deleted: true })).toBeUndefined()
})
