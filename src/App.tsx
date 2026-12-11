import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ConnectPanel } from '@/components/ConnectPanel'
import { ConnectionEditor } from '@/components/ConnectionEditor'
import { ContactList } from '@/components/ContactList'
import { Graph } from '@/components/Graph'
import { Header } from '@/components/Header'
import { PersonEditor } from '@/components/PersonEditor'
import { Ctx, type Selection } from '@/context'
import { useDocVersion, usePresence } from '@/hooks/useY'
import { getSync } from '@/model/sync'

const COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777']

export default function App() {
  const [session, setSession] = useState(() => {
    const user = localStorage.getItem('user')
    return user ? { user, key: localStorage.getItem('key') ?? '' } : null
  })
  if (!session) return <Login onDone={(s) => setSession(s)} />
  return <Main user={session.user} accessKey={session.key} />
}

function Login({ onDone }: { onDone: (s: { user: string; key: string }) => void }) {
  const [user, setUser] = useState('')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user.trim()) return setError('Bitte einen Namen eingeben.')
    try {
      const res = await fetch(`/api/check?key=${encodeURIComponent(key)}`)
      if (res.status === 401) return setError('Passwort falsch.')
    } catch {
      // offline: accept, sync starts once online
    }
    localStorage.setItem('user', user.trim())
    localStorage.setItem('key', key)
    onDone({ user: user.trim(), key })
  }
  return (
    <div className="flex h-full items-center justify-center bg-muted/30">
      <form onSubmit={submit} className="grid w-80 gap-3 rounded-xl border bg-background p-6 shadow-sm">
        <h1 className="text-lg font-semibold">Kontakte</h1>
        <div className="grid gap-1">
          <Label>Dein Name</Label>
          <Input autoFocus value={user} onChange={(e) => setUser(e.target.value)} placeholder="z. B. Thomas" />
        </div>
        <div className="grid gap-1">
          <Label>Gemeinsames Passwort</Label>
          <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit">Los</Button>
      </form>
    </div>
  )
}

function Main({ user, accessKey }: { user: string; accessKey: string }) {
  const sync = useMemo(() => getSync(accessKey), [accessKey])
  const { doc, provider, local } = sync
  const [localReady, setLocalReady] = useState(local.synced)
  const [selection, setSelection] = useState<Selection>({ kind: 'none' })
  useDocVersion(doc)
  const presence = usePresence(provider).map(([, s]) => s)

  useEffect(() => {
    local.whenSynced.then(() => setLocalReady(true))
  }, [local])

  useEffect(() => {
    const color = COLORS[[...user].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]
    const focus = selection.kind === 'persons' && selection.ids.length === 1 ? selection.ids[0] : selection.kind === 'connection' ? selection.id : null
    provider.awareness.setLocalState({ user: { name: user, color }, focus })
  }, [provider, user, selection])

  const clickPerson = (id: string, additive: boolean) =>
    setSelection((cur) => {
      if (!additive) return { kind: 'persons', ids: [id] }
      const ids = cur.kind === 'persons' ? cur.ids : []
      const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
      return next.length ? { kind: 'persons', ids: next } : { kind: 'none' }
    })

  return (
    <Ctx.Provider value={{ doc, provider, user, selection, select: setSelection, clickPerson }}>
      <div className="flex h-full flex-col">
        <Header presence={presence} localReady={localReady} />
        <div className="grid min-h-0 flex-1 grid-cols-[280px_1fr_420px]">
          <ContactList presence={presence} />
          <Graph presence={presence} />
          <section className="min-h-0 overflow-y-auto border-l">
            {selection.kind === 'persons' && selection.ids.length === 1 && <PersonEditor key={selection.ids[0]} id={selection.ids[0]} />}
            {selection.kind === 'persons' && selection.ids.length > 1 && <ConnectPanel ids={selection.ids} />}
            {selection.kind === 'connection' && <ConnectionEditor key={selection.id} id={selection.id} />}
            {selection.kind === 'none' && (
              <div className="p-6 text-sm text-muted-foreground">
                <p className="mb-2 font-medium text-foreground">Nichts ausgewählt</p>
                <p>Person in der Liste oder im Netzwerk anklicken, um sie zu bearbeiten.</p>
                <p className="mt-2">Mehrere Personen mit ⌘/Shift-Klick auswählen, um sie zu verbinden.</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </Ctx.Provider>
  )
}
