import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { ArchiveRestore, CircleHelp, Download, ExternalLink, FileText, Info, Loader, Map as MapIcon, Markdown, PanelRight, Pencil, Share, Trash } from '@/components/icons'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useApp } from '@/context'
import { helpOf } from '@/help'
import { cn } from '@/lib/utils'
import { docTitle, exported, guideOf } from '@/model/documents'
import { docKind, isNote, isPacked, type Media } from '@/model/media'
import { downloadUrl, fileUrl, mediaOf, patchMedia } from '@/model/mediaStore'
import { textNow, useMediaTexts } from '@/model/mediaText'
import { fitOfMedia } from '@/model/sheetLaid'
import { useUi } from '@/state/ui'
import { MainNav } from '../SheetNav'
import { useTyped } from '../photo/PhotoPanel'
import { fromHere, sendWay, useShare } from '../photo/share'
import { useDelete } from '../photo/useDelete'
import { AudioView } from './AudioView'
import { useSeenTop } from './EditorBar'
import { toggleSigns, useGuideEdit, useWriting } from './writing'
import { DocIcon, docSub } from './DocThumb'
import { GuideView } from './GuideView'
import { PickSpot } from './PickSpot'
import { TableView } from './TableView'
import { TopFade } from '../TopFade'

const PdfView = lazy(() => import('./PdfView').then((m) => ({ default: m.PdfView })))
const PdfMap = lazy(() => import('./PdfMap').then((m) => ({ default: m.PdfMap })))
const TextView = lazy(() => import('./TextView').then((m) => ({ default: m.TextView })))
const PlainFile = lazy(() => import('./PlainFile').then((m) => ({ default: m.PlainFile })))
export const Loading = () => (
  <div className="flex justify-center py-24">
    <Loader className="size-6 animate-spin text-muted-foreground" />
  </div>
)

