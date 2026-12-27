import '@/index.css'
import './page.css'
import { motion } from 'motion/react'
import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Segmented } from '@/components/calendar/segmented'
import { Glass, GlassTrial, type GlassKind } from '@/components/glass/Glass'
import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { GlassMenuContent } from '@/components/glass/GlassMenu'
import { ChevronLeft, Ellipsis, Images, Music, Play, Search, Settings2, StickyNote, Users, X } from '@/components/icons'
import { DropdownMenu, DropdownMenuTrigger, MenuCheckboxItem, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@/components/ui/menu'
import { number, tr, type Key } from '@/i18n'
import { cn } from '@/lib/utils'
import { Art, COVERS } from './covers'
import { LOOKS } from './looks'
import { SCENES } from './scenes'

/*
 * /components/glass/: tries out what the buttons above and below could look like. A tap on the
 * background changes the look, everything else stays where it is.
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

type Values = { blur: number; cover: number }
const START: Record<'light' | 'dark', Record<GlassKind, Values>> = {
  light: { clear: { blur: 2, cover: 50 }, dense: { blur: 14, cover: 76 } },
  dark: { clear: { blur: 2, cover: 69 }, dense: { blur: 14, cover: 80 } },
}
/** How well text can be read in the worst case: over plain black in the light, over plain white in the dark. */
function contrast(dark: boolean, cover: number) {
  const c = cover / 100, shown = dark ? 55 * c + 255 * (1 - c) : 250 * c, x = shown / 255
  const light = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  return dark ? 1.05 / (light + 0.05) : (light + 0.05) / 0.05
}

const Slider = ({ label, shown, ...props }: { label: string; shown: string; value: number; min: number; max: number; onValue: (n: number) => void }) => {
  const { onValue, ...rest } = props
  return (
    <label className="grid gap-1 text-sm">
      <span className="flex justify-between">{label}<span className="tabular-nums">{shown}</span></span>
      <input type="range" {...rest} onChange={(e) => onValue(e.target.valueAsNumber)} className="h-8 w-full accent-(--glass-ink)" />
    </label>
  )
}

/** A window of glass. */
const Pane = ({ title, onClose, className, children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) => (
  <motion.section aria-label={title} initial={{ scale: 0.85, y: 40 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 26 }} className={cn('pointer-events-auto relative isolate rounded-4xl p-5 text-(--glass-ink)', className)}>
    <Glass kind="dense" />
    <header className="flex items-center justify-between pb-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <GlassButton title={tr('common.close')} aria-label={tr('common.close')} onClick={onClose}><X className="size-5" /></GlassButton>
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
  const [at, setAt] = useState(0), [scene, setScene] = useState<Scene>('music')
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [open, setOpen] = useState<'' | 'adjust' | 'window'>(''), [speed, setSpeed] = useState(false)
  const [values, setValues] = useState(START), [kind, setKind] = useState<GlassKind>('clear')
  const scroller = useRef<HTMLElement>(null)
  const look = LOOKS[at], mode = dark ? 'dark' : 'light', now = values[mode][kind]
  const next = () => setAt((at + 1) % LOOKS.length)
  const change = (x: Partial<Values>) => setValues({ ...values, [mode]: { ...values[mode], [kind]: { ...now, ...x } } })

  useEffect(() => {
    const follow = matchMedia('(prefers-color-scheme: dark)'), set = () => setDark(follow.matches)
    follow.addEventListener('change', set)
    return () => follow.removeEventListener('change', set)
  }, [])
  // on the whole document, because menus open outside of this page's own element
  useEffect(() => {
    root.style.colorScheme = mode
    root.style.setProperty('--glass-ink', look.ink ?? 'light-dark(#000, #fff)')
    root.style.setProperty('--glass-bright', dark ? '1.2' : '1')
    root.toggleAttribute('data-flat', !!look.flat)
    for (const k of ['clear', 'dense'] as const) {
      root.style.setProperty(`--glass-${k}-blur`, `${values[mode][k].blur}px`)
      root.style.setProperty(`--glass-${k}-${mode}`, String(values[mode][k].cover / 100))
    }
  }, [dark, mode, look, values])
  useEffect(() => void scroller.current?.scrollTo(0, 0), [scene])

  const Behind = SCENES[scene]
  return (
    <GlassTrial value={look}>
      <main ref={scroller} onClick={next} className="fixed inset-0 overflow-y-auto overscroll-contain bg-background text-foreground select-none">
        <Behind />
      </main>

      <header className="pointer-events-none fixed inset-x-0 top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] [&>*]:pointer-events-auto">
        <GlassButton title={tr('common.back')} aria-label={tr('common.back')} onClick={leave}><ChevronLeft className="size-7" /></GlassButton>
        <GlassButton aria-live="polite" className="h-11 w-auto min-w-44 flex-col px-5 leading-tight" onClick={next}>
          <span className="text-sm font-semibold">{tr(look.name)}</span>
          <span className="text-2xs">{speed ? <Speed /> : tr('showcase.glass-of', { at: at + 1, all: LOOKS.length })}</span>
        </GlassButton>
        <GlassGroup className="h-11 justify-self-end px-1">
          <button type="button" className={cn(plain, 'w-11')} title={tr('showcase.glass-adjust')} aria-label={tr('showcase.glass-adjust')} onClick={() => setOpen(open === 'adjust' ? '' : 'adjust')}><Settings2 className="size-5.5" /></button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger className={cn(plain, 'w-11')} title={tr('common.more')} aria-label={tr('common.more')}><Ellipsis className="size-6" /></DropdownMenuTrigger>
            <GlassMenuContent align="end" sideOffset={10}>
              <MenuRadioGroup value={look.id} onValueChange={(id) => setAt(LOOKS.findIndex((l) => l.id === id))}>
                {LOOKS.map((l) => <MenuRadioItem key={l.id} value={l.id}>{tr(l.name)}</MenuRadioItem>)}
              </MenuRadioGroup>
              <MenuSeparator />
              <MenuCheckboxItem checked={dark} onCheckedChange={setDark}>{tr('showcase.glass-dark')}</MenuCheckboxItem>
              <MenuCheckboxItem checked={speed} onCheckedChange={setSpeed}>{tr('showcase.glass-count')}</MenuCheckboxItem>
              <MenuSeparator />
              <MenuItem onClick={() => setOpen('window')}>{tr('showcase.glass-window')}</MenuItem>
            </GlassMenuContent>
          </DropdownMenu>
        </GlassGroup>
      </header>

      {open === 'adjust' && !look.surface && (
        <div className="pointer-events-none fixed inset-x-4 top-[calc(env(safe-area-inset-top)+4.5rem)] z-20 mx-auto max-w-sm">
          <Pane title={tr('showcase.glass-adjust')} onClose={() => setOpen('')}>
            <div className="grid gap-3">
              <Segmented label={tr('showcase.glass-adjust')} value={kind} options={[{ value: 'clear', label: tr('showcase.glass-buttons') }, { value: 'dense', label: tr('showcase.glass-menus') }]} onChange={setKind} className="bg-(--glass-ink)/8" thumb="bg-(--glass-ink)/15" />
              <Slider label={tr('showcase.glass-blur')} shown={number(now.blur)} value={now.blur} min={0} max={30} onValue={(blur) => change({ blur })} />
              <Slider label={tr('showcase.glass-cover')} shown={tr('showcase.glass-percent', { value: now.cover })} value={now.cover} min={0} max={100} onValue={(cover) => change({ cover })} />
              <p className="flex justify-between text-sm">{tr('showcase.glass-contrast')}<span className="tabular-nums">{number(contrast(dark, now.cover), 1)} : 1</span></p>
              <button type="button" className="h-11 rounded-full bg-(--glass-ink)/10 text-sm font-medium" onClick={() => setValues(START)}>{tr('common.reset')}</button>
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
    </GlassTrial>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>)
