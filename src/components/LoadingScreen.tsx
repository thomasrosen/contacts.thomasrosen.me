import type { ReactNode } from 'react'
import { UsersThree } from '@/components/icons'

/** How far something is, `progress` from 0 to 1; in the colour of the text around it. */
export const ProgressBar = ({ progress, label, wide }: { progress: number; /** what is going on, for screen readers */ label: string; /** as wide as there is room */ wide?: boolean }) => (
  <div className="splash-bar" style={wide ? { width: '100%' } : undefined} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
    <i style={{ '--done': progress } as React.CSSProperties} />
  </div>
)

/**
 * The app is busy with itself: the people of the app icon above a bar, over everything. While the app
 * starts, the same picture stands in index.html (scripts/boot.ts).
 */
export function LoadingScreen({ progress, label, children }: { progress: number; label: string; children?: ReactNode }) {
  return (
    <div className="splash">
      <div className="splash-box">
        <UsersThree filled className="splash-icon" />
        <ProgressBar progress={progress} label={label} />
        {children && <div className="splash-more">{children}</div>}
      </div>
    </div>
  )
}
