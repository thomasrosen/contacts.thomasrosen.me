import type * as Y from 'yjs'
import { mediaOf } from './mediaStore'
import { addText, writtenText } from './mediaText'
import { addProp, propValue, thingIdOf } from './ops'
import type { YProp, YThing } from './schema'
import { withoutMarks } from './writtenText'

/*
 * A note is a document (worker/notes.ts): written in like every other one, and with the id the note
 * has at the person, event, place or connection it is on.
 */

/** What a note says; the address book hears a moment later what is written in its document. */
export const noteText = (propId: string, prop: YProp | undefined) => {
  const written = mediaOf(propId)?.props.noteOf ? writtenText(propId) : undefined
  return written === undefined ? (prop ? propValue(prop) : '') : withoutMarks(written)
}
/** The document of a note; made if the server did not do it yet. Gives its id. */
export async function noteDocument(user: string, t: YThing, propId: string, prop: YProp): Promise<string> {
  const on = thingIdOf(t)
  if (on && !mediaOf(propId)) await addText({ id: propId, name: 'Notiz.md', text: propValue(prop), by: (prop.get('createdBy') as string) || user, props: { noteOf: on } })
  return propId
}
/** A new note, still empty. `day`: only for that day of an event. */
export async function addNote(doc: Y.Doc, user: string, t: YThing, day?: string): Promise<string> {
  const id = addProp(doc, user, t, 'note', { text: true, ...(day ? { extra: { day } } : {}) })
  await addText({ id, name: 'Notiz.md', by: user, props: { noteOf: thingIdOf(t)! } })
  return id
}
