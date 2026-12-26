import { tr } from '@/i18n'
import { lazy, Suspense, use, useState, type ComponentType, type ReactNode } from 'react'
import { Play } from '@/components/icons'
import { cn } from '@/lib/utils'
import type { Selection } from '@/context'
import { SCREENS, type Entry } from './catalog'
import { Case, Cases, EXAMPLES } from './examples'
import { fill, Live, type Props } from './fill'
import { Careful, Stage, useExamples } from './stage'
import { SCREEN_NAMES } from './screens'
import { Frame } from './frame'
import type { Seeded } from './data'
import type { Component, Prop } from './types'

const modules = import.meta.glob<Record<string, ComponentType<Props>>>('/src/components/**/*.tsx')
const loaded = new Map<string, Promise<Record<string, ComponentType<Props>>>>()
const load = (file: string) => {
  const known = loaded.get(file)
  if (known) return known
  const module = modules[`/${file}`]()
  loaded.set(file, module)
  return module
}
/** The component itself, also when the file has it as `default`. */
const partOf = (module: Record<string, ComponentType<Props>>, c: Component) => module[c.name] ?? module.default

/** What opens over everything needs a page of its own to be looked at, and a screen the size of one. */
const FLOATS = /^(ui\/(menu|popover|dialog|drawer))$/
const opens = (c: Component) => /(Dialog|HolidaySheet|FactSheet|ContactImport|SheetEditor|MainViewSwitch|UpdatePrompt|LoadingScreen)$/.test(c.name) || (c.name !== 'Reveal' && c.props.some((p) => p.name === 'open' && p.type === 'boolean' && !p.optional))
/** Parts of the app that need a room of a certain height around them. */
const TALL: Record<string, string> = { DocumentPage: 'relative h-120', JourneyMap: 'relative h-80', PlaceMap: 'relative h-64', SpotMap: 'relative h-64', PlacesList: 'relative h-120', SheetHeader: 'relative h-20', FileTile: 'w-32' }

/** The part that says most about a file with several, where it isn't the first. */
const TELLING: Record<string, string> = { Fields: 'PropRow', Categories: 'CategoryPicker', 'facts/parts': 'FactRow', PlaceParts: 'PlaceRow' }

/** Is there something to see of it on its own? */
const shows = (entry: Entry, examples: Seeded) => entry.id in SCREENS || entry.id in EXAMPLES || entry.parts.some((c) => fill(c, examples))
/** Those of `entries` that can be looked at. */
export const useShown = (entries: Entry[]) => {
  const examples = useExamples()
  return entries.filter((e) => shows(e, examples))
}

/** Not a state to look at: only where the cursor is, or what is open. */
const SKIP = new Set(['open', 'autoFocus', 'autoFocusEnd', 'defaultOpen', 'mark', 'sticky', 'compact', 'end', 'type', 'fixed', 'adding', 'removable', 'linked', 'focus'])
const axesOf = (c: Component, given: Props): Prop[] => c.props.filter((p) => p.values && p.values.length > 1 && p.values.length <= 14 && !SKIP.has(p.name) && !(p.name in given && p.name !== 'value' && !p.optional && p.values.includes(true)))
const SMALL = /^(Kleine Bausteine|Eingaben|Zeilen und Gruppen)$/

const iconSize = (v: unknown) => /^icon/.test(String(v))

/** One component with all the states its code knows, each made from its variants (`cva`) and props. */
export function Auto({ c, small, brief }: { c: Component; small: boolean; /** only the first one */ brief?: boolean }) {
  const examples = useExamples(), props = fill(c, examples), as = partOf(use(load(c.file)), c)
  if (!props || !as) return null
  const show = (more: Props = {}) => (
    <Careful name={c.name}>
      <Live c={c} as={as} props={{ ...props, ...more }} />
    </Careful>
  )
  const axes = small && !brief ? axesOf(c, props) : []
  if (!axes.length) return show()
  return (
    <div className="grid gap-8">
      {axes.map((axis) => (
        <div key={axis.name} className="grid gap-3">
          {axes.length > 1 && <h4 className="font-mono text-xs text-muted-foreground">{axis.name}</h4>}
          <Cases>
            {axis.values!.map((v) => (
              <Case key={String(v)} name={typeof v === 'boolean' ? (v ? axis.name : `ohne ${axis.name}`) : v || 'leer'}>
                {show({ [axis.name]: v, ...(iconSize(v) && { children: <Play /> }) })}
              </Case>
            ))}
          </Cases>
        </div>
      ))}
    </div>
  )
}

