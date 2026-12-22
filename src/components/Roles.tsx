import { Check, ChevronDown, Plus, Search, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { createRole, deleteRole, orgRoles, renameRole, ROLE_TYPE_GROUPS, roleKey, setRoleType, type RoleInfo, type RoleType } from '@/model/roles'
import { cn } from '@/lib/utils'
import { cardClass, FormRow, inputClass, selectClass } from './FormRows'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

const usageText = (n: number) => (n === 1 ? '1 Verbindung' : `${n} Verbindungen`)

/** The type of a role: one of the fixed ones, or none. */
export function RoleTypeSelect({ value, onChange }: { value?: RoleType; onChange: (key: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={selectClass} aria-label="Art der Rolle">
        <span className={cn('min-w-0 flex-1', !value && 'text-muted-foreground')}>{value?.label ?? 'keine'}</span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuItem onClick={() => onChange('')}>
          <span className="flex-1 text-muted-foreground">keine</span>
          {!value && <Check />}
        </DropdownMenuItem>
        {ROLE_TYPE_GROUPS.map((g) => (
          <DropdownMenuGroup key={g.label}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
            {g.items.map((t) => (
              <DropdownMenuItem key={t.key} onClick={() => onChange(t.key)}>
                <span className="flex-1">{t.label}</span>
                {t.key === value?.key && <Check />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** One role: its name (renames it everywhere), its type, how often it is used. */
function RoleTile({ r, fresh, onKey }: { r: RoleInfo; fresh: boolean; onKey: (key: string) => void }) {
  const { doc, user } = useApp()
  const [name, setName] = useState(r.label)
  const [deleting, setDeleting] = useState(false)
  const taken = roleKey(name) !== r.key && orgRoles(doc).some((x) => x.key === roleKey(name))
  const save = () => {
    if (!name.trim()) return setName(r.label)
    if (name.trim() === r.label) return
    renameRole(doc, user, r, name)
    onKey(roleKey(name))
  }
  return (
    <div className={cn(cardClass, 'divide-y divide-border/70')}>
      <FormRow label="Name" top>
        <input
          className={cn(inputClass, 'w-auto flex-1')}
          aria-label="Name der Rolle"
          autoFocus={fresh}
          onFocus={(e) => fresh && e.currentTarget.select()}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <Button variant="ghost" size="icon-sm" title="Rolle löschen" onClick={() => (r.links.length ? setDeleting(true) : deleteRole(doc, user, r))}>
          <Trash2 />
        </Button>
        <span className="w-full text-xs text-muted-foreground tabular-nums">{taken ? 'Diese Rolle gibt es schon. Beide werden zu einer.' : usageText(r.links.length)}</span>
      </FormRow>
      <FormRow label="Art der Rolle">
        <RoleTypeSelect value={r.type} onChange={(type) => setRoleType(doc, user, r.label, type)} />
      </FormRow>
      {deleting && (
        <div className="flex flex-wrap items-center gap-2 bg-red-500/5 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm">
            „{r.label}“ löschen? {usageText(r.links.length)} {r.links.length === 1 ? 'hat' : 'haben'} dann keine Rolle mehr, {r.links.length === 1 ? 'bleibt' : 'bleiben'} aber bestehen.
          </span>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>
            Abbrechen
          </Button>
          <Button size="sm" variant="destructive" onClick={() => deleteRole(doc, user, r)}>
            Löschen
          </Button>
        </div>
      )}
    </div>
  )
}

/** Settings → "Rollen verwalten": every role people have in organisations, and what type each is. */
export function RolesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [q, setQ] = useState('')
  const [fresh, setFresh] = useState('')
  useDocVersion(doc, { enabled: open })
  const roles = open ? orgRoles(doc) : []
  // the order from when the dialog opened, so nothing jumps away while it is changed; new ones on top
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [order, setOrder] = useOrder(useMemo(() => (open ? orgRoles(doc).map((r) => r.key) : []), [open]))
  const at = (r: RoleInfo) => order.indexOf(r.key)
  const shown = roles.filter((r) => r.key.includes(roleKey(q)) || r.type?.label.toLowerCase().includes(roleKey(q))).sort((a, b) => at(a) - at(b))
  const add = () => {
    let name = 'Neue Rolle'
    for (let i = 2; roles.some((r) => r.key === roleKey(name)); i++) name = `Neue Rolle ${i}`
    createRole(doc, user, name)
    setQ('')
    setFresh(roleKey(name))
  }
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label="Rollen">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Rollen"
          subtitle="von Personen in Organisationen"
          right={
            <RoundButton green title="Neue Rolle" onClick={add}>
              <Plus className="size-5" strokeWidth={3} />
            </RoundButton>
          }
        />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          <p className="px-3 text-xs text-muted-foreground">Du kannst jede Rolle frei eintippen, hier oder bei einer Verbindung. Die Art sagt, was dahintersteckt, egal wie die Rolle heißt. Alles unter „Leitung“ steht in der Organisation und im Organigramm oben.</p>
          {roles.length > 8 && (
            <div className="relative">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <input className="h-9 w-full rounded-full bg-background pr-3 pl-9 text-sm shadow-xs ring-1 ring-black/5 outline-none dark:ring-white/10" placeholder="Rolle oder Art suchen" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
          {shown.map((r) => (
            <RoleTile key={r.key} r={r} fresh={fresh === r.key} onKey={(key) => setOrder((o) => o.map((k) => (k === r.key ? key : k)))} />
          ))}
          {!shown.length && <p className="px-3 text-sm text-muted-foreground">{q ? 'Keine Rolle gefunden.' : 'Noch keine Rollen.'}</p>}
        </div>
      </div>
    </SheetDialog>
  )
}

/** A list that starts over when `initial` does and can be changed in between. */
function useOrder(initial: string[]) {
  const [state, set] = useState({ initial, order: initial })
  if (state.initial !== initial) set({ initial, order: initial })
  return [state.initial === initial ? state.order : initial, (f: (o: string[]) => string[]) => set((s) => ({ ...s, order: f(s.order) }))] as const
}
