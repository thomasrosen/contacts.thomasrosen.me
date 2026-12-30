import * as Y from 'yjs'
import { checkTakeOutThing, managesAll, NotYours } from '../areas/takeOut'
import { extraOf } from '../address'
import { getRoots, KIND, type YThing, type YProp } from '../schema'
import { copySources } from '../sources'
import { linksOf, nickKey, linksBetween, LINK_DETAIL_KEYS, detailVal, linkNick, dirRelative, addLink, copyLinkDetails } from './links'
import { nickOf, nicknamesOf, sameNick, setCore } from './people'
import { photosOf, photosMap, currentPhoto } from './photos'
import { propValue, propsOf, addPropRaw, propById, softDeleteThing, val, setVal, stamp, getThing, createThing } from './things'

// ---------------------------------------------------------------- merge

function copyProps(from: YThing, to: YThing, user: string) {
  const sig = (p: YProp) => `${p.get('key')}|${p.get('label') ?? ''}|${propValue(p).trim().toLowerCase()}|${JSON.stringify(extraOf(p))}`
  const have = new Map(propsOf(to).map(([, p]) => [sig(p), p]))
  for (const [, p] of propsOf(from)) {
    if (!propValue(p).trim() && !Object.keys(extraOf(p)).length) continue
    const same = have.get(sig(p))
    if (same) {
      copySources(p, same)
      continue
    }
    const id = addPropRaw(to, user, p.get('key') as string, {
      value: propValue(p),
      label: p.get('label') as string,
      comment: p.get('comment') as string,
      text: p.get('value') instanceof Y.Text,
      extra: extraOf(p),
    })
    const made = propById(to, id)!
    copySources(p, made)
    have.set(sig(p), made)
  }
}

/**
 * Merge several things of the same kind into the oldest one. Nothing is dropped: props are
 * unioned (exact duplicates skipped), photos and links move over; the others go to the trash.
 */
export function mergeThings(doc: Y.Doc, user: string, ids: string[]) {
  if (!managesAll(doc)) throw new NotYours('merge')
  const { things, core } = getRoots(doc)
  const sorted = [...ids].sort((a, b) => ((things.get(a)?.get('createdAt') as number) ?? 0) - ((things.get(b)?.get('createdAt') as number) ?? 0))
  const target = sorted[0]
  const tt = things.get(target)!
  const sources = sorted.slice(1)
  doc.transact(() => {
    for (const sid of sources) {
      const s = things.get(sid)
      if (!s) continue
      copyProps(s, tt, user)
      for (const ph of photosOf(s)) {
        const m = photosMap(tt)
        if (m.has(ph.id)) continue
        const info = new Y.Map<unknown>()
        m.set(ph.id, info)
        info.set('addedAt', ph.addedAt)
        info.set('addedBy', ph.addedBy)
        if (ph.media !== undefined) info.set('media', ph.media)
      }
      if (!currentPhoto(tt) && currentPhoto(s)) tt.set('photo', currentPhoto(s))
      if (core.has(sid)) {
        core.set(target, true)
        core.delete(sid)
      }
      for (const l of linksOf(doc, sid, true)) {
        const other = l.from === sid ? l.to : l.from
        softDeleteThing(doc, user, l.id)
        if (other === target || sources.includes(other)) continue
        const from = l.from === sid ? target : l.from
        const to = l.to === sid ? target : l.to
        // the nicknames were copied, so their entries are others now
        const nicks = [l.from, l.to].map((id) => nickOf(doc, id, val(l.t, nickKey(l, id)))?.name ?? '')
        const asOf = (id: string, name: string) => nicknamesOf(things.get(id)).find((n) => sameNick(n.name, name))?.id ?? ''
        const asFrom = asOf(from, nicks[0]), asTo = asOf(to, nicks[1])
        // one with another role, period or comment is an entry of its own and stays
        const dup = linksBetween(doc, from, to).find((x) => x.category === l.category && LINK_DETAIL_KEYS.every((k) => !detailVal(l.t, k) || detailVal(l.t, k) === detailVal(x.t, k)) && (!asFrom || asFrom === linkNick(doc, x, from)?.id) && (!asTo || asTo === linkNick(doc, x, to)?.id))
        if (dup) {
          if (dirRelative(dup, from) !== dirRelative(l, l.from)) setVal(doc, user, dup.t, 'dir', 'both')
          copySources(l.t, dup.t)
          continue
        }
        const nid = addLink(doc, user, from, to, l.category, l.dir)
        copyLinkDetails(doc, user, l.t, things.get(nid)!)
        copySources(l.t, things.get(nid)!)
        if (asFrom) setVal(doc, user, things.get(nid)!, 'asFrom', asFrom)
        if (asTo) setVal(doc, user, things.get(nid)!, 'asTo', asTo)
      }
      s.set('deletedAt', Date.now())
      s.set('deletedBy', user)
      s.set('mergedInto', target)
    }
    stamp(tt, user)
  })
  return target
}

// ---------------------------------------------------------------- history (backups)

/** Restore a thing to an older snapshot's state. Written as new edits, so it syncs and can be undone. */
export function restoreThing(doc: Y.Doc, user: string, id: string, snapshot: YThing) {
  const t = getThing(doc, id)
  if (!t) return
  checkTakeOutThing(t)
  doc.transact(() => {
    for (const [, p] of propsOf(t)) {
      p.set('deletedAt', Date.now())
      p.set('deletedBy', user)
    }
    for (const [, p] of propsOf(snapshot)) {
      const id = addPropRaw(t, user, p.get('key') as string, {
        value: propValue(p),
        label: p.get('label') as string,
        comment: p.get('comment') as string,
        text: p.get('value') instanceof Y.Text,
        extra: extraOf(p),
      })
      copySources(p, propById(t, id)!)
    }
    const photoId = currentPhoto(snapshot)
    if (photoId) {
      const m = photosMap(t)
      let info = m.get(photoId)
      if (!info) {
        info = new Y.Map<unknown>()
        m.set(photoId, info)
        info.set('addedAt', Date.now())
        info.set('addedBy', user)
      }
      info.delete('deletedAt')
      t.set('photo', photoId)
    } else t.delete('photo')
    t.delete('deletedAt')
    t.delete('deletedBy')
    t.delete('mergedInto')
    stamp(t, user)
  })
}

// ---------------------------------------------------------------- example data

export function seedExample(doc: Y.Doc, user: string) {
  doc.transact(() => {
    const p = (given: string, family: string) =>
      createThing(doc, user, KIND.person, [
        { key: 'givenName', value: given },
        { key: 'familyName', value: family },
      ])
    const anna = p('Anna', 'Becker'), ben = p('Ben', 'Krüger'), clara = p('Clara', 'Wolf'), david = p('David', 'Lang'), eva = p('Eva', 'Schulz')
    const club = createThing(doc, user, KIND.org, [{ key: 'name', value: 'Sportverein Nord' }])
    setCore(doc, anna, true)
    setCore(doc, ben, true)
    addLink(doc, user, anna, ben, 'knows')
    addLink(doc, user, anna, clara, 'knows')
    addLink(doc, user, ben, david, 'knows')
    addLink(doc, user, clara, eva, 'sibling')
    addLink(doc, user, david, club, 'member-of', 'ab')
    addLink(doc, user, ben, club, 'founded', 'ab')
  })
}
