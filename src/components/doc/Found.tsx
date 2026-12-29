import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { ListRow, RowText } from '@/components/ListRow'
import { AtSign, Check, Mail, Phone, UserPlus, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { docTitle, notOn } from '@/model/documents'
import { mediaIn, mediaPage } from '@/model/facts'
import { addressOf } from '@/model/markdown'
import { isNote, takenAt, type Media } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { addProp, getThing, propsOf, resolveWho } from '@/model/ops'
import { KIND } from '@/model/schema'
import { addSource } from '@/model/sources'
import { isSure, type Found } from '@/model/textFind'
import { foundOf, linkFound, naming, sayMeant } from '@/model/textLinks'
import { addRowClass, appleGreen, Group, useReadOnly } from '../Grouped'
import { lookOf, nameOf, subOf, usePics } from '../facts/marks'
import { goDay, useOpenLinked } from '../facts/open'
import { MentionIcon } from '../facts/parts'
import { PersonPicker } from '../PersonPicker'
import { createNamed } from '../photo/things'
import { DocThumb } from './DocThumb'
import { openDocument } from './Documents'

/*
 * What a text names that the address book knows (textLinks.ts). Where it was only read, the words
 * themselves look and open as in facts; below stands who and what it is, and what is only a guess.
 */

/** What a file names, always as it is now. */
export function useFound(m: Media): Found[] {
  const { doc } = useApp(), texts = useMediaTexts(), media = useMediaVersion(), version = useDocVersion(doc, { throttleMs: 1000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => foundOf(doc, m), [doc, m, texts, media, version])
}
const linkOf = (f: Found) => ({ words: f.words, at: f.from, ids: f.ids, guess: !!f.guess, many: false })
const href = (f: Found) => addressOf(`${f.kind === 'tel' ? 'tel' : 'mailto'}:${f.value}`)

/** Opens what was found; a time of day: the day of the picture. */
export function useOpenFound(m: Media) {
  const open = useOpenLinked(), day = takenAt(m).slice(0, 10)
  return (f: Found): (() => void) | undefined => (f.ids.length ? () => open(f.ids[0]) : f.kind === 'time' && day.length === 10 ? () => goDay(day) : href(f) && f.kind !== 'time' ? () => location.assign(href(f)!) : undefined)
}
/** What was found in one line of a text; `from`: where the line begins. */
export const inLine = (found: Found[], from: number, text: string) =>
  found.flatMap((f) => (f.from < from + text.length && f.to > from ? [{ ...f, from: Math.max(0, f.from - from), to: Math.min(text.length, f.to - from) }] : []))
/** A text in pieces: what was found, and what is between it. */
export function pieces(text: string, found: Found[], show: (f: Found, words: string, key: number) => ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const f of found) {
    out.push(text.slice(at, f.from), show(f, text.slice(f.from, f.to), f.from))
    at = f.to
  }
  return [...out, text.slice(at)]
}

/** A text that was read, with everything it names to tap on. */
export function FoundText({ m, text, found }: { m: Media; text: string; found: Found[] }) {
  const { doc } = useApp(), pic = usePics(doc, found.map(linkOf)), open = useOpenFound(m)
  return (
    <>
      {pieces(text, found, (f, words, key) => {
        const go = open(f)
        if (!f.ids.length && f.kind !== 'time') return <a key={key} className="text-link" href={href(f)}>{words}</a>
        const look = f.ids.length ? lookOf(doc, linkOf(f), pic) : { className: go ? 'fact-mark' : '', title: tr('common.time'), data: {}, style: {} }
        return (
          <span key={key} role={go && 'link'} tabIndex={go && 0} title={look.title} className={look.className} style={look.style as CSSProperties} {...look.data} onClick={go} onKeyDown={(e) => e.key === 'Enter' && go?.()}>
            {words}
          </span>
        )
      })}
    </>
  )
}

const round = 'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors'
const No = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button className={cn(round, 'bg-muted text-muted-foreground hover:bg-foreground/10')} title={label} aria-label={label} onClick={onClick}>
    <X className="size-4" />
  </button>
)
const MOST = 6

/** Everybody and everything a text names, once each; `to`: where it can be linked. */
function named(doc: Y.Doc, m: Media, found: Found[]) {
  const sure = new Map<string, Found[]>(), maybe = new Map<string, { id: string; f: Found }>(), open = new Map<string, Found>()
  for (const f of found) {
    if (f.kind === 'date' || f.kind === 'time') continue
    if (!f.ids.length) open.set(f.value!, f)
    else if (!f.guess) sure.set(f.ids[0], [...(sure.get(f.ids[0]) ?? []), f])
    else for (const id of f.maybe ?? f.ids) if (!maybe.has(id)) maybe.set(id, { id, f })
  }
  // who is on it anyway stands above already
  if (!m.props.written) for (const l of m.links) sure.delete(resolveWho(doc, l.thing))
  for (const id of sure.keys()) maybe.delete(id)
  return { sure: [...sure], maybe: [...maybe.values()], open: [...open.values()] }
}

