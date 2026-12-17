import type * as Y from 'yjs'
import { KIND } from './schema'
import { categoryOf, connectAll, findOrCreateOrg, linksBetween, fittingCategories, liveThings, propsOf, propValue, removeProp, setVal, val } from './ops'

/*
 * People used to have free-text "Firma"/"Position" fields (vCard ORG/TITLE). They are now links to
 * organisations. Runs on the server (relative imports only); safe to repeat.
 * - Firma "X"     → organisation X (reused if one with that name exists) + link "arbeitet bei"
 * - Position "Y"  → that link's role (further positions: "Position: Y" in its note)
 * The old fields are soft-deleted, so their values stay in the field history.
 */

const USER = 'system'

const filled = (t: Y.Map<unknown>, key: string) => propsOf(t, key).filter(([, p]) => propValue(p).trim())

export function needsLegacyOrgConversion(doc: Y.Doc) {
  return liveThings(doc, KIND.person).some(([, t]) => filled(t, 'org').length > 0)
}

export function convertLegacyOrgs(doc: Y.Doc) {
  if (!needsLegacyOrgConversion(doc)) return 0
  let converted = 0
  doc.transact(() => {
    const category = categoryOf(doc, 'works-at').deleted ? (fittingCategories(doc, 'person', 'org')[0]?.id ?? 'works-at') : 'works-at'
    for (const [id, t] of liveThings(doc, KIND.person)) {
      const orgs = filled(t, 'org')
      if (!orgs.length) continue
      const titles = filled(t, 'title').map(([, p]) => propValue(p).trim())
      orgs.forEach(([propId, p], i) => {
        const orgId = findOrCreateOrg(doc, USER, propValue(p))
        if (!linksBetween(doc, id, orgId).length) connectAll(doc, USER, [id, orgId], category, 'ab')
        const link = linksBetween(doc, id, orgId)[0]
        // positions belong to the first company (vCard has only one ORG/TITLE pair anyway)
        if (i === 0 && link && titles.length) {
          if (!val(link.t, 'role')) setVal(doc, USER, link.t, 'role', titles[0])
          const note = val(link.t, 'note')
          const add = titles.slice(1).filter((x) => !note.includes(x)).map((x) => `Position: ${x}`)
          if (add.length) setVal(doc, USER, link.t, 'note', [note, ...add].filter(Boolean).join('\n'))
        }
        removeProp(doc, USER, t, propId)
        converted++
      })
      for (const [propId] of propsOf(t, 'title')) removeProp(doc, USER, t, propId)
      for (const [propId] of propsOf(t, 'org')) removeProp(doc, USER, t, propId) // empty leftovers
    }
  }, 'migration')
  return converted
}
