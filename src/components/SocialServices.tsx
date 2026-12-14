import { Check, ChevronDown, Plus, Settings2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { createSocialService, fillSocialTemplate, getThing, liveSocialServices, liveThings, propsOf, propValue, setProp, setVal, softDeleteThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'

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
          title="Social Media auswählen"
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

function Preview({ template }: { template: string }) {
  const url = fillSocialTemplate(template, EXAMPLE_USER)
  return <p className="truncate text-[11px] text-muted-foreground">{url ? <>Link: {url}</> : <>Ohne Vorlage wird kein Link erzeugt.</>}</p>
}

export function NewSocialServiceDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (o: boolean) => void; onCreate: (label: string, url: string) => void }) {
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Neue Social-Media-Vorlage</DialogTitle>
          <DialogDescription>Im Link steht % für den Benutzernamen, z. B. instagram.com/%.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!label.trim()) return
            onCreate(label.trim(), url.trim())
            setLabel('')
            setUrl('')
            onOpenChange(false)
          }}
        >
          <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name, z. B. Instagram" />
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link, z. B. instagram.com/%" />
          <Preview template={url} />
          <Button type="submit" className="mt-1" disabled={!label.trim()}>
            Anlegen
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Manage the address book's social media templates: name, link with %, delete. */
export function SocialServicesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null)
  useDocVersion(doc, { enabled: open })
  const services = liveSocialServices(doc)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Social-Media-Vorlagen</DialogTitle>
          <DialogDescription>
            Gelten für das ganze Adressbuch und stehen bei Social Media zur Auswahl. Im Link steht % für den Benutzernamen: aus „instagram.com/%“ und „max“ wird
            https://instagram.com/max.
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-3 overflow-y-auto">
          {!services.length && <p className="text-sm text-muted-foreground">Noch keine Vorlagen.</p>}
          {services.map((s) => {
            const t = getThing(doc, s.id)!
            const used = usage(doc, editing?.id === s.id ? editing.label : s.label)
            return (
              <div key={s.id} className="grid gap-1">
                <div className="flex items-center gap-2">
                  <Input
                    className="w-36 shrink-0"
                    value={s.label}
                    placeholder="Name"
                    onFocus={() => setEditing({ id: s.id, label: s.label })}
                    onChange={(e) => setVal(doc, user, t, 'label', e.target.value)}
                    onBlur={(e) => {
                      if (editing?.id === s.id) renameEntries(doc, user, editing.label, e.currentTarget.value)
                      setEditing(null)
                    }}
                  />
                  <Input value={s.url} placeholder="Link mit %, z. B. instagram.com/%" onChange={(e) => setVal(doc, user, t, 'url', e.target.value)} />
                  <span className="w-6 text-right text-xs text-muted-foreground tabular-nums" title="Verwendungen">
                    {used}
                  </span>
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
                <div className="pl-[9.5rem]">
                  <Preview template={s.url} />
                </div>
              </div>
            )
          })}
        </div>
        <Button variant="outline" onClick={() => setCreating(true)}>
          <Plus /> Neue Vorlage
        </Button>
        <NewSocialServiceDialog open={creating} onOpenChange={setCreating} onCreate={(l, u) => createSocialService(doc, user, l, u)} />
      </DialogContent>
    </Dialog>
  )
}
