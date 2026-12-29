import { describe, expect, it } from 'vitest'
import { notesLeft, struck } from '@/model/crashGuard'

describe('a page that ended while it worked on a file', () => {
  it('leaves the notes of pages that are gone, not of those that are open', () => {
    const stored = { 'working-on a': '["see:1","2"]', 'working-on b': '["3"]', 'working-on c': 'not json', ui: '{}', 'ended-at': '{}' }
    expect(notesLeft(stored, (page) => page === 'b')).toEqual({ files: ['see:1', '2'], keys: ['working-on a', 'working-on c'] })
    expect(notesLeft(stored, () => true)).toEqual({ files: [], keys: [] })
  })

  it('counts each file once per page that ended', () => {
    const once = struck({}, ['1', 'see:1', '1'])
    expect(once).toEqual({ '1': 1, 'see:1': 1 })
    expect(struck(once, ['1'])).toEqual({ 'see:1': 1, '1': 2 })
  })

  it('forgets the oldest when there are too many', () => {
    const all = struck(struck({ a: 2, b: 1 }, ['c']), ['a'], 2)
    expect(all).toEqual({ c: 1, a: 3 })
  })
})
