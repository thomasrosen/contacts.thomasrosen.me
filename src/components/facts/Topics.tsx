import { GitMerge, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { useWide } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { factsOf, STANCE_GROUPS, type Fact } from '@/model/facts'
import { hasPicture } from '@/model/media'
import { mediaWith, useMediaVersion } from '@/model/mediaStore'
import { spotOn } from '@/model/faceOf'
import { collator, displayName, getThing, liveThings, mergeThings, setVal, softDeleteThing, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { fold } from '@/model/text'
import { topicNames } from '@/model/topics'
import { titleClass } from '../Columns'
import { Group } from '../Grouped'
import { PersonPicker } from '../PersonPicker'
import { MediaCrop } from '../photo/MediaView'
import { useTyped } from '../photo/PhotoPanel'
import { PhotoStrip } from '../photo/PhotoStrip'
import { UsageFooter } from '../Usage'
import { FactInput } from './FactInput'
import { Chip, FactRow, useNewFact } from './parts'

/** Things and subjects that facts name or photos show. */
const usedTopics = (doc: Y.Doc) =>
  liveThings(doc, KIND.topic)
    .map(([id, t]) => ({ id, t, name: displayName(t), facts: factsOf(doc, id).length, photos: mediaWith(doc, id) }))
    .filter((x) => x.facts || x.photos.length)
    .sort((a, b) => b.facts + b.photos.length - a.facts - a.photos.length || collator.compare(a.name, b.name))

/** All of them: those with a photo big, the others below. */
export function TopicsView() {
  const { doc, filter, select } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 }), media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const things = useMemo(() => usedTopics(doc), [doc, version, media])
  const words = fold([filter.query, ...filter.tokens.flatMap((t) => (t.k === 'text' ? [t.id] : []))].join(' ')).split(/\s+/).filter(Boolean)
  const shown = things.filter((x) => words.every((w) => fold(topicNames(x.t).join(' ')).includes(w)))
  const seen = shown.flatMap((x) => ((m) => (m ? [{ ...x, m }] : []))(x.photos.find(hasPicture))), others = shown.filter((x) => !x.photos.some(hasPicture))
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div className="h-full overflow-y-auto overscroll-contain" style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-5xl">
          {seen.length > 0 && (
          <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-4 px-3 md:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]">
            {seen.map((x) => (
              <button key={x.id} className="group min-w-0 text-left" onClick={() => select({ kind: 'topic', id: x.id })}>
                <span className="block aspect-square overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 transition group-hover:scale-[1.02] group-active:scale-95 dark:ring-white/10">
                  <MediaCrop m={x.m} shape={spotOn(doc, x.m, x.id)} size={160} className="size-full" />
                </span>
                <span className="mt-1.5 block truncate px-1 text-sm font-medium">{x.name}</span>
                <span className="block truncate px-1 text-xs text-muted-foreground tabular-nums">
                  {[x.facts && `${x.facts} ${x.facts === 1 ? 'Fakt' : 'Fakten'}`, x.photos.length && `${x.photos.length} ${x.photos.length === 1 ? 'Foto' : 'Fotos'}`].filter(Boolean).join(' · ')}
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
          {!shown.length && <p className="px-6 py-10 text-center text-sm text-muted-foreground">{things.length ? 'Nichts gefunden' : 'Noch keine Dinge und Themen'}</p>}
        </div>
      </div>
    </div>
  )
}

const row = 'flex min-h-11 items-center gap-3 px-3 py-2 text-sm'

/** One thing: its photos, what it is, who thinks what of it. */
export function TopicPage({ id }: { id: string }) {
  const { doc, user, select } = useApp(), wide = useWide()
  const add = useNewFact()
  useDocVersion(doc, { throttleMs: 150 })
  useMediaVersion()
  const t = getThing(doc, id)!
  const facts = factsOf(doc, id), photos = mediaWith(doc, id)
  const [name, setName] = useTyped(val(t, 'label'), (v) => v.trim() && setVal(doc, user, t, 'label', v))
  const other = topicNames(t).filter((n) => n !== val(t, 'label'))
  const stanceIn = (f: Fact) => f.mentions.find((m) => m.id === id)?.stance || f.stance
  const cover = photos.find(hasPicture)
  const used = new Set(usedTopics(doc).map((x) => x.id))
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-3 px-4 pt-4 pb-5 text-center">
        {cover && <MediaCrop m={cover} shape={spotOn(doc, cover, id)} size={wide ? 320 : 224} className="size-28 rounded-3xl shadow-sm" />}
        <h2 className={titleClass}>{displayName(t)}</h2>
        {photos.length > 1 && <PhotoStrip id={id} />}
      </div>
      <Group>
        <label className={cn(row, 'cursor-text')}>
          <span className="w-20 shrink-0 text-muted-foreground">Name</span>
          <input className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none md:text-sm" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {other.length > 0 && (
          <div className={row}>
            <span className="w-20 shrink-0 text-muted-foreground">Auch</span>
            <span className="min-w-0 flex-1">{other.join(', ')}</span>
          </div>
        )}
      </Group>
      {STANCE_GROUPS.map(({ key, label }) => {
        const who = [...new Set(facts.filter((f) => stanceIn(f) === key).flatMap((f) => f.about))].filter((x) => x !== id)
        return (
          who.length > 0 && (
            <Group key={key} title={label}>
              <div className="flex flex-wrap gap-1.5 p-3">
                {who.map((w) => <Chip key={w} id={w} />)}
              </div>
            </Group>
          )
        )
      })}
      <Group title="Fakten">
        <FactInput placeholder="Fakt hinzufügen" onSubmit={(d) => add({ ...d, on: [id] })} />
        {facts.map((f) => <FactRow key={f.id} fact={f} on={id} />)}
      </Group>
      <Group>
        <PersonPicker
          label="Zusammenlegen"
          kinds={[KIND.topic]}
          exclude={liveThings(doc, KIND.topic).flatMap(([x]) => (x === id || !used.has(x) ? [x] : []))}
          triggerClass={cn(row, 'w-full text-left hover:bg-muted/50')}
          trigger={<><GitMerge className="size-4 text-muted-foreground" /> Zusammenlegen</>}
          onPick={(x) => select({ kind: 'topic', id: mergeThings(doc, user, [id, x]) })}
        />
        <button className={cn(row, 'w-full text-left text-destructive hover:bg-muted/50')} onClick={() => softDeleteThing(doc, user, id)}>
          <Trash2 className="size-4" /> Löschen
        </button>
      </Group>
      <UsageFooter id={id} />
    </div>
  )
}
