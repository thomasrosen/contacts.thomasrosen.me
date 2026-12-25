import { CalendarDays, ChevronLeft, Image, Languages, MapPin, Users, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp, type Selection } from '@/context'
import { setEditing, useEditing } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { facetLabel } from '@/model/address'
import { languageLabel } from '@/model/languages'
import { isPicture, isVideo } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { displayName, getThing } from '@/model/ops'
import { SelectionEmoji } from './PlaceParts'
import { roundButton } from './MainViewSwitch'
import { noCallout } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'

/** The name of what the sheet shows: in its header and in the list of the back button. */
export function selectionTitle(doc: Y.Doc, s: Selection): string {
  switch (s.kind) {
    case 'none':
      return ''
    case 'photo':
      return mediaOf(s.id)?.props.title || (mediaOf(s.id) && !isPicture(mediaOf(s.id)!) ? (isVideo(mediaOf(s.id)!) ? 'Video' : 'Datei') : 'Foto')
    case 'things':
      return s.ids.length === 1 ? displayName(getThing(doc, s.ids[0])) : `${s.ids.length} ausgewählt`
    case 'event':
    case 'place':
    case 'orgCategory':
      return displayName(getThing(doc, s.id))
    case 'pair':
      return `${displayName(getThing(doc, s.a))} & ${displayName(getThing(doc, s.b))}`
    case 'adr':
      return facetLabel(s.facet, s.parts)
    case 'lang':
      return languageLabel(s.tag, s.custom)
  }
}

function EntryIcon({ s }: { s: Selection }) {
  const { doc } = useApp()
  if (s.kind === 'things' && s.ids.length === 1) return <ThingAvatar thing={getThing(doc, s.ids[0])} size={24} />
  if (s.kind === 'place' || s.kind === 'orgCategory') return <SelectionEmoji id={s.id} />
  const Icon = s.kind === 'event' ? CalendarDays : s.kind === 'photo' ? Image : s.kind === 'adr' ? MapPin : s.kind === 'lang' ? Languages : Users
  return (
    <span className="flex size-6 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Icon className="size-3.5" />
    </span>
  )
}

const LONG_PRESS_MS = 450

/**
 * Back, like in iOS: a tap goes one step back (animated), a long press (finger or mouse) or a
 * right click lists every step of the way, newest first, to jump back to.
 */
function BackButton({ className }: { className?: string }) {
  const { doc, history, back, select } = useApp()
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  const earlier = history.slice(0, -1).map((s, i) => ({ s, i })).reverse()
  const previous = earlier[0]
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next, d) => {
        // the button itself does not toggle the list: a tap goes back, a long press opens it
        if (d.reason === 'trigger-press') return
        setOpen(next)
      }}
    >
      <DropdownMenuTrigger
        className={cn(className, noCallout)}
        title={`Zurück zu ${selectionTitle(doc, previous.s)} (gedrückt halten: alle)`}
        aria-label={`Zurück zu ${selectionTitle(doc, previous.s)}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          longPressed.current = false
          stop()
          timer.current = setTimeout(() => {
            longPressed.current = true
            navigator.vibrate?.(10)
            setOpen(true)
          }, LONG_PRESS_MS)
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => {
          e.preventDefault()
          stop()
          setOpen(true)
        }}
        onClick={() => {
          if (longPressed.current) return void (longPressed.current = false)
          if (open) setOpen(false)
          else back()
        }}
      >
        <ChevronLeft className="size-6 shrink-0" />
        <span className="min-w-0 truncate text-[15px] font-medium">{selectionTitle(doc, previous.s)}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Zurück zu</DropdownMenuLabel>
          {earlier.map(({ s, i }) => (
            <DropdownMenuItem key={i} className="py-2" onClick={() => back(i)}>
              <EntryIcon s={s} />
              <span className="min-w-0 flex-1 truncate">{selectionTitle(doc, s)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="py-2" onClick={() => select({ kind: 'none' })}>
          <span className="flex size-6 items-center justify-center">
            <X className="size-4.5" />
          </span>
          Schließen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Top of the sheet: close, or back while there is a way back (left), the title of what is open, edit (right). Sized like the list's header. */
export function SheetHeader({ className }: { className?: string }) {
  const { doc, selection, history, select } = useApp()
  // the title follows while the name is typed
  useDocVersion(doc, { throttleMs: 200 })
  const button = cn(roundButton, 'bg-black/5 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15')
  const one = selection.kind === 'things' && selection.ids.length === 1 ? selection.ids[0] : ''
  const editing = useEditing(one)
  const editable = !!one && !getThing(doc, one)?.get('deletedAt')
  return (
    <div className={cn('grid shrink-0 items-center gap-3', history.length > 1 ? 'grid-cols-[minmax(6.5rem,1fr)_minmax(0,auto)_minmax(max-content,1fr)]' : 'grid-cols-[minmax(2.75rem,1fr)_minmax(0,auto)_minmax(max-content,1fr)]', className)}>
      {history.length > 1 ? (
        <BackButton className={cn(button, 'w-fit max-w-full justify-start gap-0.5 pr-3.5 pl-2')} />
      ) : (
        <button className={button} title="Schließen (Esc)" aria-label="Schließen" onClick={() => select({ kind: 'none' })}>
          <X className="size-5" />
        </button>
      )}
      <span className="min-w-0 truncate px-1 text-center text-[17px] font-semibold">{selectionTitle(doc, selection)}</span>
      <span className="flex justify-end gap-2">
        {editable && (
          <button
            className={cn('h-11 rounded-full px-4 text-[15px] font-medium transition active:scale-95', editing ? 'bg-primary text-primary-foreground hover:opacity-90' : 'bg-black/5 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15')}
            onClick={() => setEditing(one, !editing)}
          >
            {editing ? 'Fertig' : 'Bearbeiten'}
          </button>
        )}
      </span>
    </div>
  )
}
