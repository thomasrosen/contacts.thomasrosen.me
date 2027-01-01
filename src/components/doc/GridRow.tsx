import { useMemo, type ComponentProps, type CSSProperties, type ReactNode } from 'react'
import { ChevronRight, Star } from '@/components/icons'
import { useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { number, tr } from '@/i18n'
import { dayText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import type { Fact } from '@/model/facts'
import { beginning } from '@/model/longText'
import { firstLines } from '@/model/markdown'
import { docKind, hasPicture, isCode, isNote, type Media } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { textNow, useMediaTexts } from '@/model/mediaText'
import { getRoots } from '@/model/schema'
import { filePick } from '@/model/picks'
import { AreaSign } from '../AreaSign'
import { faceLine, faceOf, FactSign, type Face } from '../EntryFace'
import { factTextClass, firstLinesClass, wordsPad } from '../facts/marks'
import { FactRow } from '../facts/parts'
import { Markdown } from '../Markdown'
import { noCallout } from '../PersonActions'
import { PresenceDots } from '../PresenceDots'
import { useDropFor } from '../ScreenDrop'
import { underStyle } from '../lying'
import { UploadRing } from '../photo/Steps'
import { pickAll } from '../picks'
import { isFile, picksOf, type Tile } from './gridParts'

/** How high a line of the list is, in px. */
export const ROW = 54

/** In a wide list what something is and its date. `top`: beside the first of several lines. They are as wide in every line, so that they stand below each other: counted from all of it. */
function Columns({ what, when, top, className = 'text-muted-foreground' }: { what: string; when: string; top?: boolean; className?: string }) {
  const column = cn('hidden shrink-0 truncate text-sm @min-[44rem]/grid:block', top && 'leading-6', className)
  return <><span className={cn(column, 'w-[22cqw]')}>{what}</span><span className={cn(column, 'w-[24cqw]')}>{when}</span></>
}
/** What stands at the end of a line, as wide in each of them too. */
const atEnd = 'flex shrink-0 items-center justify-end gap-1.5 empty:hidden @min-[44rem]/grid:flex! @min-[44rem]/grid:w-12'

/** A line: on a narrow view all of it in two lines, on a wide one its kind and date in columns of their own. */
function Row({ face: { icon, title, about, when, what }, line, open, star, end, className, ...props }: { face: Face; line: string; open?: boolean; /** it is one of the most important */ star?: boolean; end?: ReactNode } & ComponentProps<'button'>) {
  const quiet = open ? 'text-white/80' : 'text-muted-foreground'
  return (
    <button type="button" className={cn('flex h-full w-full items-center gap-3 rounded-lg px-2 text-left text-base', open ? 'bg-blue-600 text-white' : 'hover:bg-foreground/[0.06]', className)} {...props}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 font-medium">
          <span className="truncate">{title}</span>
          {star && <Star filled className={cn('size-3 shrink-0', open ? 'text-white' : 'text-amber-400')} />}
        </span>
        {line && <span className={cn('block truncate text-xs @min-[44rem]/grid:hidden', quiet)}>{line}</span>}
        {about && <span className={cn('hidden truncate text-xs @min-[44rem]/grid:block', quiet)}>{about}</span>}
      </span>
      <Columns what={what} when={when} className={quiet} />
      <span className={atEnd}>{end}</span>
    </button>
  )
}

/** Whoever is a person or an organisation: takes files that are dropped on it. Its menu is the one of all (PersonMenus): one of its own would close as soon as a new entry moves the line. */
function WhoRow({ x, open, onOpen, presence }: { x: Tile & { part: 'person' | 'org' }; open: boolean; onOpen: RowProps['onOpen']; presence: PresenceState[] }) {
  const { doc } = useApp(), { over, drop } = useDropFor(x.id), look = faceOf(doc, x, open), face = x.mine ? { ...look, about: tr('list.my-card') } : look
  return (
    <Row {...drop} face={face} line={faceLine(x, face)} open={open} star={getRoots(doc).core.has(x.id)} data-pick={x.id} className={cn(noCallout, over && DROP)} onClick={onOpen} end={<PresenceDots who={presence.filter((s) => s.focus === x.id)} />} />
  )
}
/** Files are held over somebody. */
export const DROP = 'bg-primary/10 outline-2 -outline-offset-2 outline-primary outline-dashed'

/** What mostly is its words, and not only a name: a note, a text, but no code. Its line is as high as the first lines of them need. */
export const isWords = (m: Media) => !m.props.fact && (isNote(m) || (docKind(m) === 'text' && !isCode(m)))

const wordsLine = 'flex gap-3 rounded-lg pl-2 hover:bg-foreground/[0.06]'
/** A fact in the list: the first lines of it with all that is linked in them. Looks like a note and a text (`WordsRow`). */
export function FactLine({ fact }: { fact: Fact }) {
  return (
    <div data-fact-line className={cn(wordsLine, '[--fact-l:0px] has-[[data-fact-edit]]:bg-foreground/[0.06]')}>
      <span className={cn('shrink-0', wordsPad)}><FactSign /></span>
      <div className="min-w-0 flex-1"><FactRow fact={fact} aside={<Columns top what={tr('common.fact')} when={dayText(fact.at)} />} /></div>
    </div>
  )
}
/** A note or a text in the list: its name and its first lines, in which everybody mentioned can be opened. */
export function WordsRow({ x, m, onOpen, signs }: { x: Tile; m: Media; onOpen: RowProps['onOpen']; signs?: string[] }) {
  const { doc } = useApp(), face = faceOf(doc, x), version = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const words = useMemo(() => firstLines(beginning(textNow(m.id)?.parts ?? [], 2000), face.title), [m.id, face.title, version])
  return (
    <div data-pick={m.deletedAt ? undefined : filePick(m.id)} className={cn(wordsLine, wordsPad, 'cursor-pointer pr-2')} onClick={onOpen}>
      {face.icon}
      <div className="min-w-0 flex-1">
        {/* a mention in the words can't be in a button: this one is for the keyboard, a click anywhere does the same */}
        <button type="button" className="block w-full truncate text-left text-base leading-6 font-medium">{face.title}</button>
        {words && <p className={cn(factTextClass, firstLinesClass, 'md:text-base')}><Markdown text={words} /></p>}
        <p className="truncate text-xs text-muted-foreground @min-[44rem]/grid:hidden">{faceLine(x, face)}</p>
      </div>
      <Columns top what={face.what} when={face.when} />
      <span className={cn(atEnd, 'h-6')}><UploadRing id={m.id} />{signs && <AreaSign colors={signs} />}</span>
    </div>
  )
}

type RowProps = { x: Tile; open: boolean; onOpen: (e: { metaKey: boolean; ctrlKey: boolean; currentTarget: HTMLElement }) => void; name?: { title: string; sub: string }; signs?: string[]; presence: PresenceState[] }
/** Something of the address book as a line of a list. `name`: that of the stack it lies on top of; `signs`: the areas a file is in; `presence`: what others look at. */
export function GridRow({ x, open, onOpen, name, signs, presence }: RowProps) {
  const { doc } = useApp(), face = faceOf(doc, x, open)
  if (x.heap && name) {
    const n = x.heap.list.length
    const icon = (
      <span className="relative size-[38px] shrink-0">
        {[1, 0].map((i) => <span key={i} aria-hidden className="is-under absolute inset-0 rounded-md bg-muted ring-1 ring-black/10 dark:ring-white/15" style={underStyle(x.id, i) as CSSProperties} />)}
        <span className="relative block">{face.icon}</span>
      </span>
    )
    return <Row {...pickAll(picksOf(x))} data-pile={x.heap.pile.id} face={{ icon, title: name.title, about: '', when: name.sub, what: tr('everything.stack-n', { n }) }} line={name.sub} onClick={onOpen} end={<><span className="text-sm text-muted-foreground tabular-nums @min-[44rem]/grid:hidden">{number(n)}</span><ChevronRight className="size-4 text-muted-foreground" /></>} />
  }
  if (x.part === 'person' || x.part === 'org') return <WhoRow x={x} open={open} onOpen={onOpen} presence={presence} />
  const m = isFile(x) ? mediaOf(x.id) : undefined
  if (m && !x.heap && isWords(m)) return <WordsRow x={x} m={m} onOpen={onOpen} signs={signs} />
  return (
    <Row
      // a picture flies out of its place in the line and back
      face={{ ...face, icon: m && hasPicture(m) ? <span data-media={m.id} className="block shrink-0 overflow-hidden rounded-md">{face.icon}</span> : face.icon }}
      line={faceLine(x, face)}
      open={open}
      data-pick={m ? (m.deletedAt ? undefined : filePick(m.id)) : x.id}
      onClick={onOpen}
      end={m && <><UploadRing id={m.id} />{signs && <AreaSign colors={signs} />}</>}
    />
  )
}
