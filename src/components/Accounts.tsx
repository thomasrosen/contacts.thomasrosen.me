import { useEffect, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { Check, Copy, Loader, Link, Share, Trash } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useApp } from '@/context'
import { useOutside } from '@/hooks/useOutside'
import { tr } from '@/i18n'
import { endSplash } from '@/lib/splash'
import { MIN_PASSWORD, type Account, type Accounts, type Invited } from '@/model/account'
import { askMain, joinWith, lookAtLink, nowHasAccount, nowSignedIn, takeNewMail } from '@/model/door'
import { mainIsHere } from '@/model/desktop'
import { addProp, displayName, getThing, propsOf, propValue } from '@/model/ops'
import { KIND } from '@/model/schema'
import { addressOf } from '@/model/servers'
import { ConfirmDialog } from './ConfirmDialog'
import { fmtTime } from './Fields'
import { Group } from './Grouped'
import { IconButton } from './IconButton'
import { ListRow, RowText } from './ListRow'
import { PersonPicker } from './PersonPicker'
import { SyncRow } from './SyncRow'
import { ThingIcon } from './photo/things'

/*
 * Accounts of their own (the server's side: src/server/accounts.ts): who has one, links for new ones,
 * and the page behind such a link.
 */

const WHY = { password: 'accounts.password-short', mail: 'accounts.mail-wrong', taken: 'accounts.mail-taken', wrong: 'accounts.password-old-wrong', gone: 'accounts.link-gone', last: 'accounts.last', has: 'accounts.has', often: 'app.password-often', offline: 'servers.unreachable' } as const
type Problem = keyof typeof WHY
const LINK = '#einladung='
/** The link somebody opened, until it is used. */
export const linkOpened = () => (location.hash.startsWith(LINK) ? location.hash.slice(LINK.length) : '')
/** `at`: the server that has the accounts, if it is not where the app comes from. */
const linkTo = (token: string, at: string) => `${location.origin}/${LINK}${token}${at && `@${at}`}`
const partsOf = (link: string) => {
  const [token, at = ''] = decodeURIComponent(link).split(/@(.*)/s)
  return { token, url: at && (addressOf(at) ?? '') }
}

/** `undefined` as an answer: it did not work, and `why` says so. */
async function say<T>(path: string, body?: object): Promise<{ data?: T; why?: Problem }> {
  const res = await askMain(path, body && { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }).catch(() => undefined)
  if (!res) return { why: 'offline' }
  if (res.status === 422) return { why: ((await res.json()) as { why: Problem }).why }
  if (!res.ok) return { why: res.status === 429 ? 'often' : 'offline' }
  return { data: res.status === 204 ? undefined : ((await res.json()) as T) }
}
/** undefined: this server has none, or it is not reached. */
export function useAccounts(): [Accounts | undefined, (a: Accounts) => void] {
  const [now, setNow] = useState<Accounts>()
  useEffect(() => {
    let on = true
    void say<Accounts>('/api/accounts').then(({ data }) => on && data && setNow(data))
    return () => void (on = false)
  }, [])
  return [now, setNow]
}

/** E-mail address and password for an account. `old`: asks for the one there is instead of the address. */
function AccountForm({ mail: first = '', old, action, onSubmit }: { mail?: string; old?: boolean; action: string; onSubmit: (one: string, password: string) => Promise<Problem | undefined> }) {
  const [one, setOne] = useState(first), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [why, setWhy] = useState<Problem>()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (password.length < MIN_PASSWORD) return setWhy('password')
    setBusy(true)
    setWhy(await onSubmit(one, password).finally(() => setBusy(false)))
  }
  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor="account-one">{tr(old ? 'accounts.password-old' : 'common.email')}</Label>
        <Input id="account-one" type={old ? 'password' : 'email'} autoComplete={old ? 'current-password' : 'username'} autoCapitalize="none" className="h-10 text-base" value={one} onChange={(e) => setOne(e.target.value)} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="account-password">{tr('accounts.password-new')}</Label>
        <Input id="account-password" type="password" autoComplete="new-password" className="h-10 text-base" value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className="text-xs text-muted-foreground">{tr('accounts.password-about', { n: MIN_PASSWORD })}</p>
      </div>
      {why && <p role="alert" className="text-sm text-destructive">{tr(WHY[why], { n: MIN_PASSWORD })}</p>}
      <Button type="submit" disabled={busy}>
        {busy && <Loader className="animate-spin" />}
        {action}
      </Button>
    </form>
  )
}

