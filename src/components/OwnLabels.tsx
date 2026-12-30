import { useMemo } from 'react'
import { Tags, X } from '@/components/icons'
import { useApp } from '@/context'
import { useOrder } from '@/hooks/useOrder'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { ownLabels, renameOwnLabel } from '@/model/ownLabels'
import { Empty } from './Empty'
import { cardClass } from './FormRows'
import { LabelField } from './LabelField'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

const labelKey = (s: string) => s.toLowerCase()

/** Settings → "Bezeichnungen": the labels people typed themselves, to rename and translate them everywhere at once. */
export function OwnLabelsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { enabled: open })
  // the order from when the dialog opened, so nothing jumps away while it is renamed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [order, setOrder] = useOrder(useMemo(() => (open ? ownLabels(doc).map((l) => labelKey(l.name)) : []), [open]))
  const at = (name: string) => order.indexOf(labelKey(name))
  const labels = open ? [...ownLabels(doc)].sort((a, b) => at(a.name) - at(b.name)) : []
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('ownLabels.title')}>
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('ownLabels.title')}
          help="labels"
          subtitle={tr('ownLabels.subtitle')}
        />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          {labels.map((l) => (
            <div key={at(l.name)} className={cardClass}>
              <div className="flex items-start gap-3 p-2">
                <LabelField
                  required
                  label={tr('common.name')}
                  value={l.name}
                  onChange={(to) => {
                    renameOwnLabel(doc, user, l, to)
                    setOrder((o) => o.map((k) => (k === labelKey(l.name) ? labelKey(to) : k)))
                  }}
                />
                <span className="flex h-9 shrink-0 items-center pr-1 text-xs text-muted-foreground tabular-nums">{tr('ownLabels.n-uses', { n: l.uses.length })}</span>
              </div>
            </div>
          ))}
          {!labels.length && <Empty icon={Tags} title={tr('ownLabels.empty')} />}
        </div>
      </div>
    </SheetDialog>
  )
}
