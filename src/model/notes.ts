import type * as Y from 'yjs'
import type { Fact } from './facts'
import { factPages, factSource } from './factText'
import { mediaOf } from './mediaStore'
import { addText, setText, writtenText } from './mediaText'
import { OF } from './areas/copies'
import { addProp, liveEntry, propValue, thingIdOf, uid } from './ops'
import type { YProp, YThing } from './schema'

/*
 * A note is a document (src/server/notes.ts): written in like every other one, and with the id the note
 * has at the person, event, place or connection it is on.
 */

/**
 * The id of a note's document: its own, or that of the entry it was copied from into another area, once that
 * one is gone (or is not for whoever looks). The server sees it the same way (src/server/notes.ts).
 */
export function noteId(propId: string, prop: YProp | undefined): string {
  const of = prop?.get(OF) as string | undefined
  return !of || mediaOf(propId) || !mediaOf(of)?.props.noteOf || liveEntry((prop?._item?.parent as YProp | undefined)?._item?.parent as YThing | undefined, of) === of ? propId : of
}
/** What a note says, with its signs; the address book hears a moment later what is written in its document. */
export const noteText = (propId: string, prop: YProp | undefined) => {
  const id = noteId(propId, prop), written = mediaOf(id)?.props.noteOf ? writtenText(id) : undefined
  return written === undefined ? (prop ? propValue(prop) : '') : written
}
/** The document of a note; made if the server did not do it yet. Gives its id. */
export async function noteDocument(user: string, t: YThing, propId: string, prop: YProp): Promise<string> {
  const on = thingIdOf(t), id = noteId(propId, prop)
  if (on && !mediaOf(id)) await addText({ id, name: 'Notiz.md', text: propValue(prop), by: (prop.get('createdBy') as string) || user, props: { noteOf: on } })
  return id
}
/** The document of a fact, made if the server did not do it yet (src/server/facts.ts). Gives its id. */
export async function factDocument(doc: Y.Doc, user: string, f: Fact): Promise<string> {
  if (!mediaOf(f.id)) await addText({ id: f.id, name: 'Fakt.md', text: factSource(f), by: f.by || user, props: { fact: true }, links: factPages(doc, f).map((thing) => ({ id: uid(), thing })) })
  return f.id
}
/** A new note; there is none without words. `day`: only for that day of an event. */
export async function addNote(doc: Y.Doc, user: string, t: YThing, text: string, day?: string): Promise<string> {
  const id = addProp(doc, user, t, 'note', { value: text, text: true, ...(day ? { extra: { day } } : {}) })
  await addText({ id, name: 'Notiz.md', text, by: user, props: { noteOf: thingIdOf(t)! } })
  return id
}
/** Writes something else into it. */
export const changeNote = async (user: string, t: YThing, propId: string, prop: YProp, text: string) => {
  const id = await noteDocument(user, t, propId, prop)
  await setText(id, text)
}