/** One document, over whatever view it was opened from. */
export function DocumentPage({ m }: { m: Media }) {
  const { user, compact, selection, select, setSheetSnap } = useApp()
  const kind = docKind(m), info = selection.kind === 'photo'
  // a map is looked at as one; whoever comes for a certain spot in it wants to read
  const [asMap, setAsMap] = useState(() => !useUi.getState().docSpot), isMap = kind === 'pdf' && !!fitOfMedia(m)
  const [title, setTitle] = useTyped(m.props.title ?? '', (title) => patchMedia(m.id, { by: user, props: { title } }))
  const close = () => {
    const ui = useUi.getState()
    ui.set({ docSpot: null, docPick: null })
    ui.goBack()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement
      if (e.key !== 'Escape' || e.defaultPrevented || at.closest?.('[role=dialog],[role=menu],[role=combobox]') || document.querySelector('[data-slot=popover-content]')) return
      e.preventDefault()
      const typing = at.closest?.('input,textarea,[contenteditable=true]') as HTMLElement | null
      if (typing) typing.blur()
      else close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const { remove, asking } = useDelete(m, () => !m.deletedAt && close())
  const toggleInfo = () => {
    const ui = useUi.getState()
    if (info) return ui.set({ photoInfo: false, history: ui.history.filter((s) => s.kind !== 'photo'), dir: -1 })
    if (!compact) ui.set({ photoInfo: true })
    select({ kind: 'photo', id: m.id })
    if (compact) setSheetSnap('half')
  }
  // a recipe is read as one; "Bearbeiten" shows the text it is made of
  useMediaTexts()
  const guide = guideOf(m), edits = useGuideEdit((e) => e.id === m.id), read = guide && !edits
  // whoever comes back to it reads it again
  useEffect(() => () => (useUi.getState().openPhoto === m.id ? undefined : useGuideEdit.setState((e) => (e.id === m.id ? { id: '' } : e))), [m.id])
  const writes = useWriting((w) => w.id === m.id), top = useSeenTop(compact && writes)
  const way = sendWay(m), { busy, share } = useShare(m)
  /** a text as it is now, not as it was uploaded */
  const written = () => {
    const text = exported(m)
    return text === undefined ? undefined : new File([text], `${docTitle(m)}.${m.name.split('.').at(-1)}`, { type: m.mime })
  }
  const download = (e: React.MouseEvent) => {
    const file = written()
    if (!file) return
    e.preventDefault()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = file.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <div role="group" aria-label={tr('documentPage.document')} data-document className={cn('absolute inset-0 animate-in overflow-hidden bg-(--ground) text-foreground duration-200 fade-in-0', isNote(m) ? 'post-it-page' : (kind === 'text' && !read) || kind === 'file' ? '[--ground:var(--background)]' : '[--ground:light-dark(var(--muted),var(--background))]', compact ? 'z-30' : 'z-16')}>
      {isMap && asMap ? (
        <Suspense fallback={<Loading />}>
          <PdfMap key={m.id} m={m} />
        </Suspense>
      ) : (
        <div data-doc-scroll className={cn('absolute inset-0 overflow-auto overscroll-contain pb-[calc(var(--edge-b)+5rem)]', compact ? 'pt-[calc(var(--safe-t)+4rem)] pr-(--edge-r) pl-(--edge-l)' : 'pt-[calc(var(--edge-t)+4rem)] pr-[calc(var(--pane-r,0px)+var(--edge-r))] pl-[calc(var(--pane-l,0px)+var(--edge-l))]')}>
          <Suspense fallback={<Loading />}>{kind === 'pdf' ? <PdfView key={m.id} m={m} /> : kind === 'table' ? <TableView key={m.id} m={m} /> : kind === 'text' ? read ? <GuideView key={m.id} m={m} guide={guide} /> : <TextView key={m.id} m={m} /> : kind === 'audio' ? <AudioView key={m.id} m={m} /> : <OtherFile m={m} />}</Suspense>
        </div>
      )}
      <TopFade style={top} className={cn('z-9', compact ? 'h-[calc(var(--safe-t)+4rem)]' : 'h-[calc(var(--edge-t)+3.75rem)]')} />
      <div style={top} className={cn('pointer-events-none absolute inset-x-0 z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2 [&>*]:pointer-events-auto', compact ? 'top-[calc(var(--safe-t)+0.5rem)] pr-(--edge-r) pl-(--edge-l)' : 'top-(--edge-t) pr-[calc(var(--pane-r,0px)+var(--edge-r))] pl-[calc(var(--pane-l,0px)+var(--edge-l))]')}>
        <MainNav forward={!compact} onBack={close} />
        {read ? (
          <span />
        ) : (
          <GlassGroup as="label" className="h-(--ctl) max-w-[28rem] min-w-16 shrink">
            <input aria-label={tr('common.title')} className="field-sizing-content h-full max-w-full min-w-16 rounded-full bg-transparent px-4 text-center text-base font-semibold text-ellipsis outline-none select-text placeholder:text-foreground" placeholder={docTitle(m)} value={title} onChange={(e) => setTitle(e.target.value)} />
          </GlassGroup>
        )}
        {writes || (guide && edits) ? <WritingButtons guide={!!guide} focused={writes} onDone={() => useGuideEdit.setState({ id: '' })} /> : <GlassGroup className="h-(--ctl) justify-self-end px-1 [&_svg]:size-5 [&>:is(a,button)]:flex [&>:is(a,button)]:size-10 [&>:is(a,button)]:items-center [&>:is(a,button)]:justify-center [&>:is(a,button)]:rounded-full [&>:is(a,button):hover]:bg-sidebar-accent">
          {read && !m.deletedAt && (
            <button title={tr('common.edit')} aria-label={tr('common.edit')} onClick={() => useGuideEdit.setState({ id: m.id })}>
              <Pencil />
            </button>
          )}
          {isMap && (
            <button title={asMap ? tr('documentPage.as-document') : tr('documentPage.as-map')} aria-label={asMap ? tr('documentPage.as-document') : tr('documentPage.as-map')} onClick={() => setAsMap(!asMap)}>
              {asMap ? <FileText /> : <MapIcon />}
            </button>
          )}
          {way === 'share' && (
            <button title={tr('common.share')} aria-label={tr('common.share')} disabled={busy} onClick={() => void share(written())}>
              {busy ? <Loader className="animate-spin" /> : <Share />}
            </button>
          )}
          {way === 'save' && (
            <a href={downloadUrl(m.id)} download={m.name} target="_blank" rel="noreferrer" title={tr('common.load')} aria-label={tr('common.load')} onClick={(e) => (download(e), fromHere(e, m))}>
              <Download />
            </a>
          )}
          {!compact && ['text', 'audio'].includes(kind) && !m.deletedAt && (
            <button title={tr('documentPage.in-side-pane')} aria-label={tr('documentPage.in-side-pane')} onClick={() => (close(), useUi.getState().set({ aside: m.id }), select({ kind: 'photo', id: m.id }))}>
              <PanelRight />
            </button>
          )}
          <button
            title={m.deletedAt ? tr('common.restore') : tr('common.delete')}
            aria-label={m.deletedAt ? tr('common.restore') : tr('common.delete')}
            onClick={remove}
          >
            {m.deletedAt ? <ArchiveRestore /> : <Trash />}
          </button>
          <button title={tr('common.details')} aria-label={tr('common.details')} aria-pressed={info} className={cn(info && 'bg-foreground/10')} onClick={toggleInfo}>
            <Info />
          </button>
        </GlassGroup>}
      </div>
      <PickSpot m={m} />
      {asking}
    </div>
  )
}

/** While somebody writes: all signs of Markdown, and done with it. The text keeps its cursor meanwhile. */
function WritingButtons({ guide, focused, onDone }: { /** it is a recipe or instructions */ guide: boolean; /** the cursor stands in the text */ focused: boolean; onDone: () => void }) {
  const { compact, select } = useApp(), { id, raw, signs, done } = useWriting(), stay = (e: React.SyntheticEvent) => e.preventDefault()
  const help = guide ? 'recipes' : raw ? 'tables' : mediaOf(id)?.props.transcriptOf ? 'transcripts' : 'markdown', title = tr('help.about', { title: helpOf(help)?.title })
  return (
    <div className="flex shrink-0 items-center gap-2 justify-self-end">
      {focused && !raw && (
        <GlassButton title={tr('textEditor.signs')} aria-label={tr('textEditor.signs')} aria-pressed={signs} className="size-(--ctl) [&_svg]:size-6" onPointerDown={stay} onMouseDown={stay} onClick={toggleSigns}>
          <span className={cn('flex size-9 items-center justify-center rounded-full', signs && 'bg-foreground/14')}>
            <Markdown />
          </span>
        </GlassButton>
      )}
      {/* phone: there is only room for it next to the signs it explains */}
      {(signs || !compact) && (
        <GlassButton title={title} aria-label={title} className="size-(--ctl) [&_svg]:size-6" onPointerDown={stay} onMouseDown={stay} onClick={() => select({ kind: 'help', id: help })}>
          <CircleHelp />
        </GlassButton>
      )}
      <button className="h-(--ctl) rounded-full bg-foreground px-4 text-base font-medium text-(--ground) transition active:scale-95" onPointerDown={stay} onMouseDown={stay} onClick={() => (focused && done(), onDone())}>
        {tr('common.done')}
      </button>
    </div>
  )
}

/** So large a file of unknown kind is looked into to see if it is text. */
const LOOK = 1_000_000
/** A file of another kind: its text if it could be read or is all there is in it, else the way to open it. */
function OtherFile({ m }: { m: Media }) {
  useMediaTexts()
  const text = textNow(m.id)?.parts.map((p) => p.text).join('\n')
  if (text) return <article data-doc-text className="mx-auto max-w-3xl px-3 py-4 text-base leading-relaxed whitespace-pre-wrap select-text sm:px-8 sm:py-6">{text}</article>
  return m.ready && !isPacked(m) && m.size <= LOOK ? <PlainFile key={m.id} m={m} /> : <NotShown m={m} />
}

/** A file nothing here can show, and the way to open it. */
export function NotShown({ m }: { m: Media }) {
  return (
    <div className="flex flex-col items-center gap-3 pt-24 text-center">
      <DocIcon m={m} className="size-20 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">{docSub(m)}</p>
      {m.ready && (
        <GlassGroup as="a" href={fileUrl(m.id)} onClick={(e: React.MouseEvent) => fromHere(e, m)} target="_blank" rel="noreferrer" className="h-11 gap-2 px-5 text-sm font-medium">
          <ExternalLink className="size-4" /> {tr('common.open')}
        </GlassGroup>
      )}
    </div>
  )
}
