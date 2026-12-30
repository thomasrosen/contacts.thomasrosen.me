import { useDeferredValue, useMemo, useState } from 'react'
import { Search, X } from '@/components/icons'
import { LOCALES, number, TEXTS, tr, type Key, type Text } from '@/i18n'
import { fold } from '@/model/text'
import { languageLabel } from '@/model/languages'
import { cn } from '@/lib/utils'
import { Empty } from './Empty'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

const KEYS = Object.keys(TEXTS) as Key[]
/** The names of categories and the like may stay German and English; everybody else sees the English one. */
const isMissing = (k: Key, l: string) => TEXTS[k][l] === undefined && !(k.startsWith('data.') && TEXTS[k]['de-DE'] && TEXTS[k]['en-GB'])
/** Every form of a text; without one the language is missing. */
const formsOf = (t: Text | undefined): [string, string][] => (t === undefined ? [] : typeof t === 'string' ? [['', t]] : Object.entries(t))

/** Developer tools: every text of the app (src/i18n/texts.json) in all its languages, only to look at. */
export function TextsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('texts.title')} className="sm:max-w-5xl">
      {open && <Content onClose={() => onOpenChange(false)} />}
    </SheetDialog>
  )
}

function Content({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState(''), wanted = useDeferredValue(query)
  const keys = useMemo(() => {
    const words = fold(wanted).split(/\s+/).filter(Boolean)
    if (!words.length) return KEYS
    return KEYS.filter((k) => {
      const all = fold([k, ...LOCALES.flatMap((l) => formsOf(TEXTS[k][l]).map(([, t]) => t))].join(' '))
      return words.every((w) => all.includes(w))
    })
  }, [wanted])
  const missing = useMemo(() => KEYS.filter((k) => LOCALES.some((l) => isMissing(k, l))).length, [])
  const cell = 'px-3 py-2 align-top whitespace-pre-wrap [overflow-wrap:anywhere]'
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('texts.title')}
        subtitle={[tr('texts.n', { n: number(keys.length) }), missing ? tr('texts.n-missing', { n: missing }) : ''].filter(Boolean).join(' · ')}
      />
      <div className="relative mx-3 mb-3 shrink-0">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <input className="h-9 w-full rounded-full bg-background pr-3 pl-9 text-sm shadow-xs ring-1 ring-black/5 outline-none dark:ring-white/10" placeholder={tr('common.search')} aria-label={tr('common.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-background text-sm select-text">
        <div role="table" style={{ minWidth: `${LOCALES.length * 12 + 12}rem`, '--columns': `minmax(0,1fr) repeat(${LOCALES.length}, minmax(0,1.4fr))` } as React.CSSProperties}>
          <div role="row" className="sticky top-0 z-10 grid grid-cols-(--columns) border-b bg-background text-xs font-medium text-muted-foreground">
            <span role="columnheader" className={cell}>
              {tr('texts.key')}
            </span>
            {LOCALES.map((l) => (
              <span key={l} role="columnheader" className={cell}>
                {languageLabel(l)} <span className="font-normal opacity-70">{l}</span>
              </span>
            ))}
          </div>
          {keys.map((k) => (
            // rows out of sight cost nothing
            <div key={k} role="row" className="grid grid-cols-(--columns) border-b border-border/60 [contain-intrinsic-size:auto_2.4rem] [content-visibility:auto]">
              <span role="cell" className={cn(cell, 'font-mono text-xs leading-5 text-muted-foreground')}>
                {k}
              </span>
              {LOCALES.map((l) => {
                const forms = formsOf(TEXTS[k][l])
                return (
                  <span key={l} role="cell" lang={l} className={cn(cell, isMissing(k, l) && 'bg-destructive/10 text-destructive')}>
                    {forms.length
                      ? forms.map(([form, t]) => (
                          <span key={form} className="block">
                            {form && <span className="mr-1.5 text-3xs text-muted-foreground">{form}</span>}
                            {t}
                          </span>
                        ))
                      : isMissing(k, l) && tr('texts.missing')}
                  </span>
                )
              })}
            </div>
          ))}
        </div>
        {!keys.length && <Empty icon={Search} title={tr('common.nothing-found')} />}
      </div>
    </div>
  )
}