/** The link just made for somebody. It is shown only now: the server keeps nothing it could be read from. */
function NewLink({ name, token }: { name: string; token: string }) {
  const [copied, setCopied] = useState(false), at = useOutside(), url = linkTo(token, at.own ? at.url : '')
  return (
    <Group title={tr('accounts.link-for', { name })}>
      <div className="grid gap-3 px-3 py-3 text-sm">
        <p className="text-muted-foreground">{tr('accounts.link-about')}</p>
        {at.onlyHere && <p className="text-amber-700 dark:text-amber-400">{tr('accounts.link-only-here')}</p>}
        <p className="font-mono text-xs break-all select-all">{url}</p>
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>
            {copied ? <Check /> : <Copy />} {tr(copied ? 'common.copied' : 'common.copy')}
          </Button>
          {'share' in navigator && (
            <Button className="flex-1" variant="secondary" onClick={() => void navigator.share({ url, title: tr('common.contacts') }).catch(() => {})}>
              <Share /> {tr('common.share')}
            </Button>
          )}
        </div>
      </div>
    </Group>
  )
}

/** Who may sign in. The super admin invites and takes away, the others only see it. */
export function AccountList() {
  const { doc, user } = useApp(), [now, setNow] = useAccounts()
  const [link, setLink] = useState<{ name: string; token: string }>(), [gone, setGone] = useState<Account>(), [why, setWhy] = useState<Problem>(), [changing, setChanging] = useState<'open' | 'done'>()
  if (!now) return null
  const nameOf = (id: string, other = '') => {
    const t = getThing(doc, id)
    return t ? displayName(t) : other
  }
  if (now.first) {
    return (
      <Group title={tr('accounts.first-title')}>
        <div className="grid gap-3 px-3 py-3">
          <p className="text-sm text-muted-foreground">{tr('accounts.first-about', { name: nameOf(user) })}</p>
          <AccountForm
            mail={mailOnCard(doc, user)}
            action={tr('accounts.create')}
            onSubmit={async (mail, password) => {
              const { data, why } = await say<Accounts>('/api/accounts/first', { person: user, name: nameOf(user), mail, password })
              if (data) {
                nowHasAccount(mail)
                setNow(data)
              }
              return why
            }}
          />
        </div>
      </Group>
    )
  }
  const invite = async (person: string, name: string) => {
    const { data, why } = await say<{ token: string; until: number }>('/api/accounts/invite', { person, name })
    setWhy(why)
    if (!data) return
    setLink({ name, token: data.token })
    const old = now.accounts.find((a) => a.person === person)
    setNow({ ...now, accounts: old ? now.accounts.map((a) => (a === old ? { ...a, invited: data.until } : a)) : [...now.accounts, { person, name, invited: data.until }] })
  }
  return (
    <>
      {link && <NewLink key={link.token} {...link} />}
      {now.from && <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr('accounts.from', { name: now.from })}</p>}
      <Group>
        {now.accounts.map((a) => {
          const name = nameOf(a.person, a.name)
          return (
            <SyncRow
              key={a.person}
              picture={<ThingIcon id={a.person} size={40} />}
              title={name}
              sub={[a.admin && tr('accounts.admin'), a.mail, a.invited ? tr('accounts.invited', { when: fmtTime(a.invited) }) : !a.ready && tr('accounts.expired')].filter(Boolean).join('\n')}
              action={
                now.admin && (
                  <span className="flex">
                    <IconButton title={tr('accounts.link-new', { name })} onClick={() => void invite(a.person, name)}>
                      <Link className="size-4" />
                    </IconButton>
                    {a.person !== now.own && (
                      <IconButton title={tr('accounts.remove', { name })} onClick={() => setGone(a)}>
                        <Trash className="size-4" />
                      </IconButton>
                    )}
                  </span>
                )
              }
            />
          )
        })}
        {now.admin && <PersonPicker label={tr('accounts.add')} exclude={now.accounts.map((a) => a.person)} kinds={[KIND.person]} onPick={(id) => void invite(id, nameOf(id))} />}
      </Group>
      {why && <p role="alert" className="mx-6 mb-4 text-sm text-destructive">{tr(WHY[why])}</p>}
      {now.own && !now.from && (
        <Group>
          {changing === 'open' ? (
            <div className="px-3 py-3">
              <AccountForm
                old
                action={tr('common.save')}
                onSubmit={async (old, password) => {
                  const { why } = await say('/api/accounts/password', { old, password })
                  if (!why) setChanging('done')
                  return why
                }}
              />
            </div>
          ) : (
            <ListRow className="py-3" onClick={() => setChanging('open')}>
              <RowText title={tr('accounts.password-change')} sub={changing === 'done' ? tr('accounts.password-changed') : undefined} />
            </ListRow>
          )}
        </Group>
      )}
      <ConfirmDialog
        open={!!gone}
        title={tr('accounts.remove-title', { name: gone ? nameOf(gone.person, gone.name) : '' })}
        text={tr('accounts.remove-about')}
        action={tr('common.remove')}
        onClose={() => setGone(undefined)}
        onConfirm={() =>
          void say<Accounts>('/api/accounts/remove', { person: gone!.person }).then(({ data, why }) => {
            setWhy(why)
            if (data) setNow(data)
          })
        }
      />
    </>
  )
}

