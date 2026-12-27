import { describe, expect, test } from 'vitest'
import { isId, isShortId, isUuid, lengthFor, shortId } from '@/model/ids'
import { addLink, displayName, getThing } from '@/model/ops'
import { exportVCards } from '@/model/vcard'
import { parseFile } from '@/model/vcardImport'
import { mentionsIn, mentionText, seedUpdate, textIn } from '@/model/writtenText'
import * as Y from 'yjs'
import { newBook, person } from './book'

const OLD = 'f9363ee7-822e-4261-b19a-b7d8377740bb'

describe('Kurze IDs', () => {
  test('sieben Zeichen, ohne verwechselbare, nie ein Wort oder eine Zahl', () => {
    const all = Array.from({ length: 20_000 }, () => shortId())
    for (const id of all) expect(id).toMatch(/^(?=.*[2-9])(?=.*[A-Za-z])[2-9A-HJ-NP-Za-km-z]{7}$/)
    expect(new Set(all).size).toBe(all.length)
  })

  test('sie werden länger, wenn es viele gibt', () => {
    expect([0, 15_000, 150_000, 170_000, 1_200_000, 1_300_000].map(lengthFor)).toEqual([7, 7, 7, 8, 8, 9])
  })

  test('alte und kurze gelten, Wörter nicht', () => {
    expect([OLD, 'k7Rm2xP', shortId(9)].every(isId)).toBe(true)
    for (const no of ['sibling', 'founded', 'works-at', 'a1b2c3', '1234567', 'texts', '../k7Rm2xP', '']) expect(isId(no)).toBe(false)
    expect([isUuid(OLD), isShortId(OLD), isUuid('k7Rm2xP')]).toEqual([true, false, false])
  })

  test('der Anfang eines Textes ist auf jedem Gerät derselbe, bei alten IDs wie bisher', () => {
    const client = (id: string) => [...Y.parseUpdateMeta(seedUpdate(id, 'Hallo')).to.keys()][0]
    expect(client(OLD)).toBe(0xf9363ee7 >>> 1)
    expect(client('k7Rm2xP')).toBeGreaterThan(0)
    expect(client('k7Rm2xP')).not.toBe(client('k7Rm2xQ'))
    // two devices that begin the same text do not write it twice
    expect(textIn(Y.mergeUpdates([seedUpdate('k7Rm2xP', 'Hallo'), seedUpdate('k7Rm2xP', 'Hallo')]))).toBe('Hallo')
  })

  test('in Texten', () => {
    expect(mentionsIn(`Mit ${mentionText(['k7Rm2xP'], 'Anna')}.`)[0].ids).toEqual(['k7Rm2xP'])
  })

  test('in einer vCard und zurück', async () => {
    const doc = await newBook()
    person(doc, 'Anna Muster', 'k7Rm2xP')
    person(doc, 'Ben Muster', OLD)
    addLink(doc, 'ich', 'k7Rm2xP', OLD, 'sibling', 'both')
    const cards = parseFile(exportVCards(doc, ['k7Rm2xP', OLD]))
    expect(cards.map((c) => c.uid)).toEqual(['k7Rm2xP', OLD])
    expect(cards.map((c) => c.related[0]?.uid)).toEqual([OLD, 'k7Rm2xP'])
    expect(displayName(getThing(doc, 'k7Rm2xP'))).toBe('Anna Muster')
  })
})