/** Moves again when the button is pressed: it is put there anew. */
export function Replay({ children, moves, className }: { children: ReactNode; moves: boolean; className?: string }) {
  const [n, setN] = useState(0)
  return (
    <div className={cn('group/replay relative rounded-2xl border bg-background', className)}>
      <div key={n} className="overflow-x-auto p-6">
        {children}
      </div>
      {moves && (
        <button type="button" title={tr('showcase.play-animation')} aria-label={tr('showcase.play-animation')} onClick={() => setN(n + 1)} className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground opacity-60 transition hover:text-foreground hover:opacity-100">
          <Play filled className="size-4" />
        </button>
      )}
    </div>
  )
}

const selectionFor = (id: string): Selection | undefined => (/^(ConnectionEditor)$/.test(id) ? { kind: 'pair', a: 'mira', b: 'jonas' } : undefined)

/** The example of an entry as it stands on the page. */
export function Example({ entry, brief }: { entry: Entry; brief?: boolean }) {
  const own = EXAMPLES[entry.id], small = SMALL.test(entry.group)
  if (entry.id in SCREENS) return <div className="grid gap-10">{SCREENS[entry.id].slice(0, brief ? 1 : 9).map((name) => <ScreenPair key={name} name={name} phone={!brief} />)}</div>
  if (FLOATS.test(entry.id)) return <Replay moves={false} className="overflow-hidden [&>div]:p-0"><Frame src={`?example=${entry.id}`} width={entry.id === 'ui/menu' ? 760 : 960} height={entry.id === 'ui/popover' ? 240 : 640} title={entry.name} /></Replay>
  return (
    <Stage selection={selectionFor(entry.id)}>
      <Suspense>
        {own ? (
          <Replay moves={entry.parts[0].moves}>
            <Careful name={entry.name}>{own()}</Careful>
          </Replay>
        ) : (
          <div className="grid gap-6">
            <Parts entry={entry} small={small} brief={brief} />
          </div>
        )}
      </Suspense>
    </Stage>
  )
}

function Parts({ entry, small, brief }: { entry: Entry; small: boolean; brief?: boolean }) {
  const examples = useExamples(), parts = entry.parts.filter((c) => fill(c, examples))
  const first = parts.find((c) => c.name === TELLING[entry.id]) ?? parts[0]
  return (brief ? [first] : parts).map((c) => <Part key={c.name} id={entry.id} c={c} small={small} brief={brief} titled={entry.parts.length > 1 && !brief} />)
}

function Part({ id, c, small, brief, titled }: { id: string; c: Component; small: boolean; brief?: boolean; titled: boolean }) {
  const title = titled && <h3 className="mb-2 font-mono text-sm">{c.name}</h3>
  if (opens(c))
    return (
      <section>
        {title}
        <Replay moves={c.moves} className="overflow-hidden [&>div]:p-0"><Frame src={`?example=${id}&part=${c.name}`} width={960} height={c.name === 'MainViewSwitch' ? 96 : 640} title={c.name} /></Replay>
      </section>
    )
  return (
    <section>
      {title}
      <Replay moves={c.moves} className={small ? '' : 'bg-muted dark:bg-muted/40'}>
        <div className={cn(!small && 'mx-auto max-w-2xl', TALL[c.name])}>
          <Auto c={c} small={small} brief={brief} />
        </div>
      </Replay>
    </section>
  )
}

function ScreenPair({ name, phone }: { name: string; phone: boolean }) {
  return (
    <section className="grid gap-3">
      {phone && <h3 className="text-sm font-medium">{SCREEN_NAMES[name]}</h3>}
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[1_1_36rem] overflow-hidden rounded-2xl border"><Frame src={`?screen=${name}`} width={1280} height={820} title={`${SCREEN_NAMES[name]}, Computer`} /></div>
        {phone && <div className="w-64 shrink-0 overflow-hidden rounded-3xl border"><Frame src={`?screen=${name}`} width={390} height={844} title={`${SCREEN_NAMES[name]}, Handy`} /></div>}
      </div>
    </section>
  )
}

/** Only the example, for the frame of what floats. */
export const Alone = lazy(async () => {
  const { entryOf } = await import('./catalog')
  const asked = new URLSearchParams(location.search), entry = entryOf(asked.get('example') ?? ''), part = asked.get('part')
  function One() {
    const examples = useExamples(), own = entry && !part && EXAMPLES[entry.id]
    if (!entry) return null
    const c = entry.parts.find((x) => (part ? x.name === part : fill(x, examples)))
    return <Stage><div className="p-6">{own ? own() : c && <Auto c={c} small={false} />}</div></Stage>
  }
  return { default: One }
})
