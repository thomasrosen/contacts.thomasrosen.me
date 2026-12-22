import { Check, Copy, MessageCircle } from 'lucide-react'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../components/calendar/calendar.css'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useFixedPage } from '@/components/calendar/lib/use-pinch'
import { cn } from '@/lib/utils'
import { EVENTS, SOURCES } from './data'
import { DemoCalendar } from './demo-calendar'
import type { Specimen } from './specimen-parts'
import { SPECIMENS } from './specimens'

const KEY = 'calendar-comments'
const load = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

function Item({ item, comment, onComment }: { item: Specimen; comment: string; onComment: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const id = `c${item.nr}`
  return (
    <section id={id} className={cn('scroll-mt-4 overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10', item.wide && 'xl:col-span-2')}>
      <header className="flex items-center gap-2.5 px-4 pt-3">
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-foreground px-1.5 text-xs font-semibold text-background tabular-nums">{item.nr}</span>
        <h3 className="font-medium">{item.name}</h3>
        {item.base?.map((b) => (
          <Badge key={b} variant="secondary">
            {b}
          </Badge>
        ))}
        <Button variant="ghost" size="icon" className={cn('ml-auto rounded-full', comment && 'text-primary')} aria-label={`Comment on ${item.name}`} aria-expanded={open || !!comment} onClick={() => setOpen(!open)}>
          <MessageCircle className={cn(comment && 'fill-current')} />
        </Button>
      </header>
      <div className="overflow-x-auto p-4">
        <DemoCalendar events={EVENTS} sources={SOURCES}>
          <item.Demo />
        </DemoCalendar>
      </div>
      {(open || comment) && (
        <div className="border-t p-3">
          <Textarea autoFocus={open} value={comment} placeholder="Comment" aria-label={`Comment on ${item.name}`} className="border-0 bg-muted/60 text-base shadow-none" onChange={(e) => onComment(e.target.value)} />
        </div>
      )}
    </section>
  )
}

function Gallery() {
  useFixedPage()
  const [comments, setComments] = useState(load)
  const [copied, setCopied] = useState(false)
  const items = SPECIMENS.flatMap((g) => g.items)
  const written = items.filter((i) => comments[i.file]?.trim())
  const comment = (file: string, text: string) => {
    const next = { ...comments, [file]: text }
    setComments(next)
    localStorage.setItem(KEY, JSON.stringify(next))
  }
  const copy = async () => {
    await navigator.clipboard.writeText(written.map((i) => `${i.nr} ${i.name}: ${comments[i.file].trim()}`).join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="h-full overflow-y-auto scroll-smooth bg-muted dark:bg-background">
      <div className="mx-auto flex max-w-[90rem] items-start gap-6 px-(--edge-l) pt-[calc(var(--edge-t)+0.5rem)] pb-24">
        <nav className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] w-52 shrink-0 overflow-y-auto rounded-2xl bg-background p-2 shadow-xs ring-1 ring-black/5 lg:block dark:ring-white/10">
          {SPECIMENS.map((g) => (
            <div key={g.title} className="mb-2">
              <h2 className="px-2 py-1 text-xs font-medium text-muted-foreground">{g.title}</h2>
              {g.items.map((i) => (
                <a key={i.nr} href={`#c${i.nr}`} className="flex gap-2 rounded-lg px-2 py-1 text-sm hover:bg-muted">
                  <span className="w-5 text-right text-muted-foreground tabular-nums">{i.nr}</span> {i.name}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <main className="min-w-0 flex-1">
          <h1 className="mb-4 px-1 text-2xl font-semibold tracking-tight">Components</h1>
          {SPECIMENS.map((g) => (
            <div key={g.title} className="mb-8">
              <h2 className="mb-2 px-1 text-sm font-medium text-muted-foreground">{g.title}</h2>
              <div className="grid items-start gap-4 xl:grid-cols-2">
                {g.items.map((i) => (
                  <Item key={i.nr} item={i} comment={comments[i.file] ?? ''} onComment={(t) => comment(i.file, t)} />
                ))}
              </div>
            </div>
          ))}
        </main>
      </div>
      {written.length > 0 && (
        <Button className="cal-pop fixed right-(--edge-r) bottom-(--edge-b) h-12 rounded-full px-5 text-base shadow-lg" onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : `Copy ${written.length}`}
        </Button>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
)
