import { tr } from '@/i18n'
import { StrictMode, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../components/calendar/calendar.css'
import { CalendarDays, CircleUser, Contact, Contrast, Files, Images, Languages, Lightbulb, List, Map, Network, Pencil, Play, Search, Table, Tags, Tree, Type, Blocks, Smile, Star, UsersThree, X, type IconType } from '@/components/icons'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { noAutofill } from '@/lib/noAutofill'
import { cn } from '@/lib/utils'
import { ENTRIES, entryOf, LISTED, type Entry, type Shape } from './catalog'
import { Example, useShown } from './example'
import { AnimationsPage, AppIconPage, ColorsPage, IconsPage, TypePage } from './basics'
import { TextsPage } from './texts'
import { Overview } from './overview'
import { Stage } from './stage'

const REPO = 'https://github.com/thomasrosen/contacts.thomasrosen.me'

/** A simple form says how big something is; a screen has the symbol it has in the app. */
const SHAPES: Record<Shape, ReactNode> = {
  circle: <circle cx="8" cy="8" r="4.5" />,
  square: <rect x="3" y="3" width="10" height="10" rx="2" />,
  pill: <rect x="1.5" y="5" width="13" height="6" rx="3" />,
  wide: <rect x="1.5" y="3.5" width="13" height="9" rx="2" />,
  tall: <rect x="4" y="1.5" width="8" height="13" rx="2" />,
  rows: <path d="M2 4h12M2 8h12M2 12h12" />,
}
const SCREEN_ICONS: Record<string, IconType> = { ListPanel: List, PageView: Contact, Graph: Network, WorldMap: Map, FamilyTree: Tree, OrgChart: Blocks, Calendar: CalendarDays, Past: CalendarDays, Events: List, 'photo/Photos': Images, 'photo/PhotoViewer': Images, 'doc/Documents': Files, 'facts/FactPages': Lightbulb, 'facts/Topics': Tags, Dashboard: Table, Search, WhoAmI: CircleUser, ThingEditor: Pencil }
function EntryIcon({ entry }: { entry: Entry }) {
  const Icon = SCREEN_ICONS[entry.id]
  if (Icon && entry.group === 'Screens') return <Icon className="size-4 shrink-0" />
  return <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" className="size-4 shrink-0" aria-hidden>{SHAPES[entry.shape]}</svg>
}

const BASICS: { id: string; name: string; icon: IconType; Page: () => ReactNode; code?: string }[] = [
  { id: '', name: tr('showcase.overview'), icon: Star, Page: Overview },
  { id: 'farben', name: tr('showcase.colours'), icon: Contrast, Page: ColorsPage, code: 'src/index.css' },
  { id: 'schrift', name: tr('showcase.type'), icon: Type, Page: TypePage, code: 'src/index.css' },
  { id: 'texte', name: tr('showcase.texts'), icon: Languages, Page: TextsPage, code: 'src/i18n/STYLE.md' },
  { id: 'app-icon', name: tr('showcase.app-icon'), icon: UsersThree, Page: AppIconPage, code: 'scripts/app-icon.mjs' },
  { id: 'icons', name: tr('showcase.icons'), icon: Smile, Page: IconsPage, code: 'src/components/icons.ts' },
  { id: 'animationen', name: tr('showcase.animations'), icon: Play, Page: AnimationsPage, code: 'src/index.css' },
]

const useHash = () => decodeURIComponent(useSyncExternalStore((f) => (addEventListener('hashchange', f), () => removeEventListener('hashchange', f)), () => location.hash)).slice(1)
const groupId = (name: string) => `alle/${name.toLowerCase().replaceAll(' ', '-')}`

function Item({ to, here, children }: { to: string; here: boolean; children: ReactNode }) {
  const ref = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (here) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [here])
  return (
    <a ref={ref} href={`#${to}`} aria-current={here ? 'page' : undefined} className={cn('flex min-h-8 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11', here && 'bg-muted font-medium text-foreground')}>
      {children}
    </a>
  )
}

