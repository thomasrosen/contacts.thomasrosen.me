import { useState } from 'react'
import { number, tr } from '@/i18n'
import { ChevronRight, Merge } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { keepApart, SURE_PAIR, type Duplicate } from '@/model/duplicates'
import { fieldsFor } from '@/model/fields'
import { displayName, getThing, kindOf, mergeThings, propsOf, propValue } from '@/model/ops'
import { wordText } from '@/model/words'
import { CleanupEntry } from './CleanupParts'
import { openInbox } from './Inbox'
import { ListRow, RowText } from './ListRow'

/** On top of the contacts, only while there are any. */
export const DuplicatesRow = ({ n }: { n: number }) => (
  <ListRow className="mx-1.5 h-[54px] w-[calc(100%-0.75rem)] rounded-lg px-2" onClick={openInbox}>
    <span className="flex size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Merge className="size-5" />
    </span>
    <RowText title={tr('duplicates.n-found', { n: number(n) })} sub={tr('duplicates.look')} />
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
  </ListRow>
)

export const percent = (score: number) => Math.round(score * 100)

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
export function DuplicateRow({ d, onDone }: { d: Duplicate; onDone: (how: 'done' | 'skipped') => void }) {
  const { doc, user } = useApp(), [checking, setChecking] = useState(false), [left, setLeft] = useState<string[]>([])
  const sure = d.score >= SURE_PAIR, ids = d.ids.filter((x) => !left.includes(x))
  const act = (f: () => void, how: 'done' | 'skipped') => (f(), onDone(how))
  return (
    <>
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
        <Button size="sm" variant="ghost" onClick={() => act(() => keepApart(doc, d.ids), 'skipped')}>
          {tr('duplicates.not')}
        </Button>
        {!checking && (
          <Button size="sm" variant={sure ? 'secondary' : 'default'} onClick={() => setChecking(true)}>
            {tr('duplicates.check')}
          </Button>
        )}
        <Button size="sm" variant={sure || checking ? 'default' : 'secondary'} disabled={ids.length < 2} onClick={() => act(() => mergeThings(doc, user, ids), 'done')}>
          <Merge /> {tr('common.merge')}
        </Button>
      </div>
    </>
  )
}
