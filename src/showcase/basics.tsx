import { tr } from '@/i18n'
import { useMemo, useState } from 'react'
import css from '../index.css?raw'
import * as icons from '@/components/icons'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { COLOR_PAIRS } from '@/model/colors'
import { PALETTE } from '@/model/schema'
import { idOf, scan } from './catalog'
import { Replay } from './example'
import picture from './example.webp'
import type { IconType } from '@/components/icons'

/* The pages about what all components have in common. Everything on them is counted in the code. */

const Files = ({ files }: { files: string[] }) => <span className="text-xs text-muted-foreground" title={files.map(idOf).join('\n')}>{tr('showcase.n-files', { n: files.length })}</span>
const Heading = ({ children }: { children: string }) => <h2 className="text-2xl font-semibold">{children}</h2>

// ---------------------------------------------------------------- colours

/** The names behind `--color-…` in index.css: what `bg-…` and `text-…` can be. */
const COLORS = [...new Set([...css.matchAll(/--color-([\w-]+): var\(/g)].map((m) => m[1]))].reverse()
const Swatch = ({ color, name }: { color: string; name: string }) => (
  <div className="grid gap-1.5">
    <div className="h-20 rounded-2xl ring-1 ring-foreground/10" style={{ background: color }} />
    <span className="font-mono text-xs break-all">{name}</span>
  </div>
)
const swatches = 'grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-4'
export function ColorsPage() {
  return (
    <>
      <div className={swatches}>{COLORS.map((c) => <Swatch key={c} color={`var(--${c})`} name={c} />)}</div>
      <Heading>{tr('showcase.persons')}</Heading>
      <div className={swatches}>{COLOR_PAIRS.map((c) => <Swatch key={c.name} color={`linear-gradient(90deg, ${c.vivid} 50%, ${c.muted} 50%)`} name={c.name} />)}</div>
      <Heading>{tr('showcase.categories')}</Heading>
      <div className={swatches}>{PALETTE.map((c) => <Swatch key={c} color={c} name={c} />)}</div>
    </>
  )
}

// ---------------------------------------------------------------- type

const WEIGHTS = { light: 300, normal: 400, medium: 500, semibold: 600, bold: 700 }
const WEIGHT_NAMES = Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]
export function TypePage() {
  // those that grow with what they are in have no size of their own
  const named = scan.texts.filter((t) => !t.size.includes('[')), relative = scan.texts.filter((t) => t.size.includes('['))
  const px = useMemo(() => {
    const probe = document.body.appendChild(document.createElement('span'))
    const all = new Map(named.map(({ size }) => ((probe.className = size), [size, { size: parseFloat(getComputedStyle(probe).fontSize), line: getComputedStyle(probe).lineHeight }])))
    probe.remove()
    return all
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      <div className="grid gap-8">
        {[...named].sort((a, b) => px.get(b.size)!.size - px.get(a.size)!.size).map((t) => (
          <div key={t.size} className="grid gap-2 border-t pt-4">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="font-mono text-sm">{t.size}</span>
              <span className="text-sm text-muted-foreground">{px.get(t.size)!.size} px</span>
              <span className="text-sm text-muted-foreground">{t.count}×</span>
              <Files files={t.files} />
            </div>
            <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
              {WEIGHT_NAMES.filter((w) => t.weights[w]).map((w) => (
                <figure key={w}>
                  <span className={t.size} style={{ fontWeight: WEIGHTS[w] }}>Mira Sommer</span>
                  <figcaption className="mt-1 text-xs text-muted-foreground">{w}, {t.weights[w]}×</figcaption>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Heading>{tr('showcase.relative')}</Heading>
      <div className="grid gap-2">
        {relative.map((t) => <div key={t.size} className="flex flex-wrap items-baseline gap-x-4 border-t pt-2 text-sm"><span className="font-mono">{t.size.slice(6, -1)}</span><span className="text-muted-foreground">{t.count}×</span><span className="text-muted-foreground">{t.files.map(idOf).join(', ')}</span></div>)}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- the icon of the app

/** `npm run app-icon` draws them; where one colour is all there is, only the people stand there. */
export function AppIconPage() {
  return (
    <>
      <div className="flex flex-wrap items-end gap-6">
        {[180, 96, 60, 40, 24, 16].map((size) => (
          <figure key={size} className="grid justify-items-center gap-2">
            <img src="/icon.svg" alt="" style={{ width: size, height: size }} />
            <figcaption className="text-xs text-muted-foreground">{size}</figcaption>
          </figure>
        ))}
      </div>
      <Heading>{tr('showcase.plain')}</Heading>
      <div className="flex flex-wrap items-end gap-6">{['size-28', 'size-12', 'size-6'].map((size) => <icons.UsersThree key={size} filled className={size} />)}</div>
      <Heading>{tr('showcase.devices')}</Heading>
      <div className="flex flex-wrap gap-6">
        {[['iPhone, iPad, Mac', '/apple-touch-icon.png', 'rounded-[22%]'], ['Android', '/icons/maskable.png', 'rounded-full']].map(([name, src, shape]) => (
          <figure key={name} className="grid justify-items-center gap-2">
            <img src={src} alt="" className={cn('size-28', shape)} />
            <figcaption className="text-xs text-muted-foreground">{name}</figcaption>
          </figure>
        ))}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- icons

const ICONS = icons as unknown as Record<string, IconType>
export function IconsPage() {
  const [words, setWords] = useState('')
  const shown = scan.icons.filter((i) => `${i.name} ${ICONS[i.name].symbol}`.toLowerCase().includes(words.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <Input value={words} onChange={(e) => setWords(e.target.value)} placeholder={tr('showcase.search')} aria-label={tr('showcase.search-icons')} className="max-w-72" />
        <span className="text-sm text-muted-foreground">{shown.length} Material Symbols</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
        {shown.map(({ name, count, files }) => {
          const Icon = ICONS[name]
          return (
            <a key={name} href={`https://fonts.google.com/icons?selected=Material+Symbols+Rounded:${Icon.symbol}`} target="_blank" rel="noreferrer" title={files.map(idOf).join('\n')} className="grid justify-items-center gap-2 rounded-2xl border p-4 text-center hover:bg-muted">
              <span className="flex gap-2"><Icon className="size-7" />{Icon.canFill && <Icon filled className="size-7" />}</span>
              <span className="text-sm break-all">{name}</span>
              <span className="font-mono text-2xs break-all text-muted-foreground">{Icon.symbol}, {count}×</span>
            </a>
          )
        })}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- animations

export function AnimationsPage() {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {scan.motions.filter((m) => m.name !== 'cal-fade').map((m) => (
        <section key={m.name} className="grid min-w-0 content-start gap-2">
          <Replay moves>
            <div className="flex h-32 items-center justify-center">
              <img src={picture} alt="" className={cn('h-24 w-36 rounded-2xl object-cover', !m.css && m.name, !m.css && m.name.startsWith('animate-in') && 'duration-500')} style={m.css ? { animation: `${m.name} 900ms ease-out both` } : undefined} />
            </div>
          </Replay>
          <h2 className="font-mono text-sm break-words">{m.name}</h2>
          <Files files={m.files} />
        </section>
      ))}
    </div>
  )
}
