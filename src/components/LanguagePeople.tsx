import { Languages } from 'lucide-react'
import { useApp } from '@/context'
import { languageSpeakers, levelOf, type Speaker } from '@/model/languagePeople'
import { languageLabel, START_APPROX_FIELD, START_FIELD } from '@/model/languages'
import { addProp, createThing, displayName, getThing, kindOf, propValue, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Group } from './Grouped'
import { PersonPicker } from './PersonPicker'
import { LevelLine } from './LanguageRow'
import { noCallout, PersonContextMenu } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { cn } from '@/lib/utils'

/** One row per person: name, and their levels (one line, or a small timeline when there are several). */
function SpeakerRow({ s, showLanguage, onOpen }: { s: Speaker; showLanguage?: boolean; onOpen: () => void }) {
  return (
    <PersonContextMenu ids={[s.id]} render={<button className={cn('flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-muted/50', noCallout)} onClick={onOpen} />}>
      <ThingAvatar thing={s.t} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{displayName(s.t)}</span>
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

/** Everyone who speaks a language or dialect, and below those with a related one (same base language). */
export function LanguagePeople({ tag, custom, from }: { tag: string; custom?: string; from?: string }) {
  const { doc, user, select, clickThing, history } = useApp()
  const { exact, related } = languageSpeakers(doc, tag, custom)
  const fromThing = getThing(doc, from)
  const fromName = fromThing ? (kindOf(fromThing) === KIND.person && val(fromThing, 'givenName')) || displayName(fromThing) : ''
  const prev = history[history.length - 2]
  const byName = (a: Speaker, b: Speaker) => displayName(a.t).localeCompare(displayName(b.t), 'de')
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
      {/* quickly add someone who speaks it too (level and date can follow in their editor) */}
      <Group>
        <PersonPicker
          label="Person hinzufügen"
          exclude={exact.map((x) => x.id)}
          kinds={[KIND.person]}
          onPick={(id) => addProp(doc, user, getThing(doc, id)!, 'lang', { value: tag, label: custom || undefined })}
          onCreate={(name) => {
            const [given, ...rest] = name.trim().split(/\s+/)
            createThing(doc, user, KIND.person, [
              { key: 'givenName', value: given },
              ...(rest.length ? [{ key: 'familyName', value: rest.join(' ') }] : []),
              { key: 'lang', value: tag, label: custom || undefined },
            ])
          }}
        />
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
