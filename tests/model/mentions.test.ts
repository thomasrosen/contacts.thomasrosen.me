import { describe, expect, it } from 'vitest'
import { keepMarks, mentionsIn, mentionText, putMention, withoutMarks } from '../../src/model/writtenText'

const NAMES: Record<string, string> = { anna: 'Anna Berg', 'adr:locality|DE|Köln': 'Köln' }
const name = (id: string) => NAMES[id] ?? ''

describe('Mentions in a text', () => {
  it('are written as @{ID} or @{ID|words}, with a backslash where one is needed', () => {
    expect(mentionText(['anna'])).toBe('@{anna}')
    expect(mentionText(['anna', 'ben'], 'die\nbeiden')).toBe('@{anna,ben|die\nbeiden}')
    const odd = mentionText(['adr:locality|DE|Köln'], 'a|b}c\\')
    expect(odd).toBe('@{adr:locality\\|DE\\|Köln|a\\|b\\}c\\\\}')
    expect(mentionsIn(`x ${odd} y`)).toMatchObject([{ ids: ['adr:locality|DE|Köln'], words: 'a|b}c\\' }])
    expect(mentionsIn('mail@example.org @{} @{anna\n}')).toEqual([])
  })
  it('read as names and words', () => {
    expect(withoutMarks('Mit @{anna} und @{ben|ihrem Bruder}%{c|a1b2c3} in @{adr:locality\\|DE\\|Köln}.', name)).toBe('Mit Anna Berg und ihrem Bruder in Köln.')
  })
  it('stay when somebody changes the text who only sees it as it is read', () => {
    const raw = 'Mit @{anna} und @{ben|ihrem Bruder} hier.'
    const change = (next: string) => keepMarks(raw, next, name)
    expect(change('Heute mit Anna Berg und ihrem Bruder hier.')).toBe('Heute mit @{anna} und @{ben|ihrem Bruder} hier.')
    expect(change('Mit Anna Berg und ihrem kleinen Bruder hier.')).toBe('Mit @{anna} und @{ben|ihrem kleinen Bruder} hier.')
    // a name that is changed is only text, words that are gone take their mention along
    expect(change('Mit Anna und ihrem Bruder hier.')).toBe('Mit Anna und @{ben|ihrem Bruder} hier.')
    expect(change('Mit Anna Berg und hier.')).toBe('Mit @{anna} und hier.')
    expect(change('Mit Anna Berg und ihrem Hund')).not.toContain('@{ben')
  })
  it('stay between lines that are changed', () => {
    expect(keepMarks('eins\n@{anna}\nzwei', '1\nAnna Berg\n2', name)).toBe('1\n@{anna}\n2')
  })
  it('never change what was written, whatever it was', () => {
    let seed = 7
    const roll = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n)
    const bits = ['a', 'b ', '}', '|', '\\', '\n', '@{anna}', '@{ben|b a}', '%{c|a1b2c3}', '@{anna,ben|x\\}y}', '@']
    const text = (n: number) => Array.from({ length: n }, () => bits[roll(bits.length)]).join('')
    for (let i = 0; i < 4000; i++) {
      const raw = text(8), shown = withoutMarks(raw, name), from = roll(shown.length + 1), to = from + roll(shown.length - from + 1)
      const next = shown.slice(0, from) + ['', 'c', 'cc ', '}'][roll(4)] + shown.slice(to)
      const out = keepMarks(raw, next, name)
      // what is typed can become a sign itself
      if (withoutMarks(next, name) !== next || /[@%]\{?$|^[\\}|]/.test(shown.slice(0, from).slice(-2))) continue
      if (withoutMarks(out, name) !== next) throw new Error(JSON.stringify({ raw, next, out }))
      expect({ raw, next, out, reads: withoutMarks(out, name) }).toMatchObject({ reads: next })
    }
  })
  it('take the place of a name that is typed after an @', () => {
    const raw = '@{ben|Er} kennt @An gut', at = withoutMarks(raw).indexOf('@An')
    expect(putMention(raw, at, at + 3, ['anna'])).toBe('@{ben|Er} kennt @{anna} gut')
  })
})
