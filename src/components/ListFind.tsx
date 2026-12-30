import { tr } from '@/i18n'
import { AtSign, Building, CircleX, Link, ListFilter, MapPin, Search, Tag } from '@/components/icons'
import { useId, useRef, useState, type ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { facetsIn, findIn, type About, type Facet } from '@/model/listFind'
import { getThing } from '@/model/ops'
import { Choices, FieldChip, LABELS, likeTyped, tagIn, withoutTag, type Choice, type Entry } from './Choices'
import { Group } from './Grouped'
import { LinkMark, Mark } from './Mark'
import { ThingAvatar } from './ThingAvatar'
import { WrapInput } from './WrapInput'
import { HelpFoot } from './Help'

/** So many stand next to each other; more are put together by what they are. */
const FLAT = 8
/** Shorter lists are seen at a glance; those that can be sorted always have it. */
const LEAST = 6
const GROUPS: Record<string, { label: string; icon: ReactNode }> = {
  links: { label: tr('common.connections'), icon: <Link /> },
  orgs: { label: tr('common.orgs'), icon: <Building /> },
  [LABELS]: { label: tr('common.labels'), icon: <Tag /> },
  who: { label: tr('listFind.mentioned'), icon: <AtSign /> },
  towns: { label: tr('common.places'), icon: <MapPin /> },
}

function FacetIcon({ facet, size = 20 }: { facet: Facet; size?: number }) {
  const { doc } = useApp()
  if (facet.thing) return <ThingAvatar thing={getThing(doc, facet.thing)} size={size} />
  if (facet.color) return <LinkMark c={{ color: facet.color, icon: '' }} />
  return facet.mark ? <Mark mark={facet.mark} className="text-base text-foreground" /> : <ListFilter />
}

/**
 * The search within one list of a page: a small button for next to its heading, where it is sorted too, and
 * the field that it opens, in which is also filtered. `least`: from so many entries on there is one.
 */
export function useListFind<T>(items: T[], about: (x: T) => About, least = LEAST): { shown: T[]; /** something is searched for */ finding: boolean; open: boolean; button: ReactNode; field: ReactNode } {
  const id = useId(), box = useRef<HTMLLabelElement>(null)
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [chosen, setChosen] = useState<Facet[]>([]), [offers, setOffers] = useState(false)
  const possible = items.length >= least || (open && items.length > 0)
  if (!open || !possible)
    return {
      shown: items,
      finding: false,
      open: false,
      field: null,
      button: possible && <FindButton onClick={() => (setOpen(true), setOffers(true))} />,
    }

  const close = () => {
    setOpen(false)
    setText('')
    setChosen([])
  }
  const list = items.map(about), tag = tagIn(text), words = withoutTag(text)
  const all = facetsIn(list, tag ? words : '', chosen).map((f): Choice & { of: string } => ({
    of: f.of,
    key: `${f.of}:${f.key}`,
    label: f.label,
    icon: <FacetIcon facet={f} />,
    n: f.n,
    onPick: () => {
      setChosen([...chosen, f])
      setText(tag ? words : '')
    },
  }))
  const kinds = [...new Set(all.map((c) => c.of))].map((of): Entry => ({ key: of, ...(GROUPS[of] ?? GROUPS.links), list: all.filter((c) => c.of === of) }))
  // a kind of its own stands there with each of its entries
  const entries = text.trim() ? likeTyped(kinds, tag || text) : all.length <= FLAT ? all : kinds.flatMap((k) => ('list' in k && (!GROUPS[k.key] || k.list.length === 1) ? k.list : [k]))
  const shown = offers && entries.length > 0
  return {
    shown: findIn(list, words, chosen).map((i) => items[i]),
    finding: !!words || chosen.length > 0,
    open: true,
    button: <FindButton on onClick={close} />,
    field: (
      <Popover open={shown} onOpenChange={(o, d) => o || box.current?.contains(d.event.target as Node) || setOffers(false)}>
        <label ref={box} htmlFor={id} className="mb-2 flex min-h-9 cursor-text items-start gap-2 rounded-[1.125rem] bg-foreground/[0.07] pr-1 pl-3" onClick={() => setOffers(true)}>
          <Search className="h-9 w-4 shrink-0 text-muted-foreground" />
          <WrapInput
            id={id}
            autoFocus
            wrapperClassName="my-1.5 flex-1"
            className="py-0 text-base leading-6 placeholder:text-muted-foreground"
            before={chosen.map((f) => (
              <FieldChip key={`${f.of}:${f.key}`} label={f.label} onRemove={() => setChosen(chosen.filter((x) => x !== f))}>
                {f.of !== LABELS && (f.thing || f.color) && <FacetIcon facet={f} size={16} />}
                <span className="truncate">{f.of === LABELS ? `#${f.label}` : f.label}</span>
              </FieldChip>
            ))}
            placeholder={chosen.length ? '' : tr('common.search')}
            aria-label={tr('listFind.search')}
            enterKeyHint="search"
            value={text}
            onFocus={() => setOffers(true)}
            onValue={(v) => {
              setText(v)
              setOffers(true)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !text && chosen.length) setChosen(chosen.slice(0, -1))
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                // a label that is half written
                const [first] = tag ? entries : []
                if (first && 'onPick' in first) return first.onPick()
                setOffers(false)
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                if (shown) setOffers(false)
                else close()
              }
            }}
          />
          <IconButton size="sm" className="my-1.5" title={tr('search.close')} onClick={(e) => (e.preventDefault(), close())}>
            <CircleX filled className="size-4.5 text-muted-foreground/50" />
          </IconButton>
        </label>
        <PopoverContent align="start" side="bottom" anchor={box} initialFocus={false} finalFocus={false} className="w-(--anchor-width) max-w-96 min-w-72 gap-0 p-0">
          <Choices entries={entries} />
          <HelpFoot id="search" />
        </PopoverContent>
      </Popover>
    ),
  }
}

/** As small as the button it is sorted with, which it stands next to. */
const FindButton = ({ on, onClick }: { on?: boolean; onClick: () => void }) => (
  // the padding only makes it easier to hit
  <button type="button" className={cn('-my-2 -mr-2 flex shrink-0 items-center rounded-md p-2 transition hover:text-foreground', on ? 'text-foreground' : 'text-muted-foreground')} title={tr('listFind.search')} aria-label={tr('listFind.search')} aria-expanded={!!on} onClick={onClick}>
    <Search className="size-3.5" bold />
  </button>
)

/** A list of a page with its own search. `rows`: draws those that are left. */
export function FindGroup<T>({ title, help, sort, items, about, least = sort ? 2 : LEAST, rows, children }: { title: ReactNode; /** the document that explains it */ help?: string; /** the button it is sorted with */ sort?: ReactNode; items: T[]; about: (x: T) => About; least?: number; rows: (shown: T[], finding: boolean) => ReactNode; /** what always stands at its end */ children?: ReactNode }) {
  const { shown, finding, button, field } = useListFind(items, about, least)
  return (
    <Group title={title} help={help} action={(sort || button) && <span className="flex shrink-0 items-center gap-2">{sort}{button}</span>} field={field}>
      {rows(shown, finding)}
      {finding && !shown.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('common.nothing-found')}</p>}
      {children}
    </Group>
  )
}
