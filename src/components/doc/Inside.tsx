import { tr } from '@/i18n'
import { Maximize, X } from '@/components/icons'
import { ListRow, RowText } from '@/components/ListRow'
import { lazy, Suspense } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { docTitle, documentsShowing, files, guideOf, noteOn, transcriptsOf } from '@/model/documents'
import { docKind, isCode, isDocument, isNote, type Media } from '@/model/media'
import { mediaOf, patchMedia } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { useMediaTexts } from '@/model/mediaText'
import { displayName, getThing, kindOf, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { selectionOf, useUi } from '@/state/ui'
import { ThingIcon } from '../photo/things'
import { spotText } from '../comments/spots'
import { addRowClass, AddRowContent, Group, useReadOnly } from '../Grouped'
import { showPhoto } from '../photo/open'
import { DocThumb } from './DocThumb'
import { openDocument } from './Documents'
import { GuideView } from './GuideView'
import { MenuHelp } from '../Help'

const TextView = lazy(() => import('./TextView').then((m) => ({ default: m.TextView })))
const AudioView = lazy(() => import('./AudioView').then((m) => ({ default: m.AudioView })))
const open = (m: Media) => (isDocument(m) ? openDocument(m) : showPhoto(m.id, { list: [m.id] }))

/** A text or recording to work with in the side pane, as long as it is not open in the main view. */
export function Inside({ m }: { m: Media }) {
  const main = useUi((u) => u.openPhoto), kind = docKind(m)
  useMediaTexts()
  const guide = guideOf(m)
  if (main === m.id || !['text', 'audio'].includes(kind) || m.deletedAt) return null
  return (
    <div className="mx-3 mb-4">
      <button className="mb-2 flex h-9 w-full items-center justify-center gap-2 rounded-full bg-foreground/5 text-sm font-medium hover:bg-foreground/10" onClick={() => open(m)}>
        <Maximize className="size-4" /> {tr('documentPage.open-large')}
      </button>
      <Suspense>{guide ? <GuideView m={m} guide={guide} side /> : kind === 'text' ? <div className={isNote(m) ? undefined : 'rounded-xl bg-(--card) pt-1.5'}><TextView m={m} side /></div> : <AudioView m={m} side />}</Suspense>
    </div>
  )
}

/** The recording a text is the transcript of, and the other way round. */
export function Linked({ m }: { m: Media }) {
  const { doc, user, select } = useApp(), read = useReadOnly()
  const noted = getThing(doc, m.props.noteOf ?? '') ?? getThing(doc, m.props.comment?.on ?? ''), at = m.props.comment, file = at && mediaOf(at.on)
  if (file)
    return (
      <Group title={tr('docs.note-of')}>
        <ListRow data-pick={filePick(file.id)} onClick={() => (useUi.getState().set({ docSpot: { media: file.id, ...at } }), showPhoto(file.id, { list: [file.id] }))}>
          <DocThumb m={file} className="size-8 shrink-0 rounded-md" />
          <RowText title={docTitle(file)} sub={spotText(at) || undefined} />
        </ListRow>
      </Group>
    )
  if (noted) {
    const link = kindOf(noted) === KIND.link, [a, b] = [val(noted, 'from'), val(noted, 'to')], id = (m.props.noteOf ?? at?.on)!
    return (
      <Group title={tr('docs.note-of')}>
        <ListRow onClick={() => select(link ? { kind: 'pair', a, b } : selectionOf(kindOf(noted), id))}>
          <ThingIcon id={link ? a : id} size={32} />
          <RowText title={m.props.noteOf ? noteOn(m) : displayName(noted)} />
        </ListRow>
      </Group>
    )
  }
  const of = m.props.transcriptOf ? mediaOf(m.props.transcriptOf) : undefined, said = transcriptsOf(m.id)
  if (said.length)
    return (
      <Group title={tr('audio.transcript')}>
        {said.map((t) => (
          <Row key={t.id} m={t} />
        ))}
      </Group>
    )
  if (docKind(m) !== 'text' || isCode(m) || isNote(m) || m.props.fact || (read && !of)) return null
  const spoken = of ? [] : files().filter((x) => ['audio', 'video'].includes(docKind(x))).slice(0, 20)
  if (!of && !spoken.length) return null
  return (
    <Group title={tr('audio.transcript-of')}>
      {of ? (
        <Row m={of} onRemove={() => patchMedia(m.id, { by: user, props: { transcriptOf: null } })} />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger className={addRowClass}>
            <AddRowContent label={tr('audio.recording-link')} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[min(20rem,var(--available-height))] w-72">
            {spoken.map((x) => (
              <MenuItem key={x.id} onClick={() => patchMedia(m.id, { by: user, props: { transcriptOf: x.id } })}>
                <DocThumb m={x} className="size-5 shrink-0 rounded-sm" /> <span className="truncate">{docTitle(x)}</span>
              </MenuItem>
            ))}
            <MenuHelp id="transcripts" />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </Group>
  )
}
/** The recipes, instructions and other documents that show or name a file, or are from it. */
export function ShownIn({ m }: { m: Media }) {
  const { doc } = useApp()
  useMediaTexts()
  const list = documentsShowing(doc, m.id).filter((x) => x.id !== m.id)
  if (!list.length) return null
  return (
    <Group title={tr('docs.shown-in')}>
      {list.map((x) => (
        <Row key={x.id} m={x} />
      ))}
    </Group>
  )
}
const Row = ({ m, onRemove }: { m: Media; onRemove?: () => void }) => (
  <div data-pick={filePick(m.id)} className="flex items-center">
    <ListRow className="min-w-0 flex-1" onClick={() => open(m)}>
      <DocThumb m={m} className="size-8 shrink-0 rounded-md" />
      <RowText title={docTitle(m)} />
    </ListRow>
    {onRemove && (
      <button className="mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" title={tr('common.remove')} aria-label={tr('common.remove')} onClick={onRemove}>
        <X className="size-4" />
      </button>
    )}
  </div>
)
