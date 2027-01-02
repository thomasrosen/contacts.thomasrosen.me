import type { ReactNode } from 'react'
import type * as Y from 'yjs'
import { EntryAreas, MediaAreas, ThingAreas } from '@/components/AreaPicker'
import { IconButton } from '@/components/IconButton'
import { Plus, X } from '@/components/icons'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { areasOfFile, type Media } from '@/model/media'
import { linkMedia, mayPatch, unlinkMedia } from '@/model/mediaStore'
import { getThing, kindOf, liveEntry, propsOf, resolveWho, uid, val, whoName } from '@/model/ops'
import { isUnnamed } from '@/model/unnamed'
import { selectionOf } from '@/state/ui'
import { useReadOnly } from '../Grouped'
import { fmtTime } from '../Fields'
import { nameOf } from '../facts/marks'
import { useOpenLinked } from '../facts/open'
import { MentionIcon } from '../facts/parts'
import { PersonPicker } from '../PersonPicker'
import { Sources } from '../Sources'
import { datesOf, whenWords } from '../photo/format'
import { createNamed, TAG_KINDS } from '../photo/things'

/*
 * What stands below every text, be it a fact, a note or a document: what it is linked with as a
 * whole, and who wrote it when.
 */

export const footChip = 'flex h-[30px] max-w-full items-center gap-1.5 rounded-full bg-muted text-sm'

/** A question or a heading, and what there is to choose from. */
export const FootRow = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <div>
    <p className="pb-1.5 text-xs text-muted-foreground">{title}</p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
)

/** Somebody or something a text is linked with: opens it, and can be taken away. */
export function LinkedChip({ id, onRemove }: { id: string; onRemove?: () => void }) {
  const { doc } = useApp(), open = useOpenLinked(), name = nameOf(doc, id)
  return (
    <span className={`${footChip} ${onRemove ? 'pr-1' : 'pr-3'} pl-1`}>
      <button className="flex min-w-0 items-center gap-1.5" onClick={() => open(id)}>
        <MentionIcon id={id} size={22} />
        <span className="truncate">{name}</span>
      </button>
      {onRemove && (
        <IconButton size="sm" title={tr('common.remove-named', { name })} onClick={onRemove}>
          <X className="size-3.5" />
        </IconButton>
      )}
    </span>
  )
}

/** The frame around it, as wide as the text. */
export const TextFoot = ({ side, children }: { side?: boolean; children: ReactNode }) => <div className={`mx-auto grid max-w-3xl gap-4 pb-4 ${side ? 'px-3' : 'px-3 sm:px-8'}`}>{children}</div>

/** The entry a note on somebody or something is in the address book. */
const noteEntry = (doc: Y.Doc, m: Media) => {
  const on = getThing(doc, m.props.noteOf ?? ''), entry = on && liveEntry(on, m.id)
  return entry ? propsOf(on, 'note').find(([id]) => id === entry)?.[1] : undefined
}

/** The areas a text is in: a fact and a note on somebody lie where they are in the address book, their document follows (src/server/media.ts). */
export function TextAreas({ m }: { m: Media }) {
  const { doc } = useApp()
  if (m.props.fact) return <ThingAreas thing={getThing(doc, m.id)} about={tr('common.fact')} />
  const prop = noteEntry(doc, m)
  return prop ? <EntryAreas prop={prop} /> : <MediaAreas media={m} />
}

/** When it is from and by whom; the areas it is in. */
export function WrittenBy({ m, at, by, changed, doing }: { m: Media; at: number; by: string; changed?: { at: number; by: string }; /** what is happening with it */ doing?: string }) {
  const { doc } = useApp(), first = (id: string) => val(getThing(doc, id), 'givenName') || whoName(doc, id)
  // a date somebody gave it counts more, as in what is known about the file (PhotoPanel.tsx)
  const { own, sorted } = datesOf(m), given = sorted[0]?.value ? whenWords(sorted[0], own) : ''
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
      <p className="flex min-w-0 flex-1 flex-wrap gap-x-2">
        <time dateTime={new Date(at).toISOString()}>{[given || fmtTime(at), first(by)].filter(Boolean).join(' · ')}</time>
        {changed && <time dateTime={new Date(changed.at).toISOString()}>{[tr('common.changed-at', { at: fmtTime(changed.at) }), changed.by !== by && first(changed.by)].filter(Boolean).join(' · ')}</time>}
        {doing && <span role="status" className="animate-pulse">{doing}</span>}
      </p>
      <TextAreas m={m} />
    </div>
  )
}

/** Below a note or a document. */
export function DocumentFoot({ m }: { m: Media }) {
  const { doc, user, select } = useApp(), may = !useReadOnly() && !m.deletedAt && mayPatch(m)
  const on = m.props.noteOf && getThing(doc, m.props.noteOf) ? m.props.noteOf : '', links = m.links.filter((l) => !isUnnamed(l)).map((l) => ({ l, id: resolveWho(doc, l.thing) })).filter((x) => x.id !== on)
  // two devices may have linked the same
  const ids = [...new Set(links.map((x) => x.id))]
  const add = (thing: string) => linkMedia(m.id, user, { id: uid(), thing })
  const t = getThing(doc, on)
  return (
    <TextFoot>
      {(may || on || links.length > 0) && (
        <FootRow title={tr('common.belongs-to')}>
          {t && (
            <button className={`${footChip} pr-3 pl-1`} onClick={() => select(selectionOf(kindOf(t), on))}>
              <MentionIcon id={on} size={22} />
              <span className="truncate">{nameOf(doc, on)}</span>
            </button>
          )}
          {ids.map((id) => <LinkedChip key={id} id={id} onRemove={may ? () => links.forEach((x) => x.id === id && unlinkMedia(m.id, user, x.l.id)) : undefined} />)}
          {may && (
            <PersonPicker
              label={tr('common.connect')}
              kinds={TAG_KINDS.map((k) => k.kind)}
              exclude={[on, ...ids]}
              onPick={add}
              onCreate={(name) => add(createNamed(doc, user, 'person', name, areasOfFile(m)))}
              triggerClass={`${footChip} px-3 text-muted-foreground hover:bg-muted-foreground/20`}
              trigger={<><Plus className="size-3.5" /> {tr('common.connect')}</>}
            />
          )}
        </FootRow>
      )}
      <Sources of={noteEntry(doc, m)} />
      <WrittenBy m={m} at={m.createdAt} by={m.createdBy} changed={m.updatedAt > m.createdAt + 1000 ? { at: m.updatedAt, by: m.updatedBy } : undefined} />
    </TextFoot>
  )
}
