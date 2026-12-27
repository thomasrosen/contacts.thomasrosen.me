import { GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { Check, Loader, Pause, Play, X } from '@/components/icons'
import { cn } from '@/lib/utils'
import { roundButton } from '../MainViewSwitch'
import { DropNote } from '../DropFrame'
import { pauseRecording, stopRecording, useRecording } from './add'
import { timeText } from './format'

/** While something is recorded: how long and how loud, over everything else, so that the app can be used meanwhile. */
export function Recorder() {
  const { state, seconds, level, error } = useRecording()
  if (error) return <DropNote error text={error} className="fixed bottom-[calc(1rem+var(--safe-b,0px))] left-1/2 w-max -translate-x-1/2" onClose={() => useRecording.setState({ error: '' })} />
  if (!state) return null
  const busy = state === 'asking' || state === 'saving'
  return (
    <GlassGroup role="status" aria-label={tr('common.recording')} className="fixed bottom-[calc(5rem+var(--safe-b,0px))] left-1/2 z-60 -translate-x-1/2 gap-2 p-1.5">
      <button className={cn(roundButton, 'hover:bg-sidebar-accent')} title={tr('recorder.discard')} aria-label={tr('recorder.discard')} disabled={busy} onClick={() => stopRecording(false)}>
        <X className="size-5" />
      </button>
      <span className="relative flex size-4 items-center justify-center">
        <span className="absolute size-4 rounded-full bg-red-500/40 transition-transform duration-100" style={{ transform: `scale(${1 + level * 1.6})` }} />
        <span className={cn('size-3 rounded-full', state === 'on' ? 'bg-red-500' : 'bg-muted-foreground')} />
      </span>
      <span className="w-16 text-center text-lg font-semibold tabular-nums">{timeText(seconds)}</span>
      <button className={cn(roundButton, 'hover:bg-sidebar-accent')} title={state === 'paused' ? tr('common.next') : tr('common.pause')} aria-label={state === 'paused' ? tr('common.next') : tr('common.pause')} disabled={busy} onClick={pauseRecording}>
        {state === 'paused' ? <Play className="size-5" /> : <Pause className="size-5" />}
      </button>
      <button className={cn(roundButton, 'bg-red-500 text-white hover:bg-red-600')} title={tr('common.done')} aria-label={tr('common.done')} disabled={busy} onClick={() => stopRecording(true)}>
        {busy ? <Loader className="size-5 animate-spin" /> : <Check className="size-5" />}
      </button>
    </GlassGroup>
  )
}
