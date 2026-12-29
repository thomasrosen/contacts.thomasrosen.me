import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { drawn, symbolPath } from '../../src/components/symbols'
import { TEXTS } from '../../src/i18n'
import { categoryMark, setEmoji, setMark } from '../../src/model/mark'
import { categoryOf, createCategory, getThing } from '../../src/model/ops'
import { createOrgCategory, ensurePlaceCategories, orgCategories, personLabels, setPersonLabel } from '../../src/model/places'
import { SYMBOLS } from '../../src/model/symbolNames'

const label = (emoji = '') => {
  const doc = new Y.Doc(), id = createOrgCategory(doc, 'test', 'Verein', emoji), t = getThing(doc, id)!
  return { doc, t, mark: () => categoryMark(id, t) }
}

describe('symbols', () => {
  it('all have a drawing and a name', () => {
    expect([...drawn].sort()).toEqual([...SYMBOLS].sort())
    expect(SYMBOLS.filter((s) => !symbolPath(s) || !(`symbols.${s.replaceAll('_', '-')}` in TEXTS))).toEqual([])
    expect(new Set(SYMBOLS).size).toBe(SYMBOLS.length)
  })
  it('take the place of every emoji the app came with', () => {
    const doc = new Y.Doc()
    ensurePlaceCategories(doc)
    const all = [...orgCategories(doc), ...personLabels(doc)]
    expect(all.length).toBeGreaterThan(50)
    // a symbol that is there, or only a colour
    expect(all.filter((c) => !/^:(#[0-9a-f]{6}|[a-z0-9_]+)$/.test(c.mark) || (/^:\w/.test(c.mark) && !SYMBOLS.includes(c.mark.slice(1)))).map((c) => `${c.label} ${c.mark}`)).toEqual([])
    expect(orgCategories(doc).find((c) => c.id === 'org-category-red')?.mark).toBe(':#ff3b30')
  })
})

describe('what a category is shown with', () => {
  it('is a symbol, a colour, both or neither', () => {
    const { doc, t, mark } = label('🍰')
    expect(mark()).toBe(':cake')
    setMark(doc, 'test', t, { color: '#FF8A00' })
    expect(mark()).toBe(':cake#ff8a00')
    setMark(doc, 'test', t, { icon: '' })
    expect(mark()).toBe(':#ff8a00')
    setMark(doc, 'test', t, { color: '' })
    expect(mark()).toBe('')
    setMark(doc, 'test', t, { icon: 'music_note' })
    expect(mark()).toBe(':music_note')
  })
  it('stays an emoji where no symbol says the same', () => {
    const { doc, t, mark } = label('🦄')
    expect(mark()).toBe('🦄')
    setMark(doc, 'test', t, { color: '#ff8a00' })
    setMark(doc, 'test', t, { color: '' })
    expect(mark()).toBe('🦄')
    setMark(doc, 'test', t, { icon: '' })
    expect(mark()).toBe('')
  })
  it('follows an emoji given later', () => {
    const { doc, t, mark } = label('🍰')
    setMark(doc, 'test', t, { icon: 'music_note', color: '#ff8a00' })
    setEmoji(doc, 'test', t, '🍕')
    expect(mark()).toBe(':local_pizza')
  })
  it('works for addresses nobody has set up, and for connections', () => {
    const doc = new Y.Doc()
    setPersonLabel(doc, 'test', { key: 'ferien', label: 'Ferien', emoji: '', mark: '', type: '', uses: [] }, (t) => setMark(doc, 'test', t, { icon: 'cottage' }))
    expect(personLabels(doc).find((l) => l.label === 'Ferien')?.mark).toBe(':cottage')
    expect(categoryOf(doc, createCategory(doc, 'test', { label: 'kennt', color: '#2962ff' })).icon).toBe('')
    expect(categoryOf(doc, createCategory(doc, 'test', { label: 'liebt', icon: 'favorite' })).icon).toBe('favorite')
  })
})