/** Who and what is named in a file. In a written text: what could be linked there. */
export function NamedInText({ m }: { m: Media }) {
  const { doc, user } = useApp(), found = useFound(m), openLinked = useOpenLinked()
  const [all, setAll] = useState(false)
  if (useReadOnly() || m.deletedAt || m.props.fact) return null
  const written = !!m.props.written, { sure, maybe, open } = named(doc, m, found), linkable = written ? found.filter(isSure) : []
  const row = (id: string, words: string, buttons: ReactNode, file = mediaOf(mediaIn(id))) => (
    <div key={id} className="flex items-center gap-3 px-3 py-2">
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openLinked(id)}>
        {file ? <DocThumb m={file} className="size-8 shrink-0 rounded-md" /> : <MentionIcon id={id} size={32} />}
        <RowText title={nameOf(doc, id)} sub={nameOf(doc, id) === words ? subOf(doc, id) || undefined : tr('found.as', { words: words.replace(/\s+/g, ' ') })} />
      </button>
      {buttons}
    </div>
  )
  const yes = (label: string, onClick: () => void) => (
    <button className={cn(round, appleGreen)} title={label} aria-label={label} onClick={onClick}>
      <Check className="size-4" />
    </button>
  )
  const rows = [
    ...sure.map(([id, at]) =>
      row(id, at[0].words, <>
        <No label={tr('found.not-meant')} onClick={() => notOn(m, user, id)} />
        {written && yes(tr('found.link'), () => void linkFound(m, at))}
      </>),
    ),
    ...maybe.map(({ id, f }) =>
      row(id, f.words, <>
        <No label={tr('found.not-meant')} onClick={() => notOn(m, user, id)} />
        {yes(tr('found.meant'), () => void (written ? linkFound(m, found.filter((x) => x.words === f.words).map((x) => ({ ...x, ids: [id] }))) : sayMeant(m, user, f, [id])))}
      </>),
    ),
    ...open.map((f) => <Reach key={f.value} m={m} f={f} />),
  ]
  if (!rows.length && !linkable.length) return null
  return (
    <Group title={tr('photoPanel.named-in-text')}>
      {rows.slice(0, all ? undefined : MOST)}
      {!all && rows.length > MOST && (
        <button className={addRowClass} onClick={() => setAll(true)}>
          {tr('common.all-n', { n: rows.length })}
        </button>
      )}
      {linkable.length > 1 && (
        <div className="px-3 py-2">
          <Button size="sm" variant="secondary" className="w-full rounded-full" onClick={() => void linkFound(m, linkable)}>
            <AtSign /> {tr('found.link-all')}
          </Button>
        </div>
      )}
    </Group>
  )
}

/** A number or address nobody has yet: to call or write to, and to put where it belongs. */
function Reach({ m, f }: { m: Media; f: Found }) {
  const { doc, user } = useApp(), tel = f.kind === 'tel', Icon = tel ? Phone : Mail
  const give = (id: string) => {
    const t = getThing(doc, id)
    if (!t) return
    const field = addProp(doc, user, t, f.kind, { value: f.words }), p = propsOf(t, f.kind).find(([x]) => x === field)?.[1]
    if (p) addSource(doc, user, p, { media: m.id, words: f.words })
  }
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <a className="flex min-w-0 flex-1 items-center gap-3" href={href(f)}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <RowText title={f.words} sub={tel ? tr('found.tel') : tr('found.email')} />
      </a>
      <PersonPicker
        label={tr('found.whose')}
        kinds={[KIND.person, KIND.org]}
        exclude={[]}
        first={() => m.links.map((l) => resolveWho(doc, l.thing))}
        onPick={give}
        onCreate={(name) => give(createNamed(doc, user, KIND.person, name))}
        triggerClass={cn(round, 'text-muted-foreground hover:bg-muted')}
        trigger={<UserPlus className="size-4.5" aria-label={tr('found.whose')} />}
      />
    </div>
  )
}

/** Texts, pictures and documents that name this file. */
export function NamedBy({ m }: { m: Media }) {
  const { doc } = useApp()
  useMediaTexts()
  const list = naming(doc, mediaPage(m.id)).filter((x) => !isNote(x) && x.id !== m.id)
  if (!list.length) return null
  return (
    <Group title={tr('found.named-by')}>
      {list.map((x) => (
        <ListRow key={x.id} onClick={() => openDocument(x)}>
          <DocThumb m={x} className="size-8 shrink-0 rounded-md" />
          <span className="min-w-0 truncate text-sm font-medium">{docTitle(x)}</span>
        </ListRow>
      ))}
    </Group>
  )
}
