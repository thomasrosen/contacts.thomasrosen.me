import type * as Y from 'yjs'
import { displayName, liveThings, memoDoc, nicknamesOf, val } from './ops'
import { asPlace, factPlaceNames } from './factPlaces'
import { placeInfo } from './places'
import { KIND } from './schema'
import { fold } from './text'
import { topicNames } from './topics'

/** A name that may stand in a fact. Several ids: more than one person goes by it. loose: also in the plural ("Oliven"). */
export type Known = { name: string; ids: string[]; person?: boolean; loose?: boolean; /** a place that is also an ordinary word ("Essen"): only after "in", "nach" … */ word?: boolean; /** a place from an address */ area?: boolean }

/** Every name in the address book that a sentence can mean, the longest first ("Anna Berg" before "Anna"). */
export const knownNames = (doc: Y.Doc): Known[] =>
  memoDoc(doc, 'factNames', { keys: ['givenName', 'familyName', 'additionalName', 'nickname', 'name', 'label', 'title', 'adr', 'geo'] }, () => {
    const out = new Map<string, Known>()
    const add = (name: string, id: string, more: Partial<Known> = {}) => {
      const key = fold(name.trim())
      if (key.length < 2) return
      const k = out.get(key)
      if (!k) out.set(key, { name: name.trim(), ids: [id], ...more })
      else if (!k.ids.includes(id) && !!k.person === !!more.person) k.ids.push(id)
    }
    for (const [id, t] of liveThings(doc, KIND.person)) {
      const given = val(t, 'givenName').trim(), family = val(t, 'familyName').trim()
      add(displayName(t), id, { person: true })
      if (given && family) add(`${given} ${family}`, id, { person: true })
      if (given) add(given, id, { person: true })
      for (const n of nicknamesOf(t)) add(n.name, id, { person: true })
    }
    for (const [id, t] of liveThings(doc, KIND.org)) if (val(t, 'name').trim()) add(val(t, 'name'), id)
    // everything that stands in addresses; what is only a name and means the same ("Köln") does not count twice
    const areas = new Set<string>()
    for (const p of factPlaceNames(doc)) {
      if (out.has(fold(p.name))) continue
      add(p.name, p.id, { area: true, ...(p.word ? { word: true } : {}) })
      areas.add(fold(p.name))
    }
    for (const [id, t] of liveThings(doc, KIND.place)) if (asPlace(doc, id) === id) add(placeInfo(doc, id, t).name, id)
    for (const [id, t] of liveThings(doc, KIND.event)) if (val(t, 'title').trim() && !areas.has(fold(val(t, 'title').trim()))) add(val(t, 'title'), id)
    for (const [id, t] of liveThings(doc, KIND.topic)) if (asPlace(doc, id) === id) for (const n of topicNames(t)) add(n, id, { loose: true })
    return [...out.values()].sort((a, b) => b.name.length - a.name.length)
  })
