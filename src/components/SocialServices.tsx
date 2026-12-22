import { Check, ChevronDown, Plus, Settings2, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { createSocialService, getThing, liveSocialServices, liveThings, propsOf, propValue, setProp, setVal, softDeleteThing } from '@/model/ops'
import { fillTemplate, LANG_GROUP, parseTemplate, readUrl, USER_GROUP } from '@/model/profileTemplate'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { WrapInput } from './WrapInput'

const EXAMPLE_USER = 'benutzername'

/** How many entries (of people and organisations) use this service. */
function usage(doc: Y.Doc, label: string) {
  const l = label.trim().toLowerCase()
  if (!l) return 0
  let n = 0
  for (const kind of [KIND.person, KIND.org]) {
    for (const [, t] of liveThings(doc, kind)) {
      for (const [, p] of propsOf(t, 'social')) if (String(p.get('label') ?? '').trim().toLowerCase() === l && propValue(p).trim()) n++
    }
  }
  return n
}

/** Renaming a service renames the entries that use it, so they keep their link. */
function renameEntries(doc: Y.Doc, user: string, from: string, to: string) {
  const f = from.trim().toLowerCase()
  if (!f || !to.trim() || f === to.trim().toLowerCase()) return
  doc.transact(() => {
    for (const kind of [KIND.person, KIND.org]) {
      for (const [, t] of liveThings(doc, kind)) {
        for (const [pid, p] of propsOf(t, 'social')) if (String(p.get('label') ?? '').trim().toLowerCase() === f) setProp(doc, user, t, pid, 'label', to.trim())
      }
    }
  })
}

/**
 * Label of a social entry: a real dropdown, pick one of the address book's services (like the
 * categories), with "new" and "manage" entries. A label no longer among them stays shown.
 */
export function SocialServicePicker({ value, onChange }: { value: string; onChange: (label: string) => void }) {
  const { doc, user, openSocialServices } = useApp()
  const [creating, setCreating] = useState(false)
  const services = liveSocialServices(doc)
  const known = services.some((s) => s.label === value)
  const item = (label: string, key: string) => (
    <DropdownMenuItem key={key} onClick={() => onChange(label)}>
      <span className="flex-1 truncate">{label}</span>
      {label === value && <Check />}
    </DropdownMenuItem>
  )
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="mt-0.5 flex w-24 shrink-0 items-center gap-0.5 py-1 text-left text-sm text-primary outline-none hover:opacity-80"
          title="Dienst auswählen"
        >
          <span className={cn('truncate', !value && 'text-primary/50')}>{value || 'Auswählen'}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="start">
          {services.map((s) => item(s.label, s.id))}
          {value && !known && item(value, 'current')}
          {!services.length && !value && <p className="px-2 py-1.5 text-xs text-muted-foreground">Noch keine Vorlagen.</p>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCreating(true)}>
            <Plus /> Neue Vorlage…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={openSocialServices}>
            <Settings2 /> Vorlagen verwalten…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewSocialServiceDialog
        open={creating}
        onOpenChange={setCreating}
        onCreate={(label, url) => {
          createSocialService(doc, user, label, url)
          onChange(label)
        }}
      />
    </>
  )
}

const GROUP_COLORS: Record<string, string> = {
  U: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  L: 'bg-amber-500/20 text-amber-800 dark:text-amber-300',
}
const GROUP_NAMES: [string, string, string][] = [
  ['U', 'Benutzername', USER_GROUP],
  ['L', 'Sprache', LANG_GROUP],
]

/** The template as typed: plain text as it is, the patterns coloured by what they stand for. */
function TemplateText({ template }: { template: string }) {
  return parseTemplate(template).parts.map((p, i) =>
    p.type === 'text' ? (
      <span key={i}>{p.raw}</span>
    ) : (
      <span key={i} className={cn('rounded-sm [box-decoration-break:clone]', GROUP_COLORS[p.name] ?? 'bg-destructive/15 text-destructive')}>
        {p.raw}
      </span>
    ),
  )
}

/** What the template makes of an example, and whether it reads the name back from that link. */
function Preview({ template }: { template: string }) {
  const { error, regex, hasLang } = parseTemplate(template)
  if (error) return <p className="text-xs text-destructive">{error}</p>
  // a pattern can ask for something special (Wikidata: Q and digits)
  const example = [EXAMPLE_USER, 'Q42', '12345'].find((u) => readUrl(template, fillTemplate(template, u) ?? '')?.user === u)
  const url = fillTemplate(template, example ?? EXAMPLE_USER)
  if (!url || !regex) return <p className="text-xs text-muted-foreground">Ohne Vorlage wird kein Link erzeugt.</p>
  return (
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
      {example ? (
        <>
          „{example}“{hasLang && ' auf Deutsch'} ⇄ {url}
        </>
      ) : (
        <>Beispiel: {url}</>
      )}
    </p>
  )
}

