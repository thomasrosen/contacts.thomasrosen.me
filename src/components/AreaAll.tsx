import { useEffect, useState } from 'react'
import { ArrowRight, Check, ChevronRight, Plus, Share, Trash } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr, type Key } from '@/i18n'
import { areaName } from '@/model/areaNames'
import { ALL_WAYS, entriesIn, everything, filesToGo, refusesAll, targetsOf, whoSees, type AllWay } from '@/model/areas/all'
import { areasToPick } from '@/model/areas/content'
import { areaInfo } from '@/model/areas/list'
import { MAIN } from '@/model/areas/scope'
import type { Media } from '@/model/media'
import { allMedia, bringMedia, fileAreas, patchMedia } from '@/model/mediaStore'
import { displayName, getThing } from '@/model/ops'
import { AreaLine } from './AreaLine'
import { Group } from './Grouped'
import { ListRow, RowText } from './ListRow'
import { Notice } from './Notice'

/*
 * What can be done with everything in an area at once (src/model/areas/all.ts): another area gets access to
 * it, it moves there, or the area is deleted and everything moves there first.
 */

const SAYS = {
  share: { icon: Share, title: 'areas.all-share', about: 'areas.all-share-about', button: 'areas.all-share-button', done: 'areas.all-share-done' },
  move: { icon: ArrowRight, title: 'areas.all-move', about: 'areas.all-move-about', button: 'areas.all-move-button', done: 'areas.all-move-done' },
  delete: { icon: Trash, title: 'areas.delete', about: 'areas.delete-about', button: 'areas.delete', done: 'areas.delete-done' },
} satisfies Record<AllWay, { icon: unknown; title: Key; about: Key; button: Key; done: Key }>
export const allTitle = (way: AllWay) => tr(SAYS[way].title)

/** The lines for it, at the end of an area. One that is not possible in this area says why; for whoever may not, it is not there. */
export function AreaAllRows({ id, onOpen }: { id: string; onOpen: (way: AllWay) => void }) {
  const { doc } = useApp(), ways = ALL_WAYS.map((way) => [way, refusesAll(doc, way, id)] as const).filter(([, no]) => no !== 'right')
  if (!ways.some(([, no]) => !no)) return null
  return (
    <Group title={tr('areas.all')}>
      {ways.map(([way, no]) => {
        const Icon = SAYS[way].icon
        return (
          <ListRow key={way} top disabled={!!no} onClick={() => onOpen(way)} className={no ? 'text-muted-foreground hover:bg-transparent' : way === 'delete' ? 'text-destructive' : undefined}>
            <Icon className="mt-0.5 size-5 shrink-0" />
            <RowText wrap title={allTitle(way)} sub={<span className="whitespace-normal">{tr(no ? 'areas.delete-stays' : SAYS[way].about)}</span>} />
            {!no && <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
          </ListRow>
        )
      })}
    </Group>
  )
}

/** Where to, and what that means: what goes along, who sees it then and who no longer does. `onDone` gets what to say. */
export function AreaAll({ id, way, onNew, onDone }: { id: string; way: AllWay; onNew: () => void; onDone: (said: string) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const pick = areasToPick(doc, fileAreas()).map((a) => a.id), targets = targetsOf(doc, id).filter((a) => pick.includes(a)), [picked, setPicked] = useState<string>(), [files, setFiles] = useState<Media[]>(), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false)
  // the only one there is needs no choice
  const to = picked && targets.includes(picked) ? picked : targets.length === 1 ? targets[0] : undefined
  useEffect(() => {
    let on = true
    allMedia().then((all) => on && setFiles(all), () => on && setFailed(true))
    return () => void (on = false)
  }, [])
  const things = entriesIn(doc, id).length, n = to && files ? filesToGo(doc, files, way, id, to).filter(([m]) => !m.deletedAt).length : 0
  const names = (people: string[]) => people.map((p) => displayName(getThing(doc, p))).join(', ')
  const sees = to ? whoSees(doc, way, id, to) : { more: [], less: [] }, name = (a: string) => areaName(doc, areaInfo(doc, a), user)
  const run = async () => {
    if (!to) return
    setBusy(true)
    setFailed(false)
    const said = tr(SAYS[way].done, { from: name(id), to: name(to) })
    try {
      // as it is now, not as it was when the page opened
      const all = await allMedia()
      await bringMedia(filesToGo(doc, all, way, id, to).map(([m]) => m.id))
      await everything(doc, user, way, id, to, all, patchMedia)
      onDone(said)
    } catch (err) {
      console.error(err)
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <>
      <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr(SAYS[way].about)}</p>
      <Group title={tr('areas.all-to')}>
        {targets.map((a) => (
          <ListRow key={a} role="radio" aria-checked={a === to} onClick={() => setPicked(a)} className="py-2.5 text-sm">
            <AreaLine area={areaInfo(doc, a)} />
            <Check className={a === to ? 'size-4 shrink-0 text-primary' : 'invisible size-4 shrink-0'} />
          </ListRow>
        ))}
        <ListRow onClick={onNew} className="py-2.5 text-primary">
          <Plus className="size-5 shrink-0" />
          <RowText title={tr('areas.add')} />
        </ListRow>
      </Group>
      {to && (
        <div className="mx-6 mb-4 grid gap-1.5 text-sm text-muted-foreground">
          <p>{tr('areas.all-what', { things, files: n })}</p>
          {sees.more.length > 0 && <p>{tr('areas.all-more', { names: names(sees.more) })}</p>}
          {sees.less.length > 0 && <p>{tr('areas.all-less', { names: names(sees.less) })}</p>}
        </div>
      )}
      {id === MAIN && way === 'move' && <Notice className="mx-3 mb-4">{tr('areas.all-iphone')}</Notice>}
      {failed && <p role="alert" className="mx-6 mb-4 text-sm text-destructive">{tr('areas.all-failed')}</p>}
      <div className="mx-3 mb-4 grid">
        <Button variant={way === 'delete' ? 'destructive' : 'default'} disabled={!to || !files || busy} onClick={() => void run()}>
          {tr(busy ? 'areas.all-busy' : SAYS[way].button)}
        </Button>
      </div>
    </>
  )
}
