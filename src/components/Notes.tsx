import { EntryAreas } from './AreaPicker'
import { tr } from '@/i18n'
import { AddComment, Play } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { addComment, changeComment, removeComment, type Comment } from '@/model/comments'
import type { CommentSpot } from '@/model/media'
import { docTitle, notesNaming } from '@/model/documents'
import { mediaPage } from '@/model/facts'
import { patchMedia } from '@/model/mediaStore'
import { setText, useMediaTexts, writtenText } from '@/model/mediaText'
import { addNote, changeNote, noteDocument, noteText } from '@/model/notes'
import { getThing, propsOf, propValue, removeProp, resolveWho, thingIdOf } from '@/model/ops'
import { entryPick, filePick } from '@/model/picks'
import type { YProp, YThing } from '@/model/schema'
import { spotText, useComments } from './comments/spots'
import { Group, useReadOnly } from './Grouped'
import { NoteCard, NoteInput, notePad, openNote } from './NoteCard'
import { PostIt } from './PostIt'

/** A note of a person, event, place or connection: the document the address book keeps too. */
export function ThingNote({ thing, propId, prop }: { thing: YThing; propId: string; prop: YProp }) {
  const { doc, user } = useApp()
  useMediaTexts()
  const text = noteText(propId, prop)
  if (!text.trim()) return null
  return (
    <NoteCard
      id={propId}
      pick={entryPick(thingIdOf(thing) ?? '', propId)}
      text={text}
      by={String(prop.get('createdBy') ?? '')}
      at={Number(prop.get('createdAt')) || Date.now()}
      sign={<EntryAreas prop={prop} className="mx-0" />}
      onOpen={() => void noteDocument(user, thing, propId, prop).then(openNote)}
      onChange={(now) => void changeNote(user, thing, propId, prop, now)}
      onRemove={() => removeProp(doc, user, thing, propId)}
    />
  )
}

/** A note on a file, or on a spot or field of something. */
export function SpotNote({ c, onGo }: { c: Comment; /** goes to its spot */ onGo?: (at: CommentSpot) => void }) {
  const { doc, user } = useApp()
  const field = c.at.prop ? propsOf(getThing(doc, resolveWho(doc, c.at.on))).find(([id]) => id === c.at.prop)?.[1] : undefined
  const where = spotText(c.at) || (field ? propValue(field).slice(0, 60) : ''), somewhere = !!where || c.at.x !== undefined || !!c.at.mark
  return (
    <NoteCard
      id={c.m.id}
      pick={filePick(c.m.id)}
      text={c.text}
      by={c.m.createdBy}
      at={c.m.createdAt}
      spot={(where || (somewhere && onGo)) && (
        <>
          {c.at.start !== undefined && <Play filled />}
          <span className="truncate">{where || tr('notes.spot')}</span>
        </>
      )}
      onSpot={onGo && somewhere && !c.at.prop ? () => onGo(c.at) : undefined}
      onChange={(text) => void changeComment(c.m.id, text)}
      onRemove={() => removeComment(c.m.id, user)}
    />
  )
}

/** An empty sheet to write on; `null`: rather not. */
export const NewNote = ({ onDone, placeholder }: { onDone: (text: string | null) => void; placeholder?: string }) => (
  <PostIt className={notePad}>
    <NoteInput placeholder={placeholder} onDone={onDone} />
  </PostIt>
)

/** Below notes: another one. There is none before something is written into it. */
export function AddNote({ onAdd, placeholder }: { onAdd: (text: string) => void; placeholder?: string }) {
  const [writing, setWriting] = useState(false)
  if (useReadOnly()) return null
  if (writing) return <NewNote placeholder={placeholder} onDone={(text) => (text !== null && onAdd(text), setWriting(false))} />
  return (
    <button className="flex w-full items-center gap-3 rounded-2xl bg-background px-3 py-2.5 text-left text-sm font-medium shadow-xs ring-1 ring-black/5 hover:bg-muted/50 dark:ring-white/10" onClick={() => setWriting(true)}>
      <AddComment className="size-5 text-comment" /> {tr('notes.add')}
    </button>
  )
}

/**
 * All notes on something, and the way to write one. `thing`: something of the address book (`make`:
 * it only becomes one with its first note), whose notes the iPhone has too; `on`: a file.
 * Below them those elsewhere that mention it. Those on a field stand at the field (FieldComments).
 */
export function Notes({ thing, make, on, onGo, title = tr('common.notes'), placeholder }: { thing?: YThing; make?: () => YThing; on?: string; onGo?: (at: CommentSpot) => void; title?: ReactNode; placeholder?: string }) {
  const { doc, user } = useApp(), read = useReadOnly()
  useMediaTexts()
  // those of a single day stand there (EventPage)
  const own = propsOf(thing, 'note').filter(([id, p]) => !p.get('day') && noteText(id, p).trim())
  const fields = new Set(propsOf(thing).map(([id]) => id))
  const spots = useComments(on ?? thingIdOf(thing) ?? '').filter((c) => !c.at.prop || !fields.has(c.at.prop))
  const place = on ? mediaPage(on) : (thingIdOf(thing) ?? ''), named = place ? notesNaming(doc, place) : []
  if (read && !own.length && !spots.length && !named.length) return null
  return (
    <Group help="notes" title={title} bare>
      {thing && own.map(([id, p]) => <ThingNote key={id} thing={thing} propId={id} prop={p} />)}
      {spots.map((c) => (
        <SpotNote key={c.m.id} c={c} onGo={onGo} />
      ))}
      {named.map((m) => (
        <NoteCard
          key={m.id}
          id={m.id}
          pick={filePick(m.id)}
          text={writtenText(m.id) ?? ''}
          by={m.createdBy}
          at={m.createdAt}
          // the title says what it is on
          spot={!m.props.sticky && docTitle(m)}
          onChange={(text) => void setText(m.id, text)}
          onRemove={() => patchMedia(m.id, { by: user, deleted: true })}
        />
      ))}
      <AddNote placeholder={placeholder} onAdd={(text) => void (on ? addComment(user, { on }, text) : addNote(doc, user, (thing ?? make?.())!, text))} />
    </Group>
  )
}
