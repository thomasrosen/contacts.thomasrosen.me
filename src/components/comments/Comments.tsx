import { tr } from '@/i18n'
import { AddComment, Ellipsis, MessageSquare, Pencil, Trash } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/context'
import { stampText as when } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { addComment, changeComment, commentsOn, removeComment, type Comment } from '@/model/comments'
import type { CommentSpot } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { getThing, propsOf, propValue, resolveWho, thingIdOf, whoName } from '@/model/ops'
import type { YThing } from '@/model/schema'
import { stampText } from '@/model/writtenText'
import { Group, useReadOnly } from '../Grouped'
import { Markdown } from '../Markdown'
import { ThingIcon } from '../photo/things'
import { closeComments, fieldComments, newComment, showComments, useCommenting } from './commenting'

/*
 * Comments look the same wherever they are: yellow, with the picture of who wrote it, when, and the
 * spot they are on. In a list below something (`CommentList`), as a pin at their spot (`CommentPin`)
 * and in the small window a pin opens (`CommentWindow`).
 */

/** All comments on something, always as they are now. */
export function useComments(on: string, prop?: string): Comment[] {
  const { doc } = useApp()
  useMediaVersion()
  useMediaTexts()
  return commentsOn(on, prop, doc)
}

/** Where in it: "1:12", "Seite 3". */
export function spotText(at: CommentSpot) {
  if (at.start !== undefined) return stampText(at.start)
  if (at.page !== undefined) return tr('comments.page', { page: at.page })
  return ''
}

/** A yellow speech bubble with the picture of whoever wrote it. */
export function CommentFace({ by, size = 28, className }: { by: string; size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 rounded-full rounded-bl-[3px] bg-comment p-0.5 shadow-sm [&>*]:rounded-full', className)}>
      <ThingIcon id={by} size={size - 4} />
    </span>
  )
}