function Side({ here }: { here: string }) {
  const [words, setWords] = useState('')
  const fits = (e: Entry) => [e.name, e.id, ...e.parts.map((c) => c.name)].some((x) => x.toLowerCase().includes(words.trim().toLowerCase()))
  return (
    <nav aria-label="Components" className="grid content-start gap-5 p-4">
      <InputGroup>
        <InputGroupAddon><Search /></InputGroupAddon>
        <InputGroupInput value={words} onChange={(e) => setWords(e.target.value)} placeholder={tr('showcase.search')} aria-label={tr('showcase.search')} />
      </InputGroup>
      {!words && (
        <div className="grid gap-0.5">
          {BASICS.map(({ id, name, icon: Icon }) => (
            <Item key={id} to={id} here={here === id}><Icon className="size-4 shrink-0" /> {name}</Item>
          ))}
        </div>
      )}
      {LISTED.map(({ name, entries }) => {
        const shown = entries.filter(fits)
        return shown.length > 0 && (
          <div key={name} className="grid gap-0.5">
            <a href={`#${groupId(name)}`} className={cn('px-2.5 pb-1 text-xs font-medium hover:underline', here === groupId(name) && 'underline')}>{name}</a>
            {shown.map((e) => <Item key={e.id} to={e.id} here={here === e.id}><EntryIcon entry={e} /> <span className="truncate">{e.name}</span></Item>)}
          </div>
        )
      })}
    </nav>
  )
}

