import releases from 'virtual:changelog'
import { Database, Files, Shield, Sparkles, X } from '@/components/icons'
import { ORDER, tr } from '@/i18n'
import { bestOf } from '@/i18n/locale'
import { stampText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { byArea, type Area, type Release, type Said } from '@/model/changelog'
import { VERSION } from '@/version'
import { MAIN_VIEWS } from './MainViewSwitch'
import { Notice } from './Notice'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

const REPO = 'https://github.com/thomasrosen/contacts.thomasrosen.me'
const said = (text: Said) => text[bestOf(ORDER, Object.keys(text)) ?? '']
/** The views are called what they are called everywhere. */
const areaOf = (area: Area) =>
  // it is about notes and recipes too
  area === 'documents' ? { title: tr('common.files'), icon: Files } : MAIN_VIEWS.find((v) => v.key === area) ?? { security: { title: tr('changelog.security'), icon: Shield }, server: { title: tr('servers.server'), icon: Database } }[area as string] ?? { title: tr('changelog.general'), icon: Sparkles }

/** What is new in one version: a sentence, then the changes by what they are about. */
export function ReleaseNotes({ release, className }: { release: Release; className?: string }) {
  const { version, at, commit, summary, breaking } = release
  return (
    <article className={cn('grid gap-3 rounded-2xl p-4 text-left text-sm', className)}>
      <header>
        <h3 className="text-lg font-semibold tabular-nums">{tr('changelog.version', { version })}</h3>
        {at && (
          <p className="text-xs text-muted-foreground tabular-nums">
            {stampText(at)}
            {commit && (
              <>
                {' · '}
                <a className="font-mono underline-offset-2 hover:underline" href={`${REPO}/commit/${commit}`} target="_blank" rel="noreferrer" title={tr('changelog.commit')}>
                  {commit.slice(0, 7)}
                </a>
              </>
            )}
          </p>
        )}
      </header>
      <p>{said(summary)}</p>
      {breaking && <Notice>{said(breaking)}</Notice>}
      {byArea(release).map(({ area, texts }) => {
        const { title, icon: Icon } = areaOf(area)
        return (
          <section key={area}>
            <h4 className="flex items-center gap-2 font-medium">
              <Icon className={cn('size-4.5 shrink-0', area === 'security' ? 'text-green-600 dark:text-green-400' : 'text-muted-foreground')} /> {title}
            </h4>
            <ul className="mt-1 ml-6.5 grid list-disc gap-1 pl-4 text-muted-foreground marker:text-muted-foreground/60">
              {texts.map((text) => (
                <li key={said(text)} className="wrap-anywhere">
                  {said(text)}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </article>
  )
}

/** Developer tools: every version up to this one. */
export function ChangelogDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('changelog.title')}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('changelog.title')}
          subtitle={tr('changelog.version', { version: VERSION })}
        />
        <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-3 pb-4 select-text">
          {releases.map((r) => (
            // rows out of sight cost nothing
            <ReleaseNotes key={r.version} release={r} className="bg-background shadow-xs ring-1 ring-black/5 [contain-intrinsic-size:auto_16rem] [content-visibility:auto] dark:ring-white/10" />
          ))}
        </div>
      </div>
    </SheetDialog>
  )
}