/** Field for a template: monospace, wraps, patterns coloured; the buttons put one in at the cursor. */
function TemplateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const insert = (group: string) => {
    const el = ref.current
    const from = el?.selectionStart ?? value.length
    const to = el?.selectionEnd ?? value.length
    onChange(value.slice(0, from) + group + value.slice(to))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(from + group.length, from + group.length)
    })
  }
  const used = parseTemplate(value).parts.flatMap((p) => (p.type === 'group' ? [p.name] : []))
  return (
    <div className="grid min-w-0 gap-1.5">
      <WrapInput
        inputRef={ref}
        value={value}
        onValue={onChange}
        highlight={<TemplateText template={value} />}
        aria-label="Link-Vorlage"
        placeholder="instagram.com/%"
        className="px-2.5 py-1.5 font-mono text-[13px] leading-5"
        wrapperClassName="rounded-lg border border-input bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
      />
      <div className="flex flex-wrap gap-1.5 empty:hidden">
        {GROUP_NAMES.filter(([name]) => !used.includes(name)).map(([name, title, group]) => (
          <button key={name} type="button" className={cn('rounded-md px-1.5 py-0.5 text-xs hover:opacity-80', GROUP_COLORS[name])} onClick={() => insert(group)}>
            + {title}
          </button>
        ))}
      </div>
      <Preview template={value} />
    </div>
  )
}

/** How a template is written, for both dialogs. */
function TemplateHelp() {
  return (
    <>
      Normaler Text bleibt, wie er ist. <code className={cn('rounded-sm px-0.5 font-mono', GROUP_COLORS.U)}>%</code> steht für den Benutzernamen. Genauer geht es mit einem Regex-Muster in Klammern:{' '}
      <code className={cn('rounded-sm px-0.5 font-mono', GROUP_COLORS.U)}>(?&lt;U&gt;…)</code> für den Benutzernamen, <code className={cn('rounded-sm px-0.5 font-mono', GROUP_COLORS.L)}>(?&lt;L&gt;…)</code> für die Sprache.
    </>
  )
}

export function NewSocialServiceDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (o: boolean) => void; onCreate: (label: string, url: string) => void }) {
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Neue Vorlage</DialogTitle>
          <DialogDescription>
            <TemplateHelp />
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!label.trim() || parseTemplate(url).error) return
            onCreate(label.trim(), url.trim())
            setLabel('')
            setUrl('')
            onOpenChange(false)
          }}
        >
          <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name, z. B. Instagram" />
          <TemplateInput value={url} onChange={setUrl} />
          <Button type="submit" className="mt-1" disabled={!label.trim() || !!parseTemplate(url).error}>
            Anlegen
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Manage the address book's profile templates: name, link, delete. */
export function SocialServicesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null)
  useDocVersion(doc, { enabled: open })
  const services = liveSocialServices(doc)
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label="Vorlagen für Online-Profile" className="sm:max-w-xl">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Vorlagen für Online-Profile"
          subtitle="für das ganze Adressbuch"
          right={
            <RoundButton green title="Neue Vorlage" onClick={() => setCreating(true)}>
              <Plus className="size-5" strokeWidth={3} />
            </RoundButton>
          }
        />
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          <p className="px-3 pb-1 text-xs text-muted-foreground">
            Aus einem Namen wird damit ein Link und aus einem Link der Name. <TemplateHelp />
          </p>
          {!services.length && <p className="px-3 text-sm text-muted-foreground">Noch keine Vorlagen.</p>}
          {services.map((s) => {
            const t = getThing(doc, s.id)!
            const used = usage(doc, editing?.id === s.id ? editing.label : s.label)
            return (
              <section key={s.id} aria-label={s.label} className="grid min-w-0 gap-2 rounded-2xl bg-foreground/[0.045] p-3 ring-1 ring-foreground/10 dark:bg-muted">
                <div className="flex items-center gap-2">
                  <input
                    className="-mx-1.5 min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-base font-semibold outline-none placeholder:text-muted-foreground/60 hover:bg-foreground/5 focus:bg-background"
                    aria-label="Name der Vorlage"
                    value={s.label}
                    placeholder="Name"
                    onFocus={() => setEditing({ id: s.id, label: s.label })}
                    onChange={(e) => setVal(doc, user, t, 'label', e.target.value)}
                    onBlur={(e) => {
                      if (editing?.id === s.id) renameEntries(doc, user, editing.label, e.currentTarget.value)
                      setEditing(null)
                    }}
                  />
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{used === 1 ? '1 Profil' : `${used} Profile`}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Vorlage löschen"
                    onClick={() => {
                      if (used && !confirm(`„${s.label}“ wird ${used}× verwendet. Die Einträge bleiben, verlinken aber nicht mehr. Trotzdem löschen?`)) return
                      softDeleteThing(doc, user, s.id)
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <TemplateInput value={s.url} onChange={(v) => setVal(doc, user, t, 'url', v)} />
              </section>
            )
          })}
        </div>
      </div>
      <NewSocialServiceDialog open={creating} onOpenChange={setCreating} onCreate={(l, u) => createSocialService(doc, user, l, u)} />
    </SheetDialog>
  )
}