const Title = ({ children, level: H = 'h1' }: { children: ReactNode; level?: 'h1' | 'h2' }) => <H className={cn('font-semibold tracking-tight [overflow-wrap:anywhere]', H === 'h1' ? 'text-4xl sm:text-6xl' : 'text-3xl sm:text-5xl')}>{children}</H>
const Code = ({ path, line }: { path: string; line?: number }) => <a href={`${REPO}/blob/main/${path}${line ? `#L${line}` : ''}`} target="_blank" rel="noreferrer" className="font-mono text-sm break-all text-muted-foreground hover:text-foreground hover:underline">{path}</a>

function Head({ entry, level }: { entry: Entry; level: 'h1' | 'h2' }) {
  return (
    <header className="grid gap-3">
      <Title level={level}>{level === 'h2' ? <a href={`#${entry.id}`} className="hover:underline">{entry.name}</a> : entry.name}</Title>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Code path={entry.file} line={entry.parts[0].line} />
        <span className="font-mono text-sm break-all text-muted-foreground">{entry.parts.map((c) => `<${c.name}>`).join(' ')}</span>
      </div>
      {entry.doc && <p className="max-w-2xl text-muted-foreground">{entry.doc}</p>}
    </header>
  )
}

/** How it is used: some of those it is a part of, as they look with it. */
function InUse({ entry }: { entry: Entry }) {
  const all = entry.usedIn.map(entryOf).filter((e) => e !== undefined)
  const seen = useShown(all)
  if (!all.length) return null
  // small ones first: there it can be found
  const order = LISTED.flatMap((g) => g.entries)
  const shown = [...all].sort((a, b) => order.indexOf(a) - order.indexOf(b))
  return (
    <section className="grid gap-5">
      <h2 className="text-2xl font-semibold">{tr('showcase.used-in')}</h2>
      <div className="flex flex-wrap gap-2">
        {shown.map((e) => <a key={e.id} href={`#${e.id}`} className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm hover:bg-muted"><EntryIcon entry={e} /> {e.name}</a>)}
      </div>
      <div className="grid gap-8">
        {shown.filter((e) => seen.includes(e)).slice(0, 2).map((e) => (
          <div key={e.id} className="grid gap-2">
            <a href={`#${e.id}`} className="w-fit text-sm font-medium hover:underline">{e.name}</a>
            <div className="max-h-120 overflow-hidden rounded-2xl"><Example entry={e} brief /></div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Facts({ entry }: { entry: Entry }) {
  const parts = entry.parts.filter((c) => c.props.length)
  if (!parts.length) return null
  return (
    <details className="group rounded-2xl border">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Props</summary>
      <div className="grid gap-6 px-4 pb-4">
        {parts.map((c) => (
          <table key={c.name} className="w-full text-left text-sm">
            <caption className="pb-2 text-left font-mono">{c.name}</caption>
            <tbody>
              {c.props.map((p) => (
                <tr key={p.name} className="border-t align-top">
                  <td className="py-1.5 pr-4 font-mono">{p.name}{p.optional && '?'}</td>
                  <td className="py-1.5 pr-4 font-mono text-xs break-all text-muted-foreground">{p.type}{p.initial && ` = ${p.initial}`}</td>
                  <td className="py-1.5 text-muted-foreground">{p.doc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </details>
  )
}

/** Drawn when it comes near the screen; until then it keeps some room. */
function Later({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [near, setNear] = useState(false)
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && (setNear(true), seen.disconnect()), { rootMargin: '600px' })
    seen.observe(ref.current!)
    return () => seen.disconnect()
  }, [])
  return <div ref={ref} className={near ? undefined : 'min-h-96'}>{near && children}</div>
}

function Main({ here }: { here: string }) {
  const basic = BASICS.find((b) => b.id === here), entry = entryOf(here), group = LISTED.find((g) => groupId(g.name) === here)
  if (basic)
    return (
      <>
        {basic.id && <header className="grid gap-3"><Title>{basic.name}</Title>{basic.code && <Code path={basic.code} />}</header>}
        <Stage><basic.Page /></Stage>
      </>
    )
  if (group)
    return (
      <>
        <Title>{group.name}</Title>
        {group.entries.map((e) => <Later key={e.id}><article className="grid gap-6"><Head entry={e} level="h2" /><Example entry={e} /></article></Later>)}
      </>
    )
  if (!entry) return <Title>{tr('showcase.not-found')}</Title>
  const all = LISTED.flatMap((g) => g.entries), at = all.indexOf(entry)
  return (
    <>
      <Head entry={entry} level="h1" />
      <Example entry={entry} />
      <Facts entry={entry} />
      <InUse entry={entry} />
      <footer className="flex justify-between gap-4 border-t pt-6 text-sm">
        {[all[at - 1], all[at + 1]].map((e, i) => (e ? <a key={i} href={`#${e.id}`} className="font-medium hover:underline">{i ? `${e.name} →` : `← ${e.name}`}</a> : <span key={i} />))}
      </footer>
    </>
  )
}

function Page() {
  const here = useHash(), [open, setOpen] = useState(false)
  useEffect(() => {
    setOpen(false)
    document.title = `${entryOf(here)?.name ?? BASICS.find((b) => b.id === here)?.name ?? 'Components'} · Components`
    window.scrollTo(0, 0)
  }, [here])
  const main = useMemo(() => <Main key={here} here={here} />, [here])
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur">
        <button type="button" onClick={() => setOpen(!open)} aria-label={tr('showcase.list')} aria-expanded={open} className="flex size-10 items-center justify-center rounded-full hover:bg-muted lg:hidden">{open ? <X className="size-5" /> : <List className="size-5" />}</button>
        <a href="#" className="flex items-center gap-2 font-semibold"><img src="/icon.svg" alt="" className="size-6 rounded-md" /> Components</a>
        <span className="text-sm text-muted-foreground">{ENTRIES.length}</span>
        <a href="/components/glass/" className="ml-auto text-sm text-muted-foreground hover:text-foreground">Liquid Glass</a>
        <a href={REPO} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:text-foreground">GitHub</a>
      </header>
      <aside className={cn('fixed top-14 bottom-0 left-0 z-20 w-72 overflow-y-auto overscroll-contain border-r bg-background max-lg:w-full max-lg:border-0', !open && 'max-lg:hidden')}><Side here={here} /></aside>
      <main className="px-4 py-8 sm:px-8 sm:py-12 lg:pl-80">
        <div className={cn('mx-auto grid gap-12 [&>*]:min-w-0', here === '' ? 'max-w-350' : 'max-w-5xl')}>
          <Suspense fallback={<div className="h-dvh" />}>{main}</Suspense>
        </div>
      </main>
    </div>
  )
}

document.documentElement.toggleAttribute('data-scrolls', true)
noAutofill()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
