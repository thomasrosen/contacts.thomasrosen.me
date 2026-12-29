import { useEffect, useState } from 'react'
import { AREA_TITLES, AREAS, USUAL, VERBS, verbsOf, type Permission, type Verb } from '@/api/permissions'
import { Check, ChevronLeft, ChevronRight, Key, Plus, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { useOutside } from '@/hooks/useOutside'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { numericDate, stampText } from '@/i18n/when'
import { apiKeys, endingSoon, isLive, latestEnd, type ApiKey } from '@/model/apiKeys'
import { changeApiKey, createApiKey, revokeApiKey, type KeySettings } from '@/model/apiKeysEdit'
import { getThing, kindOf, whoName } from '@/model/ops'
import { KIND } from '@/model/schema'
import { apiKeyUse } from '@/model/sync'
import { Segmented } from './calendar/segmented'
import { ConfirmDialog } from './ConfirmDialog'
import { CopyRow } from './CopyRow'
import { Empty } from './Empty'
import { cardClass, FormRow, inputClass } from './FormRows'
import { Group } from './Grouped'
import { HelpButton } from './Help'
import { ListRow, RowText } from './ListRow'
import { Notice } from './Notice'
import { PersonPicker } from './PersonPicker'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { ThingAvatar } from './ThingAvatar'

/*
 * API keys: letting an AI into the address book over MCP (src/server/mcp.ts). Settings → "Mit KI verbinden" makes
 * one and says how to set it up; Entwickler-Tools → "API-Schlüssel" has all of them.
 */

const day = (at: number) => {
  const d = new Date(at)
  return numericDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() })
}
const two = (n: number) => String(n).padStart(2, '0')
const isoDay = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
/** The key works until this day is over. */
const endOfDay = (iso: string) => new Date(`${iso}T23:59:59`).getTime()

type For = 'claude' | 'code' | 'other'

/** How to give an AI the address and the key; `secret`: the key, right after it was made. */
export function McpSetup({ secret }: { secret?: string }) {
  const at = useOutside(), [picked, setApp] = useState<For>('claude'), app = at.own && picked === 'claude' ? 'code' : picked
  const url = `${at.plain ?? at.url}/mcp`, key = secret ?? tr('apiKeys.your-key')
  return (
    <div className="space-y-3">
      <Segmented<For>
        label={tr('apiKeys.which-app')}
        value={app}
        onChange={setApp}
        options={[
          // Claude's own servers ask, and can't reach a computer at home
          ...(at.own ? [] : [{ value: 'claude' as const, label: 'Claude' }]),
          { value: 'code', label: 'Claude Code' },
          { value: 'other', label: tr('apiKeys.other-app') },
        ]}
      />
      {app === 'claude' && (
        <>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>{tr('apiKeys.claude-add')}</li>
            <li>{tr('apiKeys.claude-address')}</li>
            <li>{tr('apiKeys.claude-key')}</li>
          </ol>
          <CopyRow label={tr('common.address')} value={url} />
        </>
      )}
      {app === 'code' && <CopyRow label={tr('apiKeys.in-terminal')} value={`claude mcp add --transport http contacts ${url} --header "Authorization: Bearer ${key}"`} />}
      {app === 'other' && (
        <>
          <CopyRow label={tr('common.address')} value={url} />
          <CopyRow label={tr('apiKeys.header')} value={`Authorization: Bearer ${key}`} />
        </>
      )}
      <p className="text-xs text-muted-foreground">{tr('apiKeys.provider-reads')}</p>
    </div>
  )
}

/** A key that was just made, the only time it can be seen, and what to do with it. */
function NewKey({ secret }: { secret: string }) {
  return (
    <div className="space-y-4">
      <Notice>{tr('apiKeys.shown-once')}</Notice>
      <CopyRow label={tr('apiKeys.key')} value={secret} />
      <McpSetup secret={secret} />
    </div>
  )
}

