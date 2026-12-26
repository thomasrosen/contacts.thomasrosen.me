import { tr } from '@/i18n'
import { stampText as when } from '@/i18n/when'
import { Ellipsis, Maximize, Pencil, Trash } from '@/components/icons'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { whoName } from '@/model/ops'
import { useReadOnly } from './Grouped'
import { Markdown } from './Markdown'
import { showPhoto } from './photo/open'
import { ThingIcon } from './photo/things'
import { PostIt } from './PostIt'

export const openNote = (id: string) => showPhoto(id, { list: [id] })

/** Writes a note; `null`: rather not. Return keeps it, with Shift it is a new line. */
export function NoteInput({ start = '', placeholder = tr('common.note'), onDone }: { start?: string; placeholder?: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(start)
  const send = () => onDone(text.trim() || null)
  return (
    <div className="grid gap-2">
      <textarea
        autoFocus
        rows={3}
        aria-label={tr('common.note')}
        placeholder={placeholder}
        className="field-sizing-content max-h-60 w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return e.stopPropagation(), onDone(null)
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || matchMedia('(pointer: coarse)').matches) return
          e.preventDefault()
          send()
        }}
      />
      <div className="flex justify-end gap-1.5 pr-5">
        <Button size="sm" variant="ghost" className="hover:bg-muted" onClick={() => onDone(null)}>
          {tr('common.cancel')}
        </Button>
        <Button size="sm" disabled={!text.trim()} onClick={send}>
          {tr('common.save')}
        </Button>
      </div>
    </div>
  )
}

/** The room every note has around its words. */
export const notePad = 'px-3.5 pt-3 pb-3.5'

/**
 * A note as a yellow sheet, wherever there is room for one: its first lines, who wrote it and when.
 * A click opens it as the document it is. `spot`: what it is on, where that can't be seen; `onSpot` goes there.
 */
export function NoteCard({ id, text, by, at, spot, onSpot, onOpen = () => openNote(id), onChange, onRemove, className }: { id: string; text: string; by: string; at: number; spot?: ReactNode; onSpot?: () => void; onOpen?: () => void; onChange: (text: string) => void; onRemove: () => void; className?: string }) {
  const { doc } = useApp(), read = useReadOnly()
  const [editing, setEditing] = useState(false), [cut, setCut] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, editing])
  return (
    <PostIt id={id} data-note className={cn('group/note', notePad, className)}>
      {spot && (
        <button className="mb-1.5 flex max-w-full items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums enabled:hover:bg-foreground/15 [&_svg]:size-3.5 [&_svg]:shrink-0" disabled={!onSpot} onClick={onSpot}>
          {spot}
        </button>
      )}
      {editing ? (
        <NoteInput start={text} onDone={(now) => (now !== null && onChange(now), setEditing(false))} />
      ) : (
        <>
          <button className="block w-full text-left text-sm" onClick={onOpen}>
            <span ref={box} className="line-clamp-5 wrap-anywhere whitespace-pre-wrap">
              <Markdown text={text} />
            </span>
            {cut && <span className="mt-1 block text-xs font-medium text-muted-foreground">{tr('common.show-more')}</span>}
          </button>
          <div className="mt-2 flex h-5 items-center gap-1.5 text-xs text-muted-foreground">
            {by && <ThingIcon id={by} size={18} />}
            <span className="truncate">{whoName(doc, by)}</span>
            <span className="shrink-0 tabular-nums">{when(at)}</span>
            <DropdownMenu>
              <DropdownMenuTrigger className="-my-1 flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-foreground/10" aria-label={tr('common.more')}>
                <Ellipsis className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <MenuItem onClick={onOpen}>
                  <Maximize /> {tr('common.open')}
                </MenuItem>
                {!read && (
                  <>
                    <MenuItem onClick={() => setEditing(true)}>
                      <Pencil /> {tr('common.edit')}
                    </MenuItem>
                    <MenuItem variant="destructive" onClick={onRemove}>
                      <Trash /> {tr('common.delete')}
                    </MenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </>
      )}
    </PostIt>
  )
}
