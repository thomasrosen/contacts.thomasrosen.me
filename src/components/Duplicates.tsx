import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { number, tr } from '@/i18n'
import { ChevronRight, Merge, Undo, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { duplicates, keepApart, SURE_PAIR, type Duplicate } from '@/model/duplicates'
import { fieldsFor } from '@/model/fields'
import { displayName, getThing, kindOf, mergeThings, propsOf, propValue } from '@/model/ops'
import { wordText } from '@/model/words'
import { CleanupEntry, cleanupTile } from './CleanupParts'
import { Empty } from './Empty'
import { ListRow, RowText } from './ListRow'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))
export const openDuplicates = () => useOpen.setState({ open: true })

const NONE: ReturnType<typeof duplicates> = { found: [], apart: [] }
/** Looked for a moment after the last change, never in the way of anything. */
function useDuplicates(on = true) {
  const { doc } = useApp(), version = useDocVersion(doc, { debounceMs: 1500, enabled: on }), [all, setAll] = useState(NONE)
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setAll(duplicates(doc)), 300)
    return () => clearTimeout(timer)
  }, [doc, version, on])
  return [all, () => setAll(duplicates(doc))] as const
}

/** On top of the contacts, only while there are any. */
export function useDuplicateCount(on: boolean) {
  const [{ found }] = useDuplicates(on)
  return on ? found.length : 0
}
export const DuplicatesRow = ({ n }: { n: number }) => (
  <ListRow className="mx-1.5 h-[54px] w-[calc(100%-0.75rem)] rounded-lg px-2" onClick={openDuplicates}>
    <span className="flex size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Merge className="size-5" />
    </span>
    <RowText title={tr('duplicates.n-found', { n: number(n) })} sub={tr('duplicates.look')} />
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
  </ListRow>
)

const percent = (score: number) => Math.round(score * 100)

/** What stands in each of them, so that one can see whether it is the same. */
function Details({ id, others }: { id: string; others: string[] }) {
  const { doc } = useApp(), kind = kindOf(getThing(doc, id))
  const said = (x: string) => propsOf(getThing(doc, x)).flatMap(([pid, p]) => (propValue(p).trim() ? [{ pid, key: `${p.get('key')} ${propValue(p).trim().toLowerCase()}`, title: p.get('label') ? wordText(doc, String(p.get('label'))) : (fieldsFor(kind)[p.get('key') as string]?.label ?? ''), value: propValue(p).trim() }] : []))
  const there = new Set(others.flatMap(said).map((x) => x.key)), all = said(id).filter((x) => !/^(givenName|familyName|name|geo|place|org) /.test(x.key))
  return (
    <dl className="grid gap-1 pl-[42px] text-xs">
      {all.map((x) => (
        <div key={x.pid} className="flex min-w-0 gap-2">
          <dt className="w-24 shrink-0 truncate text-muted-foreground">{x.title}</dt>
          <dd className={cn('min-w-0 wrap-anywhere', there.has(x.key) && 'text-green-700 dark:text-green-400')}>{x.value}</dd>
        </div>
      ))}
      {!all.length && <span className="text-muted-foreground">{tr('duplicates.empty')}</span>}
    </dl>
  )
}

