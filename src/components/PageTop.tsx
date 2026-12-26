import type { ReactNode } from 'react'
import type { IconType } from '@/components/icons'

/** The top of a page in the panel, in the middle: a picture or an icon, what sort of thing it is, its name, and more below. */
export function PageTop({ picture, icon: Icon, kind, title, children }: { picture?: ReactNode; icon?: IconType; kind?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
      {picture ??
        (Icon && (
          <span className="flex size-16 items-center justify-center rounded-full bg-background text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10">
            <Icon className="size-7" />
          </span>
        ))}
      {kind && <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{kind}</p>}
      <h2 className={kind ? 'text-2xl font-semibold tracking-tight' : 'mt-2 text-2xl font-semibold tracking-tight'}>{title}</h2>
      {children}
    </div>
  )
}
