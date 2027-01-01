import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import { ChevronRight, Star } from '@/components/icons'
import { useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { number, tr } from '@/i18n'
import { cn } from '@/lib/utils'
import type { Fact } from '@/model/facts'
import { hasPicture } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { getRoots } from '@/model/schema'
import { filePick } from '@/model/picks'
import { AreaSign } from '../AreaSign'
import { faceLine, faceOf, FactSign, type Face } from '../EntryFace'
import { FactRow } from '../facts/parts'
import { noCallout } from '../PersonActions'
import { PresenceDots } from '../PresenceDots'
import { useDropFor } from '../ScreenDrop'
import { underStyle } from '../lying'
import { UploadRing } from '../photo/Steps'
import { pickAll } from '../picks'
import { isFile, picksOf, type Tile } from './gridParts'

/** How high a line of the list is, in px. */
export const ROW = 54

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
      <span className={cn('hidden w-[22%] shrink-0 truncate text-sm @min-[44rem]/grid:block', quiet)}>{what}</span>
      <span className={cn('hidden w-[24%] shrink-0 truncate text-sm @min-[44rem]/grid:block', quiet)}>{when}</span>
      {/* as wide in every line, so that the columns stand below each other */}
      <span className="flex shrink-0 items-center justify-end gap-1.5 empty:hidden @min-[44rem]/grid:flex! @min-[44rem]/grid:w-12">{end}</span>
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

/** A fact in the list: the whole sentence with all that is linked in it, as on a page, so it is as high as it needs. `alone`: only facts are listed, so nothing has to say that it is one. */
export function FactLine({ fact, alone }: { fact: Fact; alone: boolean }) {
  return (
    <div data-fact-line className={cn('flex rounded-lg [--fact-l:0.5rem] hover:bg-foreground/[0.06] has-[[data-fact-edit]]:bg-foreground/[0.06]', !alone && 'pl-2 [--fact-l:0.75rem]')}>
      {!alone && <span className="flex h-[54px] shrink-0 items-center"><FactSign /></span>}
      <div className="min-w-0 flex-1"><FactRow fact={fact} /></div>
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
