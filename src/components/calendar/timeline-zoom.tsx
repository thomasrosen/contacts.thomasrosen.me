import { GlassGroup } from '@/components/glass/GlassButton'
import { MoveHorizontal, ZoomIn, ZoomOut } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'

/** Closer, further away, or everything at once. */
export function TimelineZoom({ onZoom, onAll, className }: { onZoom: (factor: number) => void; onAll: () => void; className?: string }) {
  const { t } = useI18n()
  const button = 'size-12 rounded-full hover:bg-sidebar-accent [&_svg]:size-5!'
  return (
    <GlassGroup data-slot="timeline-zoom" role="group" className={cn('w-fit', className)}>
      <Button variant="ghost" className={button} title={t.timeline.zoomOut} aria-label={t.timeline.zoomOut} onClick={() => onZoom(1 / 2)}>
        <ZoomOut />
      </Button>
      <Button variant="ghost" className={button} title={t.timeline.all} aria-label={t.timeline.all} onClick={onAll}>
        <MoveHorizontal />
      </Button>
      <Button variant="ghost" className={button} title={t.timeline.zoomIn} aria-label={t.timeline.zoomIn} onClick={() => onZoom(2)}>
        <ZoomIn />
      </Button>
    </GlassGroup>
  )
}
