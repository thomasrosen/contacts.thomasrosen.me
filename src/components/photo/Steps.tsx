import { GlassButton } from '@/components/glass/GlassButton'
import { locale, tr } from '@/i18n'
import { Check, CloudUpload, FileText, Loader, Map as MapIcon, ReceiptLong, Scan, ScanFace, ScanText, type IconType } from '@/components/icons'
import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { usePrintsVersion } from '@/model/faceMatch'
import { stepsLeft, useFaceScan, type StepKey } from '@/model/faceScan'
import { hasPicture, type Media } from '@/model/media'
import { library, useMediaVersion, useUpload, useUploads } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'

/*
 * What happens to new photos by itself: they are uploaded, then the app looks for people on them,
 * compares their faces, finds out what else is on them, cuts out documents, reads receipts and finds where maps belong. A small button shows that something is left to do, a tap what it is;
 * it goes away when everything is done.
 */

const STEPS: Record<StepKey, { label: string; icon: IconType }> = {
  faces: { label: tr('photoSteps.find-persons'), icon: Scan },
  compare: { label: tr('photoSteps.compare-faces'), icon: ScanFace },
  see: { label: tr('photoSteps.read-content'), icon: ScanText },
  paper: { label: tr('photoSteps.cut-document'), icon: FileText },
  booking: { label: tr('photoSteps.read-receipt'), icon: ReceiptLong },
  map: { label: tr('photoSteps.place-map'), icon: MapIcon },
}

/** A ring that fills up, in the color of the text around it. */
function Circle({ part, className }: { part: number; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn('-rotate-90', className)} fill="none" stroke="currentColor" strokeWidth="3">
      <circle cx="10" cy="10" r="8" opacity="0.3" />
      <circle cx="10" cy="10" r="8" strokeLinecap="round" strokeDasharray={`${Math.max(0.04, part) * 50.3} 50.3`} className="transition-[stroke-dasharray]" />
    </svg>
  )
}

/** How far the upload of a file is, on its picture; nothing when it is done. */
export function UploadRing({ id, className }: { id: string; className?: string }) {
  const part = useUpload(id)
  if (part === undefined) return null
  return (
    <span className={cn('flex size-6 items-center justify-center rounded-full bg-black/55 text-white', className)} title={tr('steps.uploaded', { n: Math.round(part * 100) })}>
      <Circle part={part} className="size-4" />
    </span>
  )
}

const listenOnline = (f: () => void) => {
  addEventListener('online', f)
  addEventListener('offline', f)
  return () => {
    removeEventListener('online', f)
    removeEventListener('offline', f)
  }
}
const useOnline = () => useSyncExternalStore(listenOnline, () => navigator.onLine)

const Row = ({ icon: Icon, label, children }: { icon: IconType; label: string; children: ReactNode }) => (
  <li className="flex h-9 items-center gap-3 px-1.5">
    <Icon className="size-4.5 shrink-0 text-muted-foreground" />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    <span className="flex shrink-0 items-center gap-2 text-muted-foreground tabular-nums">{children}</span>
  </li>
)
const Done = () => <Check className="size-4.5 text-[#34C759]" bold aria-label={tr('common.done')} />
const count = (n: number) => n.toLocaleString(locale)

/** Next to "Hinzufügen": how far all uploads are, and in how many photos people are still looked for. */
export function StepsButton({ className }: { className?: string }) {
  const { mainView } = useApp()
  const { left, total, part } = useUploads(), online = useOnline(), sending = left > 0
  const media = useMediaVersion(), prints = usePrintsVersion(), texts = useMediaTexts()
  const busy = useFaceScan((s) => !!s.now)
  const photos = mainView === 'photos'
  const open = useMemo(() => {
    const n: Record<StepKey, number> = { faces: 0, compare: 0, see: 0, paper: 0, booking: 0, map: 0 }
    if (photos || sending) for (const m of library().live) for (const s of stepsLeft(m)) if (s.here) n[s.key]++
    return n
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, prints, texts, photos, sending])
  const steps = (Object.keys(STEPS) as StepKey[]).filter((k) => open[k])
  if (!left && !(photos && steps.length)) return null
  const title = left ? tr('photoSteps.n-files-uploading', { left: count(left), n: left }) : tr('photoSteps.searching-photos')
  return (
    <Popover>
      <PopoverTrigger render={<GlassButton />} className={cn('size-(--ctl)', className)} title={title} aria-label={title}>
        {left ? <Circle part={part} className="size-5.5 text-[#0a84ff]" /> : <ScanFace className={cn('size-5.5', busy && 'animate-pulse')} />}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-76">
        <ul>
          <Row icon={CloudUpload} label={tr('common.upload')}>
            {left ? (
              <>
                {!online && tr('photoSteps.offline-n')} {count(total - left)} / {count(total)}
              </>
            ) : (
              <Done />
            )}
          </Row>
          {steps.map((k) => (
            <Row key={k} icon={STEPS[k].icon} label={STEPS[k].label}>
              {tr('photoSteps.n-left', { x: count(open[k]) })}
            </Row>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** The same for the open photo, among its other buttons. */
export function PhotoStepsButton({ m }: { m: Media }) {
  const sent = useUpload(m.id), online = useOnline()
  usePrintsVersion()
  useMediaTexts()
  const now = useFaceScan((s) => (s.now?.id === m.id ? s.now.step : ''))
  // on its way from another device
  const away = sent === undefined && !m.ready
  const steps = stepsLeft(m)
  if (sent === undefined && !away && !steps.length) return null
  const up = sent !== undefined || away
  const title = up ? tr('common.uploading') : tr('photoSteps.searching')
  return (
    <Popover>
      <PopoverTrigger title={title} aria-label={title}>
        {up ? <Circle part={sent ?? 0} className="text-[#0a84ff]" /> : <ScanFace className={cn(now && 'animate-pulse')} />}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-76">
        <ul>
          <Row icon={CloudUpload} label={tr('common.upload')}>
            {away ? tr('photoSteps.other-device') : sent === undefined ? <Done /> : !online ? tr('common.offline') : sent ? `${Math.round(sent * 100)} %` : tr('photoSteps.to-come')}
          </Row>
          {hasPicture(m) &&
            (Object.keys(STEPS) as StepKey[]).map((k) => {
              const step = steps.find((s) => s.key === k)
              // compared only once people are found; not every device does it. And few pictures are documents or maps
              if (!step && (k === 'compare' || k === 'paper' || k === 'booking' || k === 'map')) return null
              return (
                <Row key={k} icon={STEPS[k].icon} label={STEPS[k].label}>
                  {!step ? <Done /> : now === (k === 'compare' ? 'faces' : k) ? <Loader className="size-4.5 animate-spin" aria-label={tr('photoSteps.running')} /> : step.here ? tr('photoSteps.to-come') : tr('photoSteps.on-computer')}
                </Row>
              )
            })}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
