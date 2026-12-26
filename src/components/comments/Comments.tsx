import { tr } from '@/i18n'
import { MessageSquare } from '@/components/icons'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { addComment, COMMENT_FILE, type Comment } from '@/model/comments'
import type { CommentSpot } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { addText } from '@/model/mediaText'
import { thingIdOf, whoName } from '@/model/ops'
import type { YThing } from '@/model/schema'
import { useReadOnly } from '../Grouped'
import { Markdown } from '../Markdown'
import { NoteInput, notePad } from '../NoteCard'
import { SpotNote } from '../Notes'
import { ThingIcon } from '../photo/things'
import { PostIt } from '../PostIt'
import { closeComments, fieldComments, newComment, showComments, useCommenting } from './commenting'
import { spotText, together, useComments } from './spots'

/*
 * Notes on a spot. Where there is room they are yellow sheets (NoteCard.tsx): in lists and in the
 * small window (`CommentWindow`). On a picture, page or recording a yellow speech bubble with the
 * picture of who wrote it stands at the spot (`CommentPin`); at a field there is a small bubble with
 * the words next to it (`FieldNotes`).
 */

/** A yellow speech bubble with the picture of whoever wrote it. */
export function CommentFace({ by, size = 28, className }: { by: string; size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 rounded-full rounded-bl-[3px] bg-comment p-0.5 shadow-sm [&>*]:rounded-full', className)}>
      <ThingIcon id={by} size={size - 4} />
    </span>
  )
}

/** A note at its spot; `style` says where. */
export function CommentPin({ list, size, className, style }: { list: Comment[]; size?: number; className?: string; style?: React.CSSProperties }) {
  const { doc } = useApp()
  const label = `${tr('common.note')}, ${whoName(doc, list[0].m.createdBy)}`
  return (
    <button
      data-comment-pin
      className={cn('absolute z-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform hover:scale-115', className)}
      style={style}
      title={label}
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        showComments(list.map((c) => c.m.id), e.currentTarget.getBoundingClientRect())
      }}
    >
      <CommentFace by={list[0].m.createdBy} size={size} />
      {list.length > 1 && <span className="absolute -top-1 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-comment px-1 text-3xs font-semibold text-black tabular-nums">{list.length}</span>}
    </button>
  )
}

/** The small window at a spot; stands once in the app. */
export function CommentWindow() {
  const { user } = useApp()
  const { ids, draft, at, cancel } = useCommenting()
  const on = draft?.on ?? mediaOf(ids[0])?.props.comment?.on ?? ''
  const list = useComments(on).filter((c) => ids.includes(c.m.id))
  const close = () => {
    cancel?.()
    closeComments()
  }
  const open = !!at && (!!draft || list.length > 0)
  return (
    <Popover open={open} onOpenChange={(o) => !o && close()}>
      {/* the sheets lie on the page by themselves: the window around them can't be seen */}
      <PopoverContent anchor={at ? { getBoundingClientRect: () => at } : undefined} side="top" sideOffset={2} className="max-h-96 w-72 gap-3 overflow-y-auto bg-transparent p-3 shadow-none ring-0">
        {draft ? (
          <PostIt id="new" className={notePad}>
            {spotText(draft) && <p className="mb-1 text-xs font-medium text-muted-foreground tabular-nums">{spotText(draft)}</p>}
            <NoteInput
              key={JSON.stringify(draft)}
              onDone={(text) => {
                if (text === null) return close()
                void (draft.on ? addComment(user, draft, text) : addText({ name: COMMENT_FILE, text, by: user, props: { sticky: true } }))
                closeComments()
              }}
            />
          </PostIt>
        ) : (
          list.map((c) => <SpotNote key={c.m.id} c={c} />)
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Small, where there is no room for a sheet: a yellow bubble, and the words like all others. */
export const MiniNote = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn('flex items-start gap-1.5 text-xs', className)}>
    <MessageSquare filled className="mt-px size-3.5 shrink-0 text-comment" />
    {children}
  </span>
)
/** The notes on a field, below what it says. */
export function FieldNotes({ thing, propId, className }: { thing: YThing; propId: string; className?: string }) {
  const list = useComments(thingIdOf(thing) ?? '', propId)
  return list.map((c) => (
    <button key={c.m.id} type="button" data-field-note className={cn('mt-0.5 block w-full text-left', className)} title={tr('common.note')} onClick={(e) => showComments([c.m.id], e.currentTarget.getBoundingClientRect())}>
      <MiniNote>
        <span className="line-clamp-2 min-w-0 wrap-anywhere">
          <Markdown text={c.text} />
        </span>
      </MiniNote>
    </button>
  ))
}
/** Next to a field: writes a note on it. */
export function FieldComments({ thing, propId, className }: { thing: YThing; propId: string; className?: string }) {
  if (useReadOnly()) return null
  return (
    <button
      type="button"
      data-field-comments
      className={cn('shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-comment focus-visible:opacity-100', className)}
      title={tr('notes.add')}
      aria-label={tr('notes.add')}
      onClick={(e) => fieldComments(thingIdOf(thing) ?? '', propId, e.currentTarget.getBoundingClientRect())}
    >
      <MessageSquare className="size-3.5" />
    </button>
  )
}

/** The notes on a picture or page, in percent of it. `adding`: the next tap says where a new one is. */
export function CommentLayer({ on, spot = {}, adding, onAdded, show = true, filter }: { on: string; /** what else a new one gets: page, second */ spot?: Partial<CommentSpot>; adding: boolean; onAdded: () => void; show?: boolean; filter?: (at: CommentSpot) => boolean }) {
  const list = useComments(on).filter((c) => c.at.x !== undefined && (!filter || filter(c.at)))
  const draft = useCommenting((s) => (s.at && s.draft?.on === on && s.draft.x !== undefined && s.draft.page === spot.page ? s.draft : null))
  const round = (n: number) => Math.round(n * 100) / 100
  return (
    <div
      className={cn('absolute inset-0 z-2', adding ? 'pointer-events-auto cursor-crosshair touch-none' : 'pointer-events-none [&>*]:pointer-events-auto')}
      onPointerDown={(e) => adding && e.stopPropagation()}
      onClick={(e) => {
        if (!adding) return
        e.stopPropagation()
        const box = e.currentTarget.getBoundingClientRect()
        newComment({ on, ...spot, x: round(((e.clientX - box.left) / box.width) * 100), y: round(((e.clientY - box.top) / box.height) * 100) }, new DOMRect(e.clientX - 6, e.clientY - 6, 12, 12))
        onAdded()
      }}
    >
      {show && together(list, (a, b) => Math.hypot(a.x! - b.x!, a.y! - b.y!) < 2).map((g) => <CommentPin key={g[0].m.id} list={g} style={{ left: `${g[0].at.x}%`, top: `${g[0].at.y}%` }} />)}
      {draft && <span className="absolute size-3 -translate-1/2 rounded-full bg-comment ring-2 ring-white" style={{ left: `${draft.x}%`, top: `${draft.y}%` }} />}
    </div>
  )
}