/** Entries that are probably one: how sure that is and why, and what to do about it. Which button stands out depends on how sure it is. */
export function DuplicateRow({ d, onDone }: { d: Duplicate; onDone: () => void }) {
  const { doc, user } = useApp(), [checking, setChecking] = useState(false), [left, setLeft] = useState<string[]>([])
  const sure = d.score >= SURE_PAIR, ids = d.ids.filter((x) => !left.includes(x))
  const act = (f: () => void) => (f(), onDone())
  return (
    <div className={cleanupTile}>
      {d.ids.map((id) => (
        <div key={id} className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <CleanupEntry id={id} />
            {checking && d.ids.length > 2 && <Checkbox aria-label={displayName(getThing(doc, id))} checked={ids.includes(id)} onCheckedChange={(on) => setLeft(on ? left.filter((x) => x !== id) : [...left, id])} />}
          </div>
          {checking && <Details id={id} others={d.ids.filter((x) => x !== id)} />}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={cn('rounded-full px-2 py-0.5 font-medium tabular-nums', sure ? 'bg-green-500/15 text-green-700 dark:text-green-400' : 'bg-orange-500/15 text-orange-700 dark:text-orange-400')}>{tr('duplicates.percent', { x: percent(d.score) })}</span>
        {d.reasons.map((r) => (
          <span key={r.what} title={r.values.join(' · ')} className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
            {r.what} {r.same === 1 ? tr('duplicates.same') : r.same > 0 ? tr('duplicates.alike') : tr('duplicates.different')}
          </span>
        ))}
      </div>
      {checking && ids.length > 1 && <p className="text-xs text-muted-foreground">{tr('duplicates.merge-about', { x: displayName(getThing(doc, ids[0])) })}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => act(() => keepApart(doc, d.ids))}>
          {tr('duplicates.not')}
        </Button>
        {!checking && (
          <Button size="sm" variant={sure ? 'secondary' : 'default'} onClick={() => setChecking(true)}>
            {tr('duplicates.check')}
          </Button>
        )}
        <Button size="sm" variant={sure || checking ? 'default' : 'secondary'} disabled={ids.length < 2} onClick={() => act(() => mergeThings(doc, user, ids))}>
          <Merge /> {tr('common.merge')}
        </Button>
      </div>
    </div>
  )
}

/** What is there more than once, the surest first. */
export function DuplicatesDialog() {
  const { open } = useOpen(), close = () => useOpen.setState({ open: false })
  return (
    <SheetDialog open={open} onOpenChange={(o) => useOpen.setState({ open: o })} label={tr('duplicates.title')}>
      {open && <DuplicateList onClose={close} />}
    </SheetDialog>
  )
}

const SHOWN = 50
function DuplicateList({ onClose }: { onClose: () => void }) {
  const { doc, user } = useApp(), [{ found, apart }, again] = useDuplicates(), [asking, setAsking] = useState(false), [showApart, setShowApart] = useState(false), [most, setMost] = useState(SHOWN)
  const sure = found.filter((d) => d.score >= SURE_PAIR)
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('duplicates.title')}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
        {sure.length > 1 && (
          <Button variant="secondary" onClick={() => setAsking(true)}>
            <Merge /> {tr('duplicates.merge-sure', { n: number(sure.length) })}
          </Button>
        )}
        {found.slice(0, most).map((d) => (
          <DuplicateRow key={d.ids.join()} d={d} onDone={again} />
        ))}
        {found.length > most && (
          <Button variant="secondary" onClick={() => setMost(most + SHOWN)}>
            {tr('common.show-more')}
          </Button>
        )}
        {!found.length && <Empty icon={Merge} title={tr('duplicates.none')} />}
        {apart.length > 0 && (
          <button className="px-1 text-left text-xs text-muted-foreground underline" aria-expanded={showApart} onClick={() => setShowApart(!showApart)}>
            {tr('duplicates.n-apart', { n: number(apart.length) })}
          </button>
        )}
        {showApart &&
          apart.map((d) => (
            <div key={d.ids.join()} className={cleanupTile}>
              {d.ids.map((id) => (
                <CleanupEntry key={id} id={id} />
              ))}
              <Button size="sm" variant="ghost" className="justify-self-end" onClick={() => (keepApart(doc, d.ids, false), again())}>
                <Undo /> {tr('duplicates.undo')}
              </Button>
            </div>
          ))}
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr('duplicates.merge-sure-title')}</DialogTitle>
            <DialogDescription>{tr('duplicates.merge-sure-about', { x: percent(SURE_PAIR) })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {tr('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                for (const d of sure) mergeThings(doc, user, d.ids)
                setAsking(false)
                again()
              }}
            >
              {tr('duplicates.merge-sure', { n: number(sure.length) })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