const mailOnCard = (doc: Y.Doc, user: string) => propsOf(getThing(doc, user), 'email').map(([, p]) => propValue(p).trim()).find(Boolean)

type Todo = NonNullable<Accounts['todo']>
/** Whether whoever uses the app still has to make an account. Asked once they are known, and again when the connection is back. */
export function useAccountTodo(doc: Y.Doc, user: string): [Todo | undefined, (t: Todo | undefined) => void] {
  const [todo, setTodo] = useState<Todo>()
  useEffect(() => {
    if (!user) return
    let on = true
    const look = async () => {
      const { data } = await say<Accounts>('/api/accounts')
      if (!on || !data) return
      // the app on this computer needs none for the server there
      if (!data.given) return setTodo(mainIsHere() ? undefined : data.todo)
      // e-mail address and password were said when the server was set up: only who that is was missing
      const mail = (await say<Accounts>('/api/accounts/first', { person: user, name: displayName(getThing(doc, user)) })).data?.accounts.find((a) => a.person === user)?.mail
      if (mail) nowHasAccount(mail)
    }
    void look()
    addEventListener('online', look)
    return () => {
      on = false
      removeEventListener('online', look)
    }
  }, [doc, user])
  return [user ? todo : undefined, setTodo]
}
/** Before anything else: e-mail address and a password of their own. first: with it the server is set up. claim: the shared password there was before is gone. */
export function OwnAccount({ todo, onDone, onOther, onLeave }: { todo: Todo; onDone: () => void; /** that is somebody else */ onOther: () => void; /** to the sign-in */ onLeave: () => void }) {
  const { doc, user } = useApp(), name = displayName(getThing(doc, user)), [has, setHas] = useState(false)
  return (
    <Card>
      <h1 className="text-lg font-semibold">{tr('accounts.first-title')}</h1>
      <p className="text-sm text-muted-foreground">{has ? tr('accounts.has', { name }) : tr(todo === 'first' ? 'accounts.first-about' : 'accounts.claim-about', { name })}</p>
      {has ? (
        <Button onClick={onLeave}>{tr('accounts.to-app')}</Button>
      ) : (
        <AccountForm
          mail={mailOnCard(doc, user)}
          action={tr('accounts.create')}
          onSubmit={async (mail, password) => {
            const { data, why } = await say<Accounts>(`/api/accounts/${todo}`, { person: user, name, mail, password })
            if (why === 'has') return void setHas(true)
            if (data) {
              nowHasAccount(mail)
              onDone()
            }
            return why
          }}
        />
      )}
      <Button variant="ghost" onClick={onOther}>{tr('accounts.not-me', { name })}</Button>
    </Card>
  )
}
const Card = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full items-center justify-center overflow-y-auto bg-muted/30 p-4">
    <div className="my-auto grid w-full max-w-80 gap-3 rounded-2xl border bg-background p-6 shadow-sm">
      <img src="/icon.svg" alt="" className="size-12 rounded-xl" />
      {children}
    </div>
  </div>
)

/** Behind a link: whose account it is, and a password for it. Then this browser is signed in. */
export function InvitePage({ link, onDone, onLeave }: { link: string; onDone: (since: string) => void; onLeave: () => void }) {
  const [who, setWho] = useState<Invited | Problem>(), { token, url } = partsOf(link)
  useEffect(endSplash, [])
  useEffect(() => {
    let on = true
    void lookAtLink(token, url).then((x) => on && setWho(x))
    return () => void (on = false)
  }, [token, url])
  return (
    <Card>
        {!who ? (
          <Loader className="size-4 animate-spin" />
        ) : typeof who === 'string' ? (
          <>
            <p className="text-sm">{tr(WHY[who])}</p>
            <Button variant="secondary" onClick={onLeave}>{tr('accounts.to-app')}</Button>
          </>
        ) : (
          <>
            <h1 className="text-lg font-semibold">{tr('accounts.hello', { name: who.name })}</h1>
            <p className="text-sm text-muted-foreground">{tr('accounts.hello-about')}</p>
            <AccountForm
              mail={who.mail}
              action={tr('accounts.create')}
              onSubmit={async (mail, password) => {
                const why = await joinWith(token, mail, password, url)
                if (!why) onDone(nowSignedIn())
                return why
              }}
            />
          </>
        )}
    </Card>
  )
}

/** The address somebody signs in with stands on their card, too. Only there once the whole address book is, so that it is not added twice. */
export function MailOnCard() {
  const { doc, user } = useApp()
  useEffect(() => {
    const mail = takeNewMail(), t = getThing(doc, user)
    if (mail && t && !propsOf(t, 'email').some(([, p]) => propValue(p).trim().toLowerCase() === mail.toLowerCase())) addProp(doc, user, t, 'email', { value: mail })
  }, [doc, user])
  return null
}
