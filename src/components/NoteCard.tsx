import { tr } from '@/i18n'
import { stampText as when } from '@/i18n/when'
import { Ellipsis, Maximize, Pencil, Trash } from '@/components/icons'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { whoName } from '@/model/ops'
import { keepMarks, putMention, withoutMarks } from '@/model/writtenText'
import { TYPED } from '@/model/mentions'
import { MentionPicker, written } from './doc/MentionPicker'
import { findLinks } from './facts/LinkPicker'
import { useReadOnly } from './Grouped'
import { Markdown } from './Markdown'
import { showPhoto } from './photo/open'
import { ThingIcon } from './photo/things'
import { PostIt } from './PostIt'

export const openNote = (id: string) => showPhoto(id, { list: [id] })

/** Writes a note, with @ to mention somebody; `null`: rather not. Return keeps it, with Shift it is a new line. */
export function NoteInput({ start = '', placeholder = tr('common.note'), empty, onDone }: { start?: string; placeholder?: string; /** it can also be left without words, then `onDone` gets '' */ empty?: boolean; onDone: (text: string | null) => void }) {
  // its signs stay out of sight: written is the text as it is read
  const [source, setSource] = useState(start), text = withoutMarks(source)
  const [pick, setPick] = useState<{ from: number; to: number; typed: string } | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const { doc, user } = useApp()
  const send = () => onDone(source.trim() || (empty ? '' : null))
  const take = ([id]: string[]) => {
    if (!pick) return
    const next = putMention(source, pick.from, pick.to, [written(id)]), at = withoutMarks(next).length - (text.length - pick.to), gap = /^\s/.test(text.slice(pick.to)) ? '' : ' '
    setSource(gap ? keepMarks(next, `${withoutMarks(next).slice(0, at)}${gap}${withoutMarks(next).slice(at)}`) : next)
    setPick(null)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(at + 1, at + 1)
    })
  }
  return (
    <div className="grid gap-2">
      {pick && <MentionPicker key="typed" typed={pick.typed} at={() => field.current?.getBoundingClientRect() ?? new DOMRect()} onChange={take} onClose={() => setPick(null)} />}
      <textarea
        ref={field}
        autoFocus
        rows={3}
        aria-label={tr('common.note')}
        placeholder={placeholder}
        className="field-sizing-content max-h-60 w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
        value={text}
        onChange={(e) => {
          const { value, selectionStart: at } = e.target, typed = TYPED.exec(value.slice(0, at))?.[1]
          setSource(keepMarks(source, value))
          setPick(typed === undefined ? null : { from: at - typed.length - 1, to: at, typed })
        }}
        onKeyDown={(e) => {
          if (pick && e.key === 'Escape') return e.stopPropagation(), setPick(null)
          const first = pick?.typed && e.key === 'Enter' && !e.nativeEvent.isComposing ? findLinks(doc, user, pick.typed, 1) : []
          if (first && first.length) return e.preventDefault(), take(first)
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
        <Button size="sm" disabled={!text.trim() && !empty} onClick={send}>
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
export function NoteCard({ id, pick, text, by, at, spot, sign, onSpot, onOpen = () => openNote(id), onChange, onRemove, className }: { id: string; /** what it is, to choose it (model/picks.ts) */ pick: string; text: string; by: string; at: number; spot?: ReactNode; /** the sign of its areas, at its foot */ sign?: ReactNode; onSpot?: () => void; onOpen?: () => void; onChange: (text: string) => void; onRemove: () => void; className?: string }) {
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
    <PostIt data-note data-pick={pick} className={cn('group/note', notePad, className)}>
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
            {sign}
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
