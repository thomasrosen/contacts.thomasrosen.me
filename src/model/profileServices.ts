import type * as Y from 'yjs'
import { newProp, newThing, setProps } from './migrate'
import { LANG_GROUP, USER_GROUP } from './profileTemplate'
import { getRoots, KIND } from './schema'

/*
 * Templates every address book gets once: Wikipedia and Wikidata (since 2026-12-22). They have
 * fixed ids, so a deleted one stays deleted; one with that name made by hand is left as it is.
 */
export const DEFAULT_SERVICES = [
  { id: 'service-wikipedia', label: 'Wikipedia', url: `${LANG_GROUP}.wikipedia.org/wiki/${USER_GROUP}` },
  { id: 'service-wikidata', label: 'Wikidata', url: 'wikidata.org/wiki/(?<U>Q[0-9]+)' },
]

function missing(doc: Y.Doc) {
  const { things } = getRoots(doc)
  const names = new Set<string>()
  for (const [, t] of things) {
    if (t.get('kind') !== KIND.socialService || t.get('deletedAt')) continue
    for (const p of (t.get('props') as Y.Map<Y.Map<unknown>> | undefined)?.values() ?? [])
      if (p.get('key') === 'label' && !p.get('deletedAt')) names.add(String(p.get('value') ?? '').trim().toLowerCase())
  }
  return DEFAULT_SERVICES.filter((s) => !things.has(s.id) && !names.has(s.label.toLowerCase()))
}

export const needsDefaultServices = (doc: Y.Doc) => missing(doc).length > 0

export function ensureDefaultServices(doc: Y.Doc) {
  const { things } = getRoots(doc)
  const now = Date.now()
  const s = { at: now, by: 'system' }
  doc.transact(() => {
    for (const service of missing(doc)) {
      const t = newThing(KIND.socialService, undefined, now)
      setProps(t, [newProp('label', service.label, 0, s), newProp('url', service.url, 1, s)])
      things.set(service.id, t)
    }
  }, 'migration')
}
