import { useState } from 'react'
import type * as Y from 'yjs'
import { Check, Sparkles } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { mayWrite } from '@/model/areas/rights'
import { areaOfEntry } from '@/model/areas/route'
import { autoProps, checked, isAuto } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'

/** Says that the app entered something by itself. Goes away once somebody says it is right, or changes it. `word`: beside the sign, where there is room. */
export function AutoMark({ about, word, onRight, className }: { about: string; word?: string; /** without: whoever looks may not change it */ onRight?: () => void; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn('inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-violet-500/12 px-1.5 text-2xs font-medium text-violet-700 dark:text-violet-300', className)} title={word ?? tr('autoMark.title')} aria-label={word ?? tr('autoMark.title')} onClick={(e) => e.stopPropagation()}>
        <Sparkles className="size-3" />
        {word}
      </PopoverTrigger>
      <PopoverContent className="w-72 gap-3 p-3 text-sm" align="end">
        <p>{about}</p>
        {onRight && (
          <Button variant="secondary" className="rounded-full" onClick={() => (onRight(), setOpen(false))}>
            <Check /> {tr('common.correct')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}

const mine = (doc: Y.Doc, p: YProp) => {
  const area = areaOfEntry(p)
  return !area || mayWrite(doc, area)
}
/** At a field nobody entered. */
export function AutoField({ prop }: { prop: YProp | undefined }) {
  const { doc, user } = useApp()
  if (!prop || !isAuto(prop)) return null
  return <AutoMark about={tr('autoMark.field')} onRight={mine(doc, prop) ? () => checked(doc, user, [prop]) : undefined} />
}

/** Beside the kind of an organisation nobody created. */
export function AutoOrg({ thing }: { thing: YThing }) {
  const { doc, user } = useApp(), props = autoProps(thing), own = props.filter((p) => mine(doc, p))
  if (!props.some((p) => p.get('key') === 'name')) return null
  return <AutoMark word={tr('autoMark.org')} about={tr('autoMark.org-about')} onRight={own.length ? () => checked(doc, user, own) : undefined} />
}
