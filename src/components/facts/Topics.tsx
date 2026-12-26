import { GitMerge, Lightbulb, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { useWide } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { factsOf, STANCE_GROUPS, type Fact } from '@/model/facts'
import { hasPicture, type Media } from '@/model/media'
import { mediaWith, useMediaVersion } from '@/model/mediaStore'
import { spotOn } from '@/model/faceOf'
import { collator, displayName, getThing, liveThings, mergeThings, propsOf, removeProp, setVal, softDeleteThing, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { fold } from '@/model/text'
import { broaderOf, isObject, setObject, topicFor, topicNames } from '@/model/topics'
import { titleClass } from '../Columns'
import { Group } from '../Grouped'
import { PersonPicker } from '../PersonPicker'
import { MediaCrop } from '../photo/MediaView'
import { useTyped } from '../photo/PhotoPanel'
import { PhotoStrip } from '../photo/PhotoStrip'
import { UsageFooter } from '../Usage'
import { FactInput } from './FactInput'
import { Chip, FactRow, useNewFact } from './parts'

/** Its first picture, cut to it. */
function Cover({ id, m, size, className }: { id: string; m?: Media; size: number; className?: string }) {
  const { doc } = useApp()
  if (m) return <MediaCrop m={m} shape={spotOn(doc, m, id)} size={size} className={className} />
  return (
    <span className={cn('flex items-center justify-center bg-foreground/5 text-muted-foreground', className)}>
      <Lightbulb className="size-1/3" strokeWidth={1.5} />
    </span>
  )
}

/** Every thing that facts name or photos show: objects with a picture, everything else below. */
export function TopicsView() {
  const { doc, filter, select } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 }), media = useMediaVersion()
  const things = useMemo(
    () => {
      const all = liveThings(doc, KIND.topic), kinds = new Set(all.map(([, t]) => broaderOf(doc, t)))
      return all
        .map(([id, t]) => ({ id, t, name: displayName(t), object: isObject(t), facts: factsOf(doc, id).length, photos: mediaWith(doc, id) }))
        .filter((x) => x.facts || x.photos.length || kinds.has(x.id))
        .sort((a, b) => b.facts + b.photos.length - a.facts - a.photos.length || collator.compare(a.name, b.name))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, version, media],
  )
  const words = fold([filter.query, ...filter.tokens.flatMap((t) => (t.k === 'text' ? [t.id] : []))].join(' ')).split(/\s+/).filter(Boolean)
  const shown = things.filter((x) => words.every((w) => fold([...topicNames(x.t), displayName(getThing(doc, broaderOf(doc, x.t)))].join(' ')).includes(w)))
  const objects = shown.filter((x) => x.object), others = shown.filter((x) => !x.object)
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div className="h-full overflow-y-auto overscroll-contain" style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-5xl">
          <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-4 px-3 md:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]">
            {objects.map((x) => (
              <button key={x.id} className="group min-w-0 text-left" onClick={() => select({ kind: 'topic', id: x.id })}>
                <span className="block aspect-square overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 transition group-hover:scale-[1.02] group-active:scale-95 dark:ring-white/10">
                  <Cover id={x.id} m={x.photos.find(hasPicture)} size={160} className="size-full" />
                </span>
                <span className="mt-1.5 block truncate px-1 text-sm font-medium">{x.name}</span>
                <span className="block truncate px-1 text-xs text-muted-foreground tabular-nums">
                  {[x.facts && `${x.facts} ${x.facts === 1 ? 'Fakt' : 'Fakten'}`, x.photos.length && `${x.photos.length} ${x.photos.length === 1 ? 'Foto' : 'Fotos'}`].filter(Boolean).join(' · ')}
                </span>
              </button>
            ))}
          </div>
          {others.length > 0 && (
            <Group title="Themen">
              <div className="flex flex-wrap gap-1.5 p-3">
                {others.map((x) => (
                  <Chip key={x.id} id={x.id}>
                    {x.facts > 1 && <span className="text-xs text-muted-foreground tabular-nums">{x.facts}</span>}
                  </Chip>
                ))}
              </div>
            </Group>
          )}
          {!shown.length && <p className="px-6 py-10 text-center text-sm text-muted-foreground">{things.length ? 'Nichts gefunden' : 'Noch keine Dinge'}</p>}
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
  const broader = broaderOf(doc, t)
  const narrower = liveThings(doc, KIND.topic).filter(([x, y]) => x !== id && broaderOf(doc, y) === id).map(([x]) => x)
  const other = topicNames(t).filter((n) => n !== val(t, 'label'))
  const stanceIn = (f: Fact) => f.mentions.find((m) => m.id === id)?.stance || f.stance
  const cover = photos.find(hasPicture)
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
        <div className={row}>
          <span className="w-20 shrink-0 text-muted-foreground">Art</span>
          <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {broader && <Chip id={broader} />}
            <PersonPicker
              label="Art"
              kinds={[KIND.topic]}
              exclude={[id, broader, ...narrower]}
              triggerClass="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground hover:bg-muted-foreground/20"
              trigger={broader ? 'Ändern' : 'Auswählen'}
              onPick={(x) => setVal(doc, user, t, 'broader', x)}
              onCreate={(n) => setVal(doc, user, t, 'broader', topicFor(doc, user, n))}
              action={broader ? { label: 'Keine Art', icon: <Trash2 />, run: () => propsOf(t, 'broader').forEach(([p]) => removeProp(doc, user, t, p)) } : undefined}
            />
          </div>
        </div>
        <label className={cn(row, 'justify-between')}>
          Gegenstand
          <Switch checked={isObject(t)} onCheckedChange={(on) => setObject(doc, user, id, on)} />
        </label>
      </Group>
      {narrower.length > 0 && (
        <Group title="Davon">
          <div className="flex flex-wrap gap-1.5 p-3">
            {narrower.map((x) => <Chip key={x} id={x} />)}
          </div>
        </Group>
      )}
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
          label="Mit anderem Ding zusammenlegen"
          kinds={[KIND.topic]}
          exclude={[id]}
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
