import type * as Y from 'yjs'
import { createThing, getThing, isDeleted, liveThings, propsOf, propValue, resolveWho, setVal, val } from './ops'
import { KIND, type YThing } from './schema'
import { fold } from './text'

/*
 * Things (kind `topic`): what facts name and photos show, besides people, organisations, places and
 * events. Props: `label` (merged ones have several), `broader` (what kind of thing it is: Narnia is a
 * Buch), `object` ('yes' or 'no', where somebody said whether it can be seen; else guessed by the word).
 */

/** "Oliven" and "Olive" are the same thing. */
export const stem = (s: string) => fold(s.trim()).replace(/(?<=.{3})(?:en|n|e|s)$/, '')

/** Every name a thing goes by. */
export const topicNames = (t: YThing) => propsOf(t, 'label').map(([, p]) => propValue(p)).filter((x) => x.trim())

export const findTopic = (doc: Y.Doc, name: string) => liveThings(doc, KIND.topic).find(([, t]) => topicNames(t).some((n) => stem(n) === stem(name)))?.[0]

/** The thing of that name; made if there is none. */
export function topicFor(doc: Y.Doc, user: string, name: string, broader?: string): string {
  const id = findTopic(doc, name) ?? createThing(doc, user, KIND.topic, [{ key: 'label', value: name.trim() }])
  const t = getThing(doc, id)!
  if (broader && stem(broader) !== stem(name) && !val(t, 'broader')) setVal(doc, user, t, 'broader', topicFor(doc, user, broader))
  return id
}

/** What kind of thing it is (the id of that thing), also after it was put together with another. */
export function broaderOf(doc: Y.Doc, t: YThing | undefined): string {
  const id = resolveWho(doc, val(t, 'broader')), b = getThing(doc, id)
  return b && b !== t && !isDeleted(b) ? id : ''
}

/** What cannot be seen: endings of such words, and the most usual ones without such an ending. */
const UNSEEN = /(?:heit|keit|ung|schaft|ismus|tät|tion|sion|ik|ie|nis|tum|erei|sport|zeit|angst|sucht|sprache|geschichte|isch|ieren)$/u
const UNSEEN_WORDS = new Set('schlaf geduld mut humor essen ruhe arbeit urlaub liebe gluck stress spass sport mathe yoga fussball musik rap rock techno jazz pop deutsch hobby thema idee meinung traum wunsch witz humor job beruf studium schule kindheit jugend leben tod krieg frieden geld zukunft larm hitze kalte wetter geruch geschmack name getreide farbe lieblingsbuch lieblingsfilm lieblingsessen lieblingsfarbe'.split(' '))
/** Verbs written as nouns ("Lesen", "Wandern"), which nouns in the plural ("Haselnüssen") are rarely mixed up with. */
const DOING = /^(?:les|schreib|wander|schwimm|kletter|koch|back|sing|tanz|mal|zeichn|nah|strick|reis|schlaf|ess|trink|lauf|jogg|spiel|angel|segel|surf|ski ?fahr|radfahr|fahrradfahr|reit|tauch|puzzel|garten|gartner|bastel|fotografier|programmier|zock|rauch|spazier\w*|einkauf|aufraum|putz|telefonier|diskutier|sammel|meditier|bogenschiess|bould|bouldern?)(?:n|en|ern|eln)$/

/** Whether it is an object: something that can be on a photo. */
export function isObject(t: YThing | undefined): boolean {
  const said = val(t, 'object')
  if (said) return said === 'yes'
  const name = val(t, 'label').trim(), plain = fold(name)
  return !UNSEEN.test(name.toLowerCase()) && !UNSEEN_WORDS.has(plain) && !DOING.test(plain)
}
export const setObject = (doc: Y.Doc, user: string, id: string, on: boolean) => {
  const t = getThing(doc, id)
  if (t && isObject(t) !== on) setVal(doc, user, t, 'object', on ? 'yes' : 'no')
}
/** Things that are none to be marked on a photo. */
export const unseenTopics = (doc: Y.Doc) => liveThings(doc, KIND.topic).flatMap(([id, t]) => (isObject(t) ? [] : [id]))
