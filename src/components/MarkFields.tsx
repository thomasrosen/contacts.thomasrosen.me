import { useMemo, useState } from 'react'
import { Check, ChevronDown, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr, type Key } from '@/i18n'
import { cn } from '@/lib/utils'
import { norm } from '@/model/address'
import { COLOR_PAIRS, textOn } from '@/model/colors'
import { markOf, readMark } from '@/model/mark'
import { SYMBOL_GROUPS, SYMBOLS, type SymbolGroup } from '@/model/symbolNames'
import { inputClass, selectClass } from './FormRows'
import { Mark } from './Mark'
import { Input } from './ui/input'

/* What a category is shown with: a symbol, a colour, both or neither (model/mark.ts). */

/** What a symbol is called, and all it is found by. */
const wordsOf = (name: string) => tr(`symbols.${name.replaceAll('_', '-')}` as Key)
const nameOf = (name: string) => wordsOf(name).split(',')[0]
const GROUPS: Record<SymbolGroup, string> = { food: tr('symbolGroups.food'), out: tr('symbolGroups.out'), nature: tr('symbolGroups.nature'), sport: tr('symbolGroups.sport'), shops: tr('symbolGroups.shops'), home: tr('symbolGroups.home'), travel: tr('symbolGroups.travel'), people: tr('symbolGroups.people'), files: tr('symbolGroups.files'), signs: tr('symbolGroups.signs') }

/** All symbols by what they are about, or those that fit what is typed. */
function SymbolGrid({ icon, color, onPick }: { icon: string; color: string; onPick: (icon: string) => void }) {
  const [q, setQ] = useState('')
  const all = useMemo(() => new Map(SYMBOLS.map((s) => [s, norm(`${wordsOf(s)} ${s}`)])), [])
  const words = norm(q).split(' ').filter(Boolean)
  const fits = (s: string) => words.every((w) => all.get(s)!.includes(w))
  const groups = (Object.keys(GROUPS) as SymbolGroup[]).map((g) => ({ g, list: SYMBOL_GROUPS[g].filter(fits) })).filter((x) => x.list.length)
  return (
    <>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('markFields.search')} aria-label={tr('markFields.search')} className="h-9" />
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        {groups.map(({ g, list }) => (
          <section key={g} aria-label={GROUPS[g]} className="pb-2">
            <h3 className="px-1 pt-1 pb-0.5 text-xs text-muted-foreground">{GROUPS[g]}</h3>
            <div className="grid grid-cols-7">
              {list.map((s) => (
                <button key={s} type="button" title={nameOf(s)} aria-label={nameOf(s)} aria-pressed={s === icon} className={cn('flex aspect-square items-center justify-center rounded-lg text-xl outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring/60', s === icon && 'bg-white/20')} onClick={() => onPick(s)}>
                  <Mark mark={markOf(s, color)} />
                </button>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && <p className="py-6 text-center text-sm text-muted-foreground">{tr('markFields.nothing')}</p>}
      </div>
    </>
  )
}

/** The symbol of a category, picked from all there are. `mark`: what it is shown with now. */
export function SymbolField({ mark, onChange }: { mark: string; onChange: (icon: string) => void }) {
  const [open, setOpen] = useState(false)
  const { icon, color, emoji } = readMark(mark), has = icon || emoji
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={selectClass} aria-label={`${tr('markFields.symbol')}: ${icon ? nameOf(icon) : emoji || tr('markFields.none')}`}>
          {has && <Mark mark={mark} className="text-lg" />}
          <span className={cn('min-w-0 flex-1 truncate', !has && 'text-muted-foreground')}>{icon ? nameOf(icon) : !emoji && tr('markFields.none')}</span>
          <ChevronDown className="size-4 shrink-0 opacity-50" />
        </PopoverTrigger>
        <PopoverContent className="h-[min(26rem,var(--available-height))] w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden pb-0">
          <SymbolGrid icon={icon} color={color} onPick={(s) => (onChange(s), setOpen(false))} />
        </PopoverContent>
      </Popover>
      {has && (
        <Button variant="ghost" size="icon-sm" title={tr('markFields.symbol-remove')} aria-label={tr('markFields.symbol-remove')} onClick={() => onChange('')}>
          <X />
        </Button>
      )}
    </>
  )
}

/** A colour: one of the usual ones, or any other. `optional`: it may also be taken away. `colors`: other usual ones, as squares, like the signs of areas. */
export function ColorField({ value, optional, colors, onChange }: { value: string; optional?: boolean; colors?: string[]; onChange: (c: string) => void }) {
  const usual = colors ? colors.map((c) => ({ name: c, vivid: c })) : COLOR_PAIRS, round = colors ? 'rounded-xs' : 'rounded-full'
  const [text, setText] = useState(value)
  // a new colour from outside (picker, someone else) replaces what is typed
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(value)
  }
  return (
    <>
      <div className="flex w-full flex-wrap gap-1.5" role="group" aria-label={tr('category.colour')}>
        {usual.map(({ name, vivid }) => {
          const on = vivid.toLowerCase() === value.toLowerCase()
          return (
            <button key={vivid} type="button" title={name} aria-label={name} aria-pressed={on} className={cn('flex size-6 items-center justify-center ring-1 ring-black/10 transition hover:scale-110 dark:ring-white/15', round)} style={{ background: vivid, color: textOn(vivid) }} onClick={() => onChange(vivid.toLowerCase())}>
              {on && <Check className="size-4" bold />}
            </button>
          )
        })}
      </div>
      <label className={cn('relative size-8 shrink-0 cursor-pointer ring-1 ring-black/10 transition hover:scale-105 dark:ring-white/15', round, !value && 'bg-muted')} style={value ? { background: value } : undefined} title={tr('category.pick-colour')}>
        <input type="color" className="absolute inset-0 size-full cursor-pointer opacity-0" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#94a3b8'} onChange={(e) => onChange(e.target.value)} />
      </label>
      <input
        className={cn(inputClass, 'w-28 flex-none font-mono uppercase')}
        value={text}
        placeholder={tr('common.none')}
        aria-label={tr('category.colour')}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.trim()
          setText(v)
          if (!v && optional) return onChange('')
          const hex = v.startsWith('#') ? v : `#${v}`
          if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) onChange(hex.toLowerCase())
        }}
      />
      {optional && value && (
        <Button variant="ghost" size="icon-sm" title={tr('markFields.colour-remove')} aria-label={tr('markFields.colour-remove')} onClick={() => onChange('')}>
          <X />
        </Button>
      )}
    </>
  )
}
