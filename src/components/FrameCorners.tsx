import { cn } from '@/lib/utils'

/** Phone: an open photo or file lies over the sheet it was opened from (z-41, App.tsx), and so over the corners of the frame. */
export const OVER_SHEET = 'z-42'
/** Those corners once more, coming and going with what lies over them (`.app-corners` in index.css). */
export const FrameCorners = ({ className }: { className?: string }) => <div aria-hidden className={cn('app-corners', className)} />