/** Settings → "Mit KI verbinden": makes a key with a title and says where it goes. */
export function AiConnectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [title, setTitle] = useState(''), [note, setNote] = useState(''), [secret, setSecret] = useState('')
  const close = (o: boolean) => {
    onOpenChange(o)
    if (!o) for (const f of [setTitle, setNote, setSecret]) f('')
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <div className="space-y-2 pr-8">
          <div className="flex items-center gap-1">
            <DialogTitle className="font-semibold">{tr('apiKeys.connect-title')}</DialogTitle>
            <HelpButton id="ai" size="sm" onOpen={() => close(false)} />
          </div>
          {!secret && <DialogDescription>{tr('apiKeys.connect-about')}</DialogDescription>}
        </div>
        {secret ? (
          <NewKey secret={secret} />
        ) : (
          <>
            <form
              className="space-y-2"
              onSubmit={async (e) => {
                e.preventDefault()
                setSecret((await createApiKey(doc, user, { title, note, actsAs: user, permissions: USUAL, expiresAt: latestEnd() })).secret)
              }}
            >
              <input className={inputClass} required aria-label={tr('common.title')} placeholder={tr('apiKeys.title-example')} value={title} onChange={(e) => setTitle(e.target.value)} />
              <input className={inputClass} aria-label={tr('apiKeys.note')} placeholder={tr('apiKeys.note-optional')} value={note} onChange={(e) => setNote(e.target.value)} />
              <Button className="h-11 w-full text-base" type="submit" disabled={!title.trim()}>
                <Key /> {tr('apiKeys.create')}
              </Button>
            </form>
            <p className="text-xs text-muted-foreground">{tr('apiKeys.connect-may', { date: day(latestEnd()) })}</p>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" /> {tr('apiKeys.have-key')}
              </summary>
              <div className="mt-3">
                <McpSetup />
              </div>
            </details>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

const VERB_TITLES: Record<Verb, string> = { read: tr('apiKeys.read'), write: tr('apiKeys.write'), delete: tr('common.delete') }

/** What a key may do: a line per area, and at the top whether all of them. */
export function PermissionTable({ value, onChange }: { value: Permission[]; onChange: (p: Permission[]) => void }) {
  const set = (all: Permission[], on: boolean) => onChange(on ? [...new Set([...value, ...all])] : value.filter((p) => !all.includes(p)))
  const every = (v: Verb) => AREAS.filter((a) => verbsOf(a).includes(v)).map((a): Permission => `${a}.${v}`)
  const cell = 'flex w-20 shrink-0 justify-center'
  return (
    <div className={cardClass}>
      <div className="flex items-end border-b border-border/70 px-3 py-2 text-xs text-muted-foreground">
        <span className="flex-1">{tr('common.all')}</span>
        {VERBS.map((v) => {
          const all = every(v), n = all.filter((p) => value.includes(p)).length
          return (
            <label key={v} className="flex w-20 shrink-0 flex-col items-center gap-1.5">
              {VERB_TITLES[v]}
              <Checkbox checked={n === all.length} indeterminate={n > 0 && n < all.length} onCheckedChange={(on) => set(all, on)} />
            </label>
          )
        })}
      </div>
      {AREAS.map((a) => (
        <div key={a} className="flex items-center px-3 py-2 text-sm">
          <span className="min-w-0 flex-1">{tr(AREA_TITLES[a])}</span>
          {VERBS.map((v) => (
            <span key={v} className={cell}>
              {verbsOf(a).includes(v) && <Checkbox aria-label={`${tr(AREA_TITLES[a])}: ${VERB_TITLES[v]}`} checked={value.includes(`${a}.${v}`)} onCheckedChange={(on) => set([`${a}.${v}`], on)} />}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

/** What is said about a key; `createdAt` limits how long it can last. */
function KeyForm({ value, createdAt, onChange }: { value: KeySettings; createdAt: number; onChange: (s: KeySettings) => void }) {
  const { doc } = useApp()
  const set = (s: Partial<KeySettings>) => onChange({ ...value, ...s })
  return (
    <>
      <div className={`${cardClass} divide-y divide-border/70`}>
        <FormRow label={tr('common.title')}>
          <input className={inputClass} required aria-label={tr('common.title')} placeholder={tr('apiKeys.title-example')} value={value.title} onChange={(e) => set({ title: e.target.value })} />
        </FormRow>
        <FormRow label={tr('apiKeys.note')}>
          <input className={inputClass} aria-label={tr('apiKeys.note')} value={value.note} onChange={(e) => set({ note: e.target.value })} />
        </FormRow>
        <FormRow label={tr('apiKeys.acts-as')}>
          <PersonPicker label={tr('apiKeys.acts-as')} exclude={[]} kinds={[KIND.person]} onPick={(id) => set({ actsAs: id })} triggerClass="flex min-w-0 items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm" trigger={<><ThingAvatar thing={getThing(doc, value.actsAs)} size={24} /> <span className="truncate">{whoName(doc, value.actsAs)}</span></>} />
        </FormRow>
        <FormRow label={tr('apiKeys.until')}>
          <input type="date" className={inputClass} required aria-label={tr('apiKeys.until')} min={isoDay(Date.now())} max={isoDay(latestEnd(createdAt))} value={isoDay(value.expiresAt)} onChange={(e) => e.target.value && set({ expiresAt: endOfDay(e.target.value) })} />
          <span className="text-xs text-muted-foreground">{tr('apiKeys.longest', { date: day(latestEnd(createdAt)) })}</span>
        </FormRow>
      </div>
      <h3 className="mt-2 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('apiKeys.may')}</h3>
      <PermissionTable value={value.permissions} onChange={(permissions) => set({ permissions })} />
    </>
  )
}

type Page = { at: 'list' } | { at: 'new' } | { at: 'edit'; id: string } | { at: 'made'; secret: string }

const settingsOf = ({ title, note, actsAs, permissions, expiresAt }: KeySettings): KeySettings => ({ title, note, actsAs, permissions, expiresAt })

/** Entwickler-Tools → "API-Schlüssel": all of them by whom they act as, to make, change and switch off. `first`: open this one. */
export function ApiKeysDialog({ open, onOpenChange, first }: { open: boolean; onOpenChange: (o: boolean) => void; first?: string }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { enabled: open })
  const [page, setPage] = useState<Page>({ at: 'list' })
  const [draft, setDraft] = useState<KeySettings | null>(null)
  const [off, setOff] = useState(false)
  const [used, setUsed] = useState<Record<string, number>>({})
  const all = open ? apiKeys(doc) : [], k = page.at === 'edit' ? all.find((x) => x.id === page.id) : undefined
  const show = (to: Page) => {
    setPage(to)
    setDraft(to.at === 'new' ? { title: '', note: '', actsAs: user, permissions: USUAL, expiresAt: latestEnd() } : to.at === 'edit' ? settingsOf(apiKeys(doc).find((x) => x.id === to.id)!) : null)
  }
  useEffect(() => {
    if (!open) return
    show(first && apiKeys(doc).some((x) => x.id === first) ? { at: 'edit', id: first } : { at: 'list' })
    void apiKeyUse().then(setUsed, () => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, first])

  const changed = !!k && !!draft && JSON.stringify(settingsOf(k)) !== JSON.stringify(draft)
  const ready = !!draft?.title.trim() && !!draft.permissions.length
  const make = async (s: KeySettings) => show({ at: 'made', secret: (await createApiKey(doc, user, s)).secret })
  const people = [...new Set(all.map((x) => x.actsAs))].sort((a, b) => Number(b === user) - Number(a === user) || whoName(doc, a).localeCompare(whoName(doc, b)))
  const state = (x: ApiKey) => (x.revokedAt ? tr('apiKeys.is-off') : x.expiresAt < Date.now() ? tr('apiKeys.is-over', { date: day(x.expiresAt) }) : isLive(doc, x) ? tr('apiKeys.until-date', { date: day(x.expiresAt) }) : tr('apiKeys.nobody'))
  const title = page.at === 'new' ? tr('apiKeys.new') : k ? k.title : tr('apiKeys.title')
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('apiKeys.title')}>
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            page.at === 'list' ? (
              <RoundButton title={tr('common.close')} onClick={() => onOpenChange(false)}>
                <X className="size-5" />
              </RoundButton>
            ) : (
              <RoundButton title={tr('common.back')} onClick={() => show({ at: 'list' })}>
                <ChevronLeft className="size-5" />
              </RoundButton>
            )
          }
          title={title}
          right={
            page.at === 'list' ? (
              <RoundButton green title={tr('apiKeys.new')} onClick={() => show({ at: 'new' })}>
                <Plus className="size-5" bold />
              </RoundButton>
            ) : k && !k.revokedAt ? (
              <RoundButton
                green
                title={tr('common.save')}
                disabled={!changed || !ready}
                onClick={() => {
                  changeApiKey(doc, user, k, draft!)
                  show({ at: 'list' })
                }}
              >
                <Check className="size-5" bold />
              </RoundButton>
            ) : undefined
          }
        />
        {page.at === 'list' ? (
          <div className="min-h-0 flex-1 overflow-y-auto pb-8">
            {people.map((p) => (
              <Group key={p} title={kindOf(getThing(doc, p)) ? whoName(doc, p) : tr('apiKeys.nobody')}>
                {all.filter((x) => x.actsAs === p).map((x) => (
                  <ListRow key={x.id} onClick={() => show({ at: 'edit', id: x.id })}>
                    <RowText title={x.title || tr('common.unnamed')} sub={[state(x), x.note].filter(Boolean).join(' · ')} />
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </ListRow>
                ))}
              </Group>
            ))}
            {!all.length && <Empty icon={Key} title={tr('apiKeys.empty')} />}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 text-sm [&>*]:shrink-0">
            {page.at === 'made' && <NewKey secret={page.secret} />}
            {k?.revokedAt && <Notice tone="danger">{tr('apiKeys.off-since', { date: stampText(k.revokedAt), who: whoName(doc, k.revokedBy) })}</Notice>}
            {draft && !k?.revokedAt && <KeyForm value={draft} createdAt={k?.createdAt ?? Date.now()} onChange={setDraft} />}
            {page.at === 'new' && (
              <Button className="mt-2 h-11 text-base" disabled={!ready} onClick={() => void make(draft!)}>
                <Key /> {tr('apiKeys.create')}
              </Button>
            )}
            {k && (
              <>
                <p className="px-3 text-xs text-muted-foreground">
                  {[
                    tr('apiKeys.ends-with', { hint: k.hint }),
                    tr('apiKeys.created', { date: stampText(k.createdAt), who: whoName(doc, k.createdBy) }),
                    k.updatedAt && tr('apiKeys.changed', { date: stampText(k.updatedAt), who: whoName(doc, k.updatedBy) }),
                    used[k.id] ? tr('apiKeys.used', { date: stampText(used[k.id]) }) : tr('apiKeys.never-used'),
                  ].filter(Boolean).map((x) => <span key={String(x)} className="block">{x}</span>)}
                </p>
                <Button variant="secondary" className="mt-2 h-11" onClick={() => void make({ ...settingsOf(k), expiresAt: latestEnd() })}>
                  {tr('apiKeys.replace')}
                </Button>
                {!k.revokedAt && (
                  <Button variant="destructive" className="h-11" onClick={() => setOff(true)}>
                    {tr('apiKeys.switch-off')}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        <ConfirmDialog
          open={off}
          title={tr('apiKeys.switch-off-confirm')}
          text={tr('apiKeys.switch-off-about')}
          action={tr('apiKeys.switch-off')}
          onClose={() => setOff(false)}
          onConfirm={() => {
            if (k) revokeApiKey(doc, user, k)
            show({ at: 'list' })
          }}
        />
      </div>
    </SheetDialog>
  )
}

const SNOOZE = 'apiKeysSnoozed', WEEK = 7 * 86_400_000

/** From a month before a key ends: that a new one is needed. */
export function ApiKeyEndingDialog({ k, onLater, onRenew }: { k?: Pick<ApiKey, 'title' | 'expiresAt'>; onLater: () => void; onRenew: () => void }) {
  return (
    <Dialog open={!!k} onOpenChange={(o) => !o && onLater()}>
      <DialogContent showCloseButton={false} className="max-w-72 gap-5 rounded-3xl p-5 text-center sm:max-w-72">
        <div className="space-y-1.5">
          <DialogTitle className="font-semibold">{tr(k && k.expiresAt < Date.now() ? 'apiKeys.over-title' : 'apiKeys.ending-title')}</DialogTitle>
          <DialogDescription>{trx('apiKeys.ending-about', { title: <b className="font-medium text-foreground">{k?.title}</b>, date: k ? day(k.expiresAt) : '' })}</DialogDescription>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="h-11 rounded-full" onClick={onLater}>
            {tr('update.later')}
          </Button>
          <Button className="h-11 rounded-full" onClick={onRenew}>
            {tr('apiKeys.renew')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Shows it to whoever made the key; "Später" hides it for a week. */
export function ApiKeyEnding({ onRenew }: { onRenew: (id: string) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const [later, setLater] = useState(() => Number(localStorage.getItem(SNOOZE) ?? 0))
  const k = later > Date.now() ? undefined : endingSoon(doc, user)[0]
  const snooze = () => {
    localStorage.setItem(SNOOZE, String(Date.now() + WEEK))
    setLater(Date.now() + WEEK)
  }
  return (
    <ApiKeyEndingDialog
      k={k}
      onLater={snooze}
      onRenew={() => {
        snooze()
        onRenew(k!.id)
      }}
    />
  )
}
