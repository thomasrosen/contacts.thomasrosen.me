import '@/index.css'
import { motion } from 'motion/react'
import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Segmented } from '@/components/calendar/segmented'
import { Glass } from '@/components/glass/Glass'
import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { ChevronLeft, Ellipsis, Images, Music, Play, Search, Settings2, StickyNote, Users, X } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuCheckboxItem, MenuItem } from '@/components/ui/menu'
import { number, tr, type Key } from '@/i18n'
import { cn } from '@/lib/utils'
import { Art, COVERS } from './covers'
import { SCENES } from './scenes'

/*
 * /components/glass/: tries out what the buttons above and below could look like. Every value of
 * the glass (--glass-… in index.css) can be moved and is kept on this device.
 */

type Scene = keyof typeof SCENES
const TABS: { scene: Scene; name: Key; icon: typeof Music }[] = [
  { scene: 'music', name: 'showcase.glass-music', icon: Music },
  { scene: 'photos', name: 'common.photos', icon: Images },
  { scene: 'notes', name: 'common.notes', icon: StickyNote },
  { scene: 'text', name: 'common.contacts', icon: Users },
]

const root = document.documentElement
/** Dark or light by hand: the colours of the app follow the device, so those needed here are given as pairs. */
const COLOURS = {
  '--background': 'light-dark(#fff, #000)',
  '--foreground': 'light-dark(oklch(0.145 0 0), oklch(0.985 0 0))',
  '--muted-foreground': 'light-dark(oklch(0.556 0 0), oklch(0.708 0 0))',
  '--border': 'light-dark(oklch(0.922 0 0), oklch(1 0 0 / 10%))',
  '--popover': 'light-dark(oklch(1 0 0), oklch(0.205 0 0))',
  '--float': 'light-dark(oklch(0.94 0 0), oklch(0.24 0 0))',
}
for (const [name, value] of Object.entries(COLOURS)) root.style.setProperty(name, value)

// ---------------------------------------------------------------- what can be adjusted

/** The numbers as they stand in index.css, by the name of their variable. */
type Values = Record<string, number>
type Knob = { name: string; label: Key; min: number; max: number; step: number; unit?: 'px'; /** shown as 80 % */ share?: boolean }
const GLASS: Knob[] = [
  { name: '--glass-blur', label: 'showcase.glass-blur', min: 0, max: 40, step: 0.5, unit: 'px' },
  { name: '--glass-opacity', label: 'showcase.glass-blur-opacity', min: 0, max: 1, step: 0.01, share: true },
  { name: '--glass-saturation-before', label: 'showcase.glass-saturation-before', min: 0, max: 4, step: 0.01, share: true },
  { name: '--glass-contrast-before', label: 'showcase.glass-contrast-before', min: 0, max: 3, step: 0.01, share: true },
  { name: '--glass-contrast-after', label: 'showcase.glass-contrast-after', min: 0, max: 3, step: 0.01, share: true },
  { name: '--glass-saturation', label: 'showcase.glass-saturation', min: 0, max: 4, step: 0.01, share: true },
  { name: '--glass-dark', label: 'showcase.glass-darken', min: 0, max: 1, step: 0.01, share: true },
  { name: '--glass-tone', label: 'showcase.glass-brightness', min: 0, max: 1, step: 0.01, share: true },
  { name: '--glass-tint', label: 'showcase.glass-tint', min: 0, max: 1, step: 0.01, share: true },
  { name: '--glass-menu-dark', label: 'showcase.glass-darken-menus', min: 0, max: 1, step: 0.01, share: true },
]
const LINE: Knob[] = [
  { name: '--glass-line-blur', label: 'showcase.glass-blur', min: 0, max: 150, step: 5, unit: 'px' },
  { name: '--glass-line-opacity', label: 'showcase.glass-cover', min: 0, max: 1, step: 0.01, share: true },
  { name: '--glass-line-brightness', label: 'showcase.glass-brightness', min: 0.5, max: 4, step: 0.01, share: true },
  { name: '--glass-line-width', label: 'showcase.glass-width', min: 0, max: 4, step: 0.5, unit: 'px' },
]
const GLOW: Knob[] = [
  { name: '--glass-glow-blur', label: 'showcase.glass-blur', min: 0, max: 80, step: 1, unit: 'px' },
  { name: '--glass-glow-opacity', label: 'showcase.glass-cover', min: 0, max: 1, step: 0.01, share: true },
  { name: '--glass-glow-brightness', label: 'showcase.glass-brightness', min: 0.5, max: 4, step: 0.01, share: true },
  { name: '--glass-glow-width', label: 'showcase.glass-width', min: 0, max: 32, step: 1, unit: 'px' },
  { name: '--glass-edge-saturation', label: 'showcase.glass-saturation', min: 0, max: 4, step: 0.01, share: true },
]
type Part = 'glass' | 'line' | 'glow'
const KNOBS = [...GLASS, ...LINE, ...GLOW]
const START: Values = Object.fromEntries(KNOBS.map((k) => [k.name, parseFloat(getComputedStyle(root).getPropertyValue(k.name))]))

