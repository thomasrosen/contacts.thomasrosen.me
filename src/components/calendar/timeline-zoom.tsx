import { MoveHorizontal, ZoomIn, ZoomOut } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'

/** Closer, further away, or everything at once. */
export function TimelineZoom({ onZoom, onAll, className }: { onZoom: (factor: number) => void; onAll: () => void; className?: string }) {
  const { t } = useI18n()
  const button = 'size-12 rounded-full hover:bg-sidebar-accent [&_svg]:size-5!'
  return (
    <div data-slot="timeline-zoom" role="group" className={cn('flex w-fit rounded-full bg-(--float,var(--sidebar)) text-sidebar-foreground shadow-lg dark:ring-1 dark:ring-white/10 dark:ring-inset', className)}>
      <Button variant="ghost" className={button} title={t.timeline.zoomOut} aria-label={t.timeline.zoomOut} onClick={() => onZoom(1 / 2)}>
        <ZoomOut />
      </Button>
      <Button variant="ghost" className={button} title={t.timeline.all} aria-label={t.timeline.all} onClick={onAll}>
        <MoveHorizontal />
      </Button>
      <Button variant="ghost" className={button} title={t.timeline.zoomIn} aria-label={t.timeline.zoomIn} onClick={() => onZoom(2)}>
        <ZoomIn />
      </Button>
    </div>
  )
}
