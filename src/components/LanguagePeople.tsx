import { Check, Languages } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { languageSpeakers, levelOf, type Speaker } from '@/model/languagePeople'
import { languageLabel, LEVEL_FIELD, START_APPROX_FIELD, START_FIELD } from '@/model/languages'
import { addProp, createThing, displayName, getThing, kindOf, personSubInfo, propsOf, propValue, setProp, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Group } from './Grouped'
import { PersonPicker } from './PersonPicker'
import { LevelLine, LevelPicker } from './LanguageRow'
import { DateInput } from './DateInput'
import { noCallout, PersonContextMenu } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { cn } from '@/lib/utils'

/** One row per person: name, and their levels (one line, or a small timeline when there are several). */
function SpeakerRow({ s, showLanguage, onOpen }: { s: Speaker; showLanguage?: boolean; onOpen: () => void }) {
  const { doc } = useApp()
  // always a line under the name, so people saved with a first name only can be told apart
  const sub = personSubInfo(doc, s.id, s.t)
  const hasLevels = s.entries.some((p) => showLanguage || levelOf(p) || String(p.get(START_FIELD) ?? ''))
  return (
    <PersonContextMenu ids={[s.id]} render={<button className={cn('flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-muted/50', noCallout)} onClick={onOpen} />}>
      <ThingAvatar thing={s.t} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{displayName(s.t)}</span>
        {(sub || !hasLevels) && <span className="block truncate text-xs text-muted-foreground">{sub || 'Noch kein Niveau angegeben'}</span>}
        <ol className={cn(s.entries.length > 1 && 'mt-1')}>
          {s.entries.map((p, i) => (
            <li key={i} className={cn('relative', s.entries.length > 1 && 'pb-1.5 pl-5 last:pb-0')}>
              {s.entries.length > 1 && <span className={cn('absolute top-1.5 left-0.5 size-2 rounded-full', i === 0 ? 'bg-primary' : 'bg-muted-foreground/40')} />}
              <LevelLine
                language={showLanguage ? languageLabel(propValue(p).trim(), String(p.get('label') ?? '')) : ''}
                level={levelOf(p)}
                start={String(p.get(START_FIELD) ?? '')}
                approx={String(p.get(START_APPROX_FIELD) ?? '')}
                className="block truncate text-xs text-muted-foreground"
              />
            </li>
          ))}
        </ol>
      </span>
    </PersonContextMenu>
  )
}

/** Right after adding someone: their level and since when, without opening the full editor. */
function QuickLevel({ thingId, propId, onDone }: { thingId: string; propId: string; onDone: () => void }) {
  const { doc, user } = useApp()
  const t = getThing(doc, thingId)
  const p = t ? propsOf(t, 'lang').find(([id]) => id === propId)?.[1] : undefined
  if (!t || !p) return null
  const set = (key: string, value: string) => setProp(doc, user, t, propId, key, value)
  return (
    <div className="flex flex-col gap-2 border-t border-border/60 px-3 py-3">
      <div className="flex items-center gap-3">
        <ThingAvatar thing={t} size={28} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{displayName(t)}</span>
      </div>
      <LevelPicker value={String(p.get(LEVEL_FIELD) ?? '')} onChange={(l) => set(LEVEL_FIELD, l)} />
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-sm text-muted-foreground">seit</span>
        <DateInput
          value={String(p.get(START_FIELD) ?? '')}
          onChange={(d) => set(START_FIELD, d)}
          approx={String(p.get(START_APPROX_FIELD) ?? '')}
          onApprox={(a) => set(START_APPROX_FIELD, a)}
          yearPlaceholder="JJJJ"
          className="min-w-0"
        />
        <Button size="sm" variant="secondary" className="ml-auto" onClick={onDone}>
          <Check /> Fertig
        </Button>
      </div>
    </div>
  )
}

/** Everyone who speaks a language or dialect, and below those with a related one (same base language). */
export function LanguagePeople({ tag, custom, from }: { tag: string; custom?: string; from?: string }) {
  const { doc, user, select, clickThing, history } = useApp()
  const { exact, related } = languageSpeakers(doc, tag, custom)
  const fromThing = getThing(doc, from)
  const fromName = fromThing ? (kindOf(fromThing) === KIND.person && val(fromThing, 'givenName')) || displayName(fromThing) : ''
  const prev = history[history.length - 2]
  const byName = (a: Speaker, b: Speaker) => displayName(a.t).localeCompare(displayName(b.t), 'de')
  // the person just added, asked for level and date right below the button
  const [added, setAdded] = useState<{ thingId: string; propId: string } | null>(null)
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-background text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10">
          <Languages className="size-7" />
        </span>
        <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Sprache</p>
        <h2 className="text-2xl font-semibold tracking-tight">{languageLabel(tag, custom)}</h2>
        {!custom && <p className="text-xs text-muted-foreground tabular-nums">{tag}</p>}
        {fromThing && !(prev?.kind === 'things' && prev.ids.length === 1 && prev.ids[0] === from) && (
          <button className="mt-1 rounded-md px-2 py-0.5 text-sm font-medium text-primary transition hover:bg-black/5 dark:hover:bg-white/10" onClick={() => select({ kind: 'things', ids: [from!] })}>
            ← Zurück zu {fromName}
          </button>
        )}
      </div>
      {/* quickly add someone who speaks it too; level and date are asked right after */}
      <Group>
        <PersonPicker
          label="Person hinzufügen"
          exclude={exact.map((x) => x.id)}
          kinds={[KIND.person]}
          onPick={(id) => setAdded({ thingId: id, propId: addProp(doc, user, getThing(doc, id)!, 'lang', { value: tag, label: custom || undefined }) })}
          onCreate={(name) => {
            const [given, ...rest] = name.trim().split(/\s+/)
            const id = createThing(doc, user, KIND.person, [
              { key: 'givenName', value: given },
              ...(rest.length ? [{ key: 'familyName', value: rest.join(' ') }] : []),
              { key: 'lang', value: tag, label: custom || undefined },
            ])
            const propId = propsOf(getThing(doc, id), 'lang')[0]?.[0]
            if (propId) setAdded({ thingId: id, propId })
          }}
        />
        {added && <QuickLevel key={added.propId} thingId={added.thingId} propId={added.propId} onDone={() => setAdded(null)} />}
      </Group>
      <Group title={`${exact.length} ${exact.length === 1 ? 'Person' : 'Personen'}`}>
        {[...exact].sort(byName).map((s) => (
          <SpeakerRow key={s.id} s={s} onOpen={() => clickThing(s.id, false)} />
        ))}
        {!exact.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Niemand.</p>}
      </Group>
      {related.length > 0 && (
        <Group title="Verwandte Varianten und Dialekte">
          {[...related].sort(byName).map((s) => (
            <SpeakerRow key={s.id} s={s} showLanguage onOpen={() => clickThing(s.id, false)} />
          ))}
        </Group>
      )}
    </div>
  )
}
