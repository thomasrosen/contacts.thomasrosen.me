import { ThingAreas } from '@/components/AreaPicker'
import { TypePicker } from '@/components/TypePicker'
import { FormRow } from '../FormRows'
import { LabelField } from '../LabelField'
import { tr } from '@/i18n'
import { Lightbulb, Merge, Trash } from '@/components/icons'
import { useMemo } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { useWide } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { documentsWith } from '@/model/documents'
import { factsOf } from '@/model/facts'
import { usePhotoCounts } from '@/model/mediaMany'
import { type Counts } from '@/model/mediaFar'
import { hasPicture, isDocument } from '@/model/media'
import { mediaOf, mediaWith, useMediaVersion } from '@/model/mediaStore'
import { spotOn } from '@/model/faceOf'
import { collator, displayName, getThing, liveThings, mergeThings, setVal, softDeleteThing, val, propsOf, propValue } from '@/model/ops'
import { KIND } from '@/model/schema'
import { matching } from '@/model/searchMatch'
import { Hero, titleClass } from '../Columns'
import { Group } from '../Grouped'
import { PriceGroup } from '../money/Prices'
import { PersonPicker } from '../PersonPicker'
import { MediaCrop } from '../photo/MediaView'
import { useThingPhotos } from '../photo/PhotoStrip'
import { UsageFooter } from '../Usage'
import { DocumentsGroup } from '../doc/DocumentsGroup'
import { FactsSection } from './FactsGroup'
import { Chip } from './parts'

/** Things and subjects that facts or texts name or photos show. */
function usedTopics(doc: Y.Doc, counts: Counts = []) {
  const far = new Map(counts.map(([id, n, newest]) => [id, { n, newest }]))
  return liveThings(doc, KIND.topic)
    .map(([id, t]) => {
      const here = mediaWith(doc, id, true), more = far.get(id)
      return { id, t, name: displayName(t), facts: factsOf(doc, id).length, n: more ? more.n + here.filter(isDocument).length : here.length, seen: here.find(hasPicture) ?? (more && mediaOf(more.newest)) }
    })
    .filter((x) => x.facts || x.n || documentsWith(doc, x.id).length)
    .sort((a, b) => b.facts + b.n - a.facts - a.n || collator.compare(a.name, b.name))
}

/** All of them: those with a photo big, the others below. */
export function TopicsView() {
  const { doc, filter, select } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 }), media = useMediaVersion(), counts = usePhotoCounts('on:')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const things = useMemo(() => usedTopics(doc, counts), [doc, version, media, counts])
  const fit = matching(doc, filter.tokens, filter.query)
  const shown = fit ? things.filter((x) => fit.has(x.id)) : things
  const seen = shown.flatMap((x) => (x.seen ? [{ ...x, m: x.seen }] : [])), others = shown.filter((x) => !x.seen)
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div className="h-full overflow-y-auto overscroll-contain" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--row-h, 0px) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-5xl">
          {seen.length > 0 && (
          <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-4 px-3 md:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]">
            {seen.map((x) => (
              <button key={x.id} data-pick={x.id} className="group min-w-0 rounded-2xl text-left [--pick-gap:4px]" onClick={() => select({ kind: 'topic', id: x.id })}>
                <span className="block aspect-square overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 transition group-hover:scale-[1.02] group-active:scale-95 dark:ring-white/10">
                  <MediaCrop m={x.m} shape={spotOn(doc, x.m, x.id)} size={160} className="size-full" />
                </span>
                <span className="mt-1.5 block truncate px-1 text-sm font-medium">{x.name}</span>
                <span className="block truncate px-1 text-xs text-muted-foreground tabular-nums">
                  {[x.facts && tr('topics.n-facts', { n: x.facts }), x.n && tr('common.n-photos-count', { n: x.n })].filter(Boolean).join(' · ')}
                </span>
              </button>
            ))}
          </div>
          )}
          {others.length > 0 && (
            <Group>
              <div className="flex flex-wrap gap-1.5 p-3">
                {others.map((x) => (
                  <Chip key={x.id} id={x.id}>
                    {x.facts > 1 && <span className="text-xs text-muted-foreground tabular-nums">{x.facts}</span>}
                  </Chip>
                ))}
              </div>
            </Group>
          )}
          {!shown.length && <p className="px-6 py-10 text-center text-sm text-muted-foreground">{things.length ? tr('common.nothing-found') : tr('topics.empty')}</p>}
        </div>
      </div>
    </div>
  )
}

const row = 'flex min-h-11 items-center gap-3 px-3 py-2 text-sm'

/** One thing: its photos, what it is, the facts about it. */
export function TopicPage({ id }: { id: string }) {
  const { doc, user, select } = useApp(), wide = useWide()
  useDocVersion(doc, { throttleMs: 150 })
  useMediaVersion()
  const t = getThing(doc, id)!
  const photos = mediaWith(doc, id)
  const name = val(t, 'label'), other = propsOf(t, 'label').map(([, p]) => propValue(p)).filter((n) => n.trim() && n !== name)
  const cover = photos.find(hasPicture), face = 112, openPhotos = useThingPhotos(id)
  const used = new Set(usedTopics(doc).map((x) => x.id))
  return (
    <div className="pb-8">
      <Hero
        face={face}
        around={{ id, shown: cover?.id, square: true }}
        picture={
          cover ? (
            <button className="rounded-3xl transition hover:scale-105 active:scale-95" data-media={cover.id} title={tr('common.photo-open')} onClick={(e) => openPhotos(cover.id, e.currentTarget)}>
              <MediaCrop m={cover} shape={spotOn(doc, cover, id)} size={wide ? 320 : 224} className="size-28 rounded-3xl shadow-sm" />
            </button>
          ) : (
            <span className="flex size-28 items-center justify-center rounded-3xl bg-background text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10"><Lightbulb className="size-12" /></span>
          )
        }
      >
        <h2 className={titleClass}>{displayName(t)}<ThingAreas thing={t} className="ml-2" /></h2>
        <TypePicker thing={t} quiet className="text-sm text-muted-foreground" />
      </Hero>
      <Group>
        <FormRow label={tr('common.name')} top>
          <LabelField required label={tr('common.name')} value={name} onChange={(v) => setVal(doc, user, t, 'label', v)} inputClassName="font-medium" />
        </FormRow>
        {other.length > 0 && (
          <div className={row}>
            <span className="w-20 shrink-0 text-muted-foreground">{tr('topics.also')}</span>
            <span className="min-w-0 flex-1">{other.join(', ')}</span>
          </div>
        )}
      </Group>
      <PriceGroup id={id} />
      <FactsSection on={[id]} />
      <DocumentsGroup id={id} />
      <Group>
        <PersonPicker
          label={tr('topics.merge')}
          kinds={[KIND.topic]}
          exclude={liveThings(doc, KIND.topic).flatMap(([x]) => (x === id || !used.has(x) ? [x] : []))}
          triggerClass={cn(row, 'w-full text-left hover:bg-muted/50')}
          trigger={<><Merge className="size-4 text-muted-foreground" /> {tr('topics.merge')}</>}
          onPick={(x) => select({ kind: 'topic', id: mergeThings(doc, user, [id, x]) })}
        />
        <button className={cn(row, 'w-full text-left text-destructive hover:bg-muted/50')} onClick={() => softDeleteThing(doc, user, id)}>
          <Trash className="size-4" /> {tr('common.delete')}
        </button>
      </Group>
      <UsageFooter id={id} />
    </div>
  )
}
