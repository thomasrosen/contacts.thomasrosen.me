import { tr } from '@/i18n'
import { Film, ImagePlus, X } from '@/components/icons'
import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { LENSES, type Lens } from './frame'
import type { Photo } from './photos'

const Thumb = ({ photo }: { photo: Photo }) => <img src={photo.url} alt="" loading="lazy" className="aspect-square size-full rounded-lg object-cover" />

const PAGES = [
  { href: '/3d/', title: tr('scene.title-photos'), link: tr('scene.link-photos') },
  { href: '/3d/video/', title: tr('scene.title-video'), link: tr('scene.link-video') },
  { href: '/3d/gruppen/', title: tr('scene.title-groups'), link: tr('scene.link-groups') },
  { href: '/3d/ki/', title: tr('scene.title-ai'), link: tr('scene.link-ai') },
  { href: '/3d/zeit/', title: tr('scene.title-timed'), link: tr('scene.link-timed') },
]

/** The page before anything is computed; photos and videos can be dropped anywhere on it. */
export function PickPage({ href, supported, reading, onAdd, children }: { href: string; supported: boolean; reading?: string; onAdd: (files: File[]) => void; children: ReactNode }) {
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null), video = href === '/3d/video/'
  return (
    <main
      className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-40"
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (!reading) onAdd([...e.dataTransfer.files])
      }}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">{PAGES.find((p) => p.href === href)!.title}</h1>
        <nav className="flex gap-4 text-sm">
          {PAGES.filter((p) => p.href !== href).map((p) => (
            <a key={p.href} href={p.href} className="underline-offset-4 hover:underline">{p.link}</a>
          ))}
        </nav>
      </header>
      {!supported && <p role="alert" className="rounded-2xl bg-destructive/10 p-4 text-destructive">{tr('scene.no-webgpu')}</p>}
      <button type="button" disabled={!!reading} onClick={() => picker.current?.click()} className={cn('flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:bg-muted/60', over && 'border-primary bg-muted')}>
        {video ? <Film className="size-8 text-muted-foreground" /> : <ImagePlus className="size-8 text-muted-foreground" />}
        <span className="font-medium tabular-nums" aria-live="polite">{reading ?? (video ? tr('scene.video-add') : tr('scene.media-add'))}</span>
        <span className="text-sm text-muted-foreground">{tr('scene.stay-here')}</span>
      </button>
      <input ref={picker} type="file" accept={video ? 'video/*' : 'image/*,video/*'} multiple hidden onChange={(e) => {
        onAdd([...(e.target.files ?? [])])
        e.target.value = ''
      }} />
      {children}
    </main>
  )
}

/** Photos side by side; with `onRemove`, each can be taken out. */
export function PhotoGrid({ photos, onRemove, wrap }: { photos: Photo[]; onRemove?: (photo: Photo) => void; wrap?: (photo: Photo, index: number, thumb: ReactNode) => ReactNode }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1.5">
      {photos.map((p, i) => (
        <li key={p.id} className="group relative">
          {wrap ? wrap(p, i, <Thumb photo={p} />) : <Thumb photo={p} />}
          {onRemove && (
            <button type="button" aria-label={tr('scene.photo-remove', { x: i + 1 })} className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" onClick={() => onRemove(p)}>
              <X className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Only asked for photos that do not say it themselves. */
export function LensPicker({ photos, value, onChange }: { photos: Photo[]; value: Lens; onChange: (lens: Lens) => void }) {
  if (photos.every((p) => p.lens)) return null
  return (
    <label className="flex items-center gap-3 text-sm font-medium">
      {tr('scene.lens')}
      <select value={value} onChange={(e) => onChange(e.target.value as Lens)} className="h-9 rounded-full border bg-background px-3 text-base font-normal md:text-sm">
        {LENSES.map((l) => (
          <option key={l.value} value={l.value}>{l.label}</option>
        ))}
      </select>
    </label>
  )
}

export function Bar({ label, part, className }: { label: string; part: number; className?: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className={cn('h-1.5 w-full overflow-hidden rounded-full bg-foreground/10', className)}>
      <div className="h-full rounded-full bg-current transition-[width] duration-500" style={{ width: `${part * 100}%` }} />
    </div>
  )
}

/** The photos below the scene: a click goes to where one was taken. */
export function PhotoStrip({ photos, placed, shown, onShow }: { photos: Photo[]; placed: Set<string>; shown?: string; onShow: (photo: Photo) => void }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto py-1">
      {photos.map((p, i) => (
        <button key={p.id} type="button" disabled={!placed.has(p.id)} aria-label={tr('scene.photo-n', { x: i + 1 })} aria-pressed={shown === p.id} title={placed.has(p.id) ? undefined : tr('scene.does-not-fit')} onClick={() => onShow(p)} className="shrink-0 rounded-md ring-white transition disabled:opacity-25 disabled:grayscale aria-pressed:ring-2">
          <img src={p.url} alt="" className="size-12 rounded-md object-cover" />
        </button>
      ))}
    </div>
  )
}
