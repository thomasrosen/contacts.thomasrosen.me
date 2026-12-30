import { LabelField } from './LabelField'
import { tr } from '@/i18n'
import { Plus, Trash, X } from '@/components/icons'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useOrder } from '@/hooks/useOrder'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { createGeneration, namedGenerations, parseYear, type NamedGeneration } from '@/model/generations'
import { getThing, setVal, softDeleteThing } from '@/model/ops'
import { cardClass, inputClass } from './FormRows'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/** A field that is saved when it is left (or with Enter). */
function Field({ value, onSave, className, ...props }: { value: string; onSave: (v: string) => void } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'onBlur'>) {
  const [text, setText] = useState(value)
  const [known, setKnown] = useState(value)
  if (known !== value) {
    setKnown(value)
    setText(value)
  }
  return <input className={cn(inputClass, className)} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text.trim() !== value && onSave(text.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} {...props} />
}

function Row({ g, fresh }: { g: NamedGeneration; fresh: boolean }) {
  const { doc, user } = useApp()
  const [bad, setBad] = useState('')
  const save = (key: string) => (v: string) => {
    if (key !== 'label' && v && !parseYear(v)) return setBad(tr('generations.four-digits'))
    setBad('')
    setVal(doc, user, getThing(doc, g.id)!, key, v)
  }
  const hint = bad || (g.from && g.to && g.from > g.to ? tr('generations.from-after-to') : '')
  const year = { inputMode: 'numeric', maxLength: 4, className: 'w-17 shrink-0 text-center tabular-nums sm:w-20' } as const
  return (
    <div className={cn(cardClass, 'p-2')}>
      <div className="flex items-start gap-1.5 [&>button]:mt-1">
        <LabelField label={tr('common.name')} placeholder={tr('common.name')} autoFocus={fresh} value={g.name} onChange={save('label')} />
        <Field aria-label={tr('common.from')} placeholder={tr('common.from')} value={String(g.from ?? '')} onSave={save('fromYear')} {...year} />
        <Field aria-label={tr('common.to')} placeholder={tr('common.to')} value={String(g.to ?? '')} onSave={save('toYear')} {...year} />
        <Button variant="ghost" size="icon-sm" title={tr('generations.delete')} onClick={() => softDeleteThing(doc, user, g.id)}>
          <Trash />
        </Button>
      </div>
      {hint && <p className="px-1 pt-1.5 text-xs text-destructive">{hint}</p>}
    </div>
  )
}

/** Settings → "Generationen verwalten": names for years of birth, shown in the family tree and the statistics. */
export function GenerationsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [fresh, setFresh] = useState('')
  useDocVersion(doc, { enabled: open })
  // newest first, in the order from when the dialog opened, so nothing jumps away while it is changed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [order] = useOrder(useMemo(() => (open ? namedGenerations(doc).map((g) => g.id).reverse() : []), [open]))
  const at = (g: NamedGeneration) => order.indexOf(g.id)
  const shown = open ? [...namedGenerations(doc)].sort((a, b) => at(a) - at(b)) : []
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('common.generations')}>
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('common.generations')}
          help="family"
          subtitle={tr('generations.by-birth-year')}
          right={
            <RoundButton green title={tr('generations.new')} onClick={() => setFresh(createGeneration(doc, user))}>
              <Plus className="size-5" bold />
            </RoundButton>
          }
        />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          <p className="px-3 text-xs text-muted-foreground">{tr('generations.about')}</p>
          {shown.map((g) => (
            <Row key={g.id} g={g} fresh={fresh === g.id} />
          ))}
          {!shown.length && <p className="px-3 text-sm text-muted-foreground">{tr('generations.empty')}</p>}
        </div>
      </div>
    </SheetDialog>
  )
}
