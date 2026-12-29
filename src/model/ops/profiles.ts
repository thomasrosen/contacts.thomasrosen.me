import * as Y from 'yjs'
import { liveLinks } from './links'
import { parseTemplate, readProfile, looksLikeUrl, readUrl } from '../profileTemplate'
import { KIND, type YProp, type YThing } from '../schema'
import { liveThings, val, createThing, propValue, propsOf } from './things'

// ---------------------------------------------------------------- online profiles and their templates

/**
 * A service with profiles the address book knows (Instagram, Wikipedia …): its name (the label of
 * a `social` entry) and a link template, see profileTemplate.ts. Shared by everyone, edited in the
 * settings like the categories; the label dropdown of the profiles offers exactly these.
 */
export type SocialService = { id: string; label: string; url: string }

export function liveSocialServices(doc: Y.Doc): SocialService[] {
  return liveThings(doc, KIND.socialService)
    .map(([id, t]) => ({ id, label: val(t, 'label'), url: val(t, 'url'), at: (t.get('createdAt') as number) ?? 0 }))
    .sort((a, b) => a.at - b.at)
    .map(({ id, label, url }) => ({ id, label, url }))
}

export function createSocialService(doc: Y.Doc, user: string, label: string, url: string) {
  return createThing(doc, user, KIND.socialService, [
    { key: 'label', value: label },
    { key: 'url', value: url },
  ].filter((p) => p.value))
}

const templateOf = (doc: Y.Doc, label: string) => {
  const l = label.trim().toLowerCase()
  return liveSocialServices(doc).find((s) => s.label.trim().toLowerCase() === l)?.url ?? ''
}
export const templateHasLang = (doc: Y.Doc, label: string) => parseTemplate(templateOf(doc, label)).hasLang

/** Username, language and link of a profile; its value is a username or a link. */
export const profileOf = (doc: Y.Doc, label: string, value: string, lang = '') => readProfile(templateOf(doc, label), value, lang)

/** The same for a stored entry (prop `social`; `lang` is only kept next to a username). */
export const profileOfProp = (doc: Y.Doc, p: YProp) => profileOf(doc, String(p.get('label') ?? ''), propValue(p), String(p.get('lang') ?? ''))

/** For comparing profiles: the same one entered as a name or as a link counts as equal. */
export const profileKey = (doc: Y.Doc, label: string, value: string) => (profileOf(doc, label, value).user ?? value).trim().toLowerCase().replace(/^@/, '')

/** The service a link belongs to, when it is not the one already chosen. */
export function serviceForUrl(doc: Y.Doc, label: string, value: string) {
  if (!looksLikeUrl(value) || profileOf(doc, label, value).user) return null
  const hit = liveSocialServices(doc).find((s) => /\.[a-z]{2,}/i.test(s.url) && readUrl(s.url, value))
  return hit ? hit.label : null
}

/** Not accounts of the person, so no "@name": what others wrote about them. */
const ABOUT_SERVICES = ['wikipedia', 'wikidata']
/** "@max" for lists and as a stand-in for a missing name; empty without a username. */
export function handleOf(t: YThing) {
  const accounts = propsOf(t, 'social').filter(([, p]) => propValue(p).trim() && !ABOUT_SERVICES.includes(String(p.get('label') ?? '').trim().toLowerCase()))
  const best = accounts.find(([, p]) => String(p.get('label') ?? '').toLowerCase() === 'instagram') ?? accounts[0]
  const user = best && (t.doc ? profileOfProp(t.doc, best[1]).user : propValue(best[1]).trim().replace(/^@/, ''))
  return user ? `@${user}` : ''
}

export function categoryUsage(doc: Y.Doc, id: string) {
  return liveLinks(doc).filter((l) => l.category === id).length
}
