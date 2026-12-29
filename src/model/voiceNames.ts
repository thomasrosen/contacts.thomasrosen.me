import type * as Y from 'yjs'
import { tr } from '../i18n'
import { transcriptsOf } from './documents'
import type { Media } from './media'
import { linkMedia, mediaOf, patchMedia } from './mediaStore'
import { openText } from './mediaText'
import { displayName, getThing, resolveWho, uid } from './ops'
import { renamed, sayVoice, voicesOf, type Voice } from './voices'

/** What somebody without a name is called: by their place among all voices. */
export const voiceNumber = (v: Pick<Voice, 'n'>) => tr('voices.numbered', { n: v.n[0] + 1 })
export const voiceName = (doc: Y.Doc, v: Voice) => (v.who ? displayName(getThing(doc, v.who)) || voiceNumber(v) : voiceNumber(v))
export const voicesIn = (doc: Y.Doc, m: Media) => voicesOf(m, (id) => resolveWho(doc, id))

/** Says whose voice it is, in the transcripts too: a person, '' for nobody one wants to name, null for not known any more. */
export async function nameVoice(doc: Y.Doc, user: string, m: Media, v: Voice, who: string | null) {
  const voices = voicesIn(doc, m), was = v.who ? [v.who, voiceName(doc, v)] : [], name = who ? displayName(getThing(doc, who)) : voiceNumber(v)
  patchMedia(m.id, sayVoice(mediaOf(m.id) ?? m, user, v, who))
  for (const t of transcriptsOf(m.id)) {
    const o = await openText(t.id), places = renamed(o.text.toString(), voices, v.n, was, name, who || undefined)
    o.text.doc!.transact(() => {
      for (const { from, to, insert } of places) {
        o.text.delete(from, to - from)
        o.text.insert(from, insert)
      }
    })
    o.close()
    if (who && places.length && !t.links.some((l) => resolveWho(doc, l.thing) === who)) linkMedia(t.id, user, { id: uid(), thing: who })
  }
}