const KEPT = 'glass-values-5'
function kept(): Values {
  try {
    const all = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Values
    return Object.fromEntries(KNOBS.map((k) => [k.name, typeof all[k.name] === 'number' ? all[k.name] : START[k.name]]))
  } catch {
    return START
  }
}
const written = (k: Knob, n: number) => `${n}${k.unit ?? ''}`

const Slider = ({ knob, value, onValue }: { knob: Knob; value: number; onValue: (n: number) => void }) => (
  <label className="grid grid-cols-[8rem_1fr_3.25rem] items-center gap-2 text-sm">
    {tr(knob.label)}
    <input type="range" min={knob.min} max={knob.max} step={knob.step} value={value} onChange={(e) => onValue(e.target.valueAsNumber)} className="h-8 w-full min-w-0 accent-(--glass-ink)" />
    <span className="text-right tabular-nums">{knob.share ? tr('showcase.glass-percent', { value: Math.round(value * 100) }) : `${number(value)} px`}</span>
  </label>
)

/** A window of glass. */
const Pane = ({ title, onClose, className, children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) => (
  <motion.section aria-label={title} initial={{ scale: 0.85, y: 40 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 26 }} className={cn('pointer-events-auto relative isolate rounded-(--glass-round) p-4 [--glass-round:2rem] text-(--glass-ink)', className)}>
    <Glass kind="dense" />
    <header className="flex items-center justify-between pb-2 pl-1">
      <h2 className="text-lg font-semibold">{title}</h2>
      <GlassButton className="size-11" title={tr('common.close')} aria-label={tr('common.close')} onClick={onClose}><X className="size-5" /></GlassButton>
    </header>
    {children}
  </motion.section>
)

/** Pictures per second, counted where it matters. */
function Speed() {
  const [n, setN] = useState(0)
  useEffect(() => {
    let id = 0, count = 0, since = performance.now()
    const next = (now: number) => {
      count++
      if (now - since >= 500) {
        setN(Math.round((count * 1000) / (now - since)))
        count = 0
        since = now
      }
      id = requestAnimationFrame(next)
    }
    id = requestAnimationFrame(next)
    return () => cancelAnimationFrame(id)
  }, [])
  return <span className="tabular-nums">{tr('showcase.glass-speed', { fps: n })}</span>
}

// ---------------------------------------------------------------- the page

const plain = 'flex h-full items-center justify-center rounded-full transition-opacity active:opacity-60'

function leave() {
  if (window.parent !== window) return
  if (history.length > 1) history.back()
  else location.assign('/components/')
}

function Page() {
  const [scene, setScene] = useState<Scene>('music'), [open, setOpen] = useState<'' | 'adjust' | 'window'>('adjust')
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [values, setValues] = useState(kept), [part, setPart] = useState<Part>('glass'), [copied, setCopied] = useState(false)
  const scroller = useRef<HTMLElement>(null)
  const slider = (knob: Knob) => <Slider key={knob.name} knob={knob} value={values[knob.name]} onValue={(n) => (setValues({ ...values, [knob.name]: n }), setCopied(false))} />
  const copy = () => navigator.clipboard.writeText(KNOBS.map((k) => `${k.name}: ${written(k, values[k.name])};`).join('\n')).then(() => setCopied(true), () => {})

  useEffect(() => {
    const follow = matchMedia('(prefers-color-scheme: dark)'), set = () => setDark(follow.matches)
    follow.addEventListener('change', set)
    return () => follow.removeEventListener('change', set)
  }, [])
  // on the whole document, because menus open outside of this page's own element
  useEffect(() => void (root.style.colorScheme = dark ? 'dark' : 'light'), [dark])
  useEffect(() => {
    for (const k of KNOBS) root.style.setProperty(k.name, written(k, values[k.name]))
    try {
      localStorage.setItem(KEPT, JSON.stringify(values))
    } catch {
      // then they last as long as the page is open
    }
  }, [values])
  useEffect(() => void scroller.current?.scrollTo(0, 0), [scene])

  const Behind = SCENES[scene]
  return (
    <>
      <main ref={scroller} className="fixed inset-0 overflow-y-auto overscroll-contain bg-background text-foreground select-none">
        <Behind />
      </main>

      <header className="pointer-events-none fixed inset-x-0 top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] [&>*]:pointer-events-auto">
        <GlassButton className="size-11" title={tr('common.back')} aria-label={tr('common.back')} onClick={leave}><ChevronLeft className="size-7" /></GlassButton>
        <GlassButton className="w-auto min-w-44 flex-col px-5 leading-tight">
          <span className="text-sm font-semibold">Liquid Glass</span>
          <span className="text-2xs"><Speed /></span>
        </GlassButton>
        <GlassGroup className="h-11 justify-self-end px-1">
          <button type="button" className={cn(plain, 'w-11')} title={tr('showcase.glass-adjust')} aria-label={tr('showcase.glass-adjust')} onClick={() => setOpen(open === 'adjust' ? '' : 'adjust')}><Settings2 className="size-5.5" /></button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger className={cn(plain, 'w-11')} title={tr('common.more')} aria-label={tr('common.more')}><Ellipsis className="size-6" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={10}>
              <MenuCheckboxItem checked={dark} onCheckedChange={setDark}>{tr('showcase.glass-dark')}</MenuCheckboxItem>
              <MenuItem onClick={() => setOpen('window')}>{tr('showcase.glass-window')}</MenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </GlassGroup>
      </header>

      {open === 'adjust' && (
        <div className="pointer-events-none fixed inset-x-4 top-[calc(env(safe-area-inset-top)+4.5rem)] z-20 mx-auto max-w-sm">
          <Pane title={tr('showcase.glass-adjust')} onClose={() => setOpen('')}>
            <div className="grid gap-0.5">
              <Segmented label={tr('showcase.glass-adjust')} value={part} options={[{ value: 'glass', label: tr('showcase.glass-ground') }, { value: 'line', label: tr('showcase.glass-line') }, { value: 'glow', label: tr('showcase.glass-glow') }]} onChange={setPart} className="mb-1 bg-(--glass-ink)/8" thumb="bg-(--glass-ink)/15" />
              {(part === 'line' ? LINE : part === 'glow' ? GLOW : GLASS).map(slider)}
              <div className="grid grid-cols-2 gap-2 pt-2 *:h-10 *:rounded-full *:bg-(--glass-ink)/10 *:text-sm *:font-medium">
                <button type="button" onClick={() => setValues(START)}>{tr('common.reset')}</button>
                <button type="button" onClick={() => void copy()}>{tr(copied ? 'showcase.glass-copied' : 'showcase.glass-copy')}</button>
              </div>
            </div>
          </Pane>
        </div>
      )}
      {open === 'window' && (
        <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-30">
          <Pane title={tr('showcase.glass-window')} onClose={() => setOpen('')} className="h-full"><Speed /></Pane>
        </div>
      )}

      <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-10 mx-auto grid max-w-md gap-2.5 px-5 pb-[max(calc(env(safe-area-inset-bottom)-0.25rem),1rem)] [&>*]:pointer-events-auto">
        <GlassGroup className="h-13 justify-start gap-3 pr-2 pl-3">
          <Art plain cover={COVERS[3]} className="size-8 rounded-md" />
          <p className="min-w-0 flex-1 truncate text-sm leading-tight font-semibold">{COVERS[3].title}<span className="block font-normal">{COVERS[3].artist}</span></p>
          <button type="button" className={cn(plain, 'w-11')} aria-label={tr('common.play')}><Play filled className="size-7" /></button>
        </GlassGroup>
        <div className="flex gap-2.5">
          <GlassGroup className="h-15 min-w-0 flex-1 p-1">
            {TABS.map(({ scene: s, name, icon: Icon }) => (
              <button key={s} type="button" aria-pressed={s === scene} onClick={() => setScene(s)} className={cn(plain, 'relative min-w-0 flex-1 flex-col gap-0.5 text-2xs font-medium')}>
                {s === scene && <motion.span layoutId="tab" transition={{ type: 'spring', stiffness: 500, damping: 32 }} className="absolute inset-0 -z-1 rounded-full bg-[light-dark(rgb(0_0_0/0.09),rgb(255_255_255/0.13))]" />}
                <Icon className="size-6" />
                <span className="max-w-full truncate px-1">{tr(name)}</span>
              </button>
            ))}
          </GlassGroup>
          <GlassButton className="size-15" title={tr('common.search')} aria-label={tr('common.search')}><Search className="size-7" /></GlassButton>
        </div>
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>)