/** A comment at its spot; `style` says where. */
export function CommentPin({ list, size, className, style }: { list: Comment[]; size?: number; className?: string; style?: React.CSSProperties }) {
  const { doc } = useApp()
  const label = `${tr('common.comment')}, ${whoName(doc, list[0].m.createdBy)}`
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

/** One comment with everything that can be done with it. */
function CommentRow({ c, onGo, className }: { c: Comment; /** goes to its spot */ onGo?: () => void; className?: string }) {
  const { doc, user } = useApp(), read = useReadOnly()
  // on one field: what it says
  const field = c.at.prop ? propsOf(getThing(doc, resolveWho(doc, c.at.on))).find(([id]) => id === c.at.prop)?.[1] : undefined
  const [editing, setEditing] = useState(false), spot = spotText(c.at) || (field ? propValue(field).slice(0, 40) : '')
  return (
    <div data-comment className={cn('flex items-start gap-2.5 px-3 py-2.5', className)}>
      <CommentFace by={c.m.createdBy} className="mt-0.5" />
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-baseline gap-1.5 text-xs text-muted-foreground">
          <span className="truncate font-medium text-foreground">{whoName(doc, c.m.createdBy)}</span>
          <span className="shrink-0 tabular-nums">{when(c.m.createdAt)}</span>
        </div>
        {editing ? (
          <CommentInput start={c.text} onDone={(text) => (text !== null && void changeComment(c.m.id, text), setEditing(false))} />
        ) : (
          <button className="block w-full text-left wrap-anywhere whitespace-pre-wrap select-text" disabled={!onGo} onClick={onGo}>
            {spot && <span className="mr-1.5 rounded-full bg-comment/25 px-1.5 py-px text-xs font-medium tabular-nums">{spot}</span>}
            <Markdown text={c.text} />
          </button>
        )}
      </div>
      {!read && !editing && (
        <DropdownMenu>
          <DropdownMenuTrigger className="-mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" aria-label={tr('common.more')}>
            <Ellipsis className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <MenuItem onClick={() => setEditing(true)}>
              <Pencil /> {tr('common.edit')}
            </MenuItem>
            <MenuItem variant="destructive" onClick={() => removeComment(c.m.id, user)}>
              <Trash /> {tr('common.delete')}
            </MenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/** Writes a comment; `null`: rather not. Return sends it, with Shift it is a new line. */
function CommentInput({ start = '', onDone }: { start?: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(start)
  const send = () => onDone(text.trim() || null)
  return (
    <div className="grid gap-2">
      <textarea
        autoFocus
        rows={2}
        aria-label={tr('common.comment')}
        placeholder={tr('common.comment')}
        className="field-sizing-content max-h-60 w-full resize-none rounded-lg bg-foreground/5 px-2.5 py-2 text-sm outline-none"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return e.stopPropagation(), onDone(null)
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || matchMedia('(pointer: coarse)').matches) return
          e.preventDefault()
          send()
        }}
      />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => onDone(null)}>
          {tr('common.cancel')}
        </Button>
        <Button size="sm" className="bg-comment text-black hover:bg-comment/85" disabled={!text.trim()} onClick={send}>
          {tr('common.save')}
        </Button>
      </div>
    </div>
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
      <PopoverContent anchor={at ? { getBoundingClientRect: () => at } : undefined} side="top" sideOffset={8} className="max-h-80 w-80 gap-0 overflow-y-auto p-0">
        {draft ? (
          <div className="flex items-start gap-2.5 p-3">
            <CommentFace by={user} className="mt-0.5" />
            <div className="min-w-0 flex-1">
              {spotText(draft) && <p className="mb-1 text-xs font-medium text-muted-foreground tabular-nums">{spotText(draft)}</p>}
              <CommentInput
                key={JSON.stringify(draft)}
                onDone={(text) => {
                  if (text === null) return close()
                  void addComment(user, draft, text)
                  closeComments()
                }}
              />
            </div>
          </div>
        ) : (
          list.map((c, i) => <CommentRow key={c.m.id} c={c} className={cn(i > 0 && 'border-t')} />)
        )}
      </PopoverContent>
    </Popover>
  )
}

/** The bubble next to a field: yellow with who wrote, once somebody did; else it writes one. */
export function FieldComments({ thing, propId, className }: { thing: YThing; propId: string; className?: string }) {
  const on = thingIdOf(thing) ?? '', list = useComments(on, propId), read = useReadOnly()
  if (read && !list.length) return null
  return (
    <button
      type="button"
      data-field-comments
      className={cn('shrink-0', list.length ? '-my-0.5' : 'text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-comment focus-visible:opacity-100', className)}
      title={tr('common.comment')}
      aria-label={tr('common.comment')}
      onClick={(e) => fieldComments(on, propId, list.map((c) => c.m.id), e.currentTarget.getBoundingClientRect())}
    >
      {list.length ? <CommentFace by={list[0].m.createdBy} size={20} /> : <MessageSquare className="size-3.5" />}
    </button>
  )
}

/** All comments on something, one below the other, and the way to write one on all of it. */
export function CommentList({ on, prop, onGo, title = tr('comments.title') }: { on: string; prop?: string; onGo?: (at: CommentSpot) => void; title?: ReactNode }) {
  const read = useReadOnly(), list = useComments(on, prop)
  if (read && !list.length) return null
  return (
    <Group title={title}>
      <Comments on={on} prop={prop} onGo={onGo} />
    </Group>
  )
}
/** The same as rows, for a group that has more in it. */
export function Comments({ on, prop, onGo }: { on: string; prop?: string; onGo?: (at: CommentSpot) => void }) {
  const { user } = useApp(), read = useReadOnly(), list = useComments(on, prop)
  const [writing, setWriting] = useState(false)
  return (
    <>
      {list.map((c) => (
        <CommentRow key={c.m.id} c={c} onGo={onGo && (spotText(c.at) || c.at.x !== undefined || c.at.mark) ? () => onGo(c.at) : undefined} />
      ))}
      {writing ? (
        <div className="p-3">
          <CommentInput onDone={(text) => (text !== null && void addComment(user, { on, ...(prop ? { prop } : {}) }, text), setWriting(false))} />
        </div>
      ) : (
        !read && <AddCommentRow onClick={() => setWriting(true)} />
      )}
    </>
  )
}
const AddCommentRow = ({ onClick }: { onClick: () => void }) => (
  <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm font-medium hover:bg-muted/50" onClick={onClick}>
    <AddComment className="size-5 text-comment" /> {tr('comments.add')}
  </button>
)

/** Pins that would lie on each other stand together as one. */
export function together(list: Comment[], near: (a: CommentSpot, b: CommentSpot) => boolean): Comment[][] {
  const out: Comment[][] = []
  for (const c of list) {
    const same = out.find((g) => near(g[0].at, c.at))
    if (same) same.push(c)
    else out.push([c])
  }
  return out
}

/** The comments on a picture or page, in percent of it. `adding`: the next tap says where a new one is. */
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
