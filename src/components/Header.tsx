import { CloudOff, Download, HardDrive, Loader2, RefreshCw, Upload, Wifi } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { download, exportVCards } from '@/model/vcard'
import { PresenceDots } from './PresenceDots'

type Status = 'connecting' | 'connected' | 'disconnected'

export function Header({ presence, localReady }: { presence: PresenceState[]; localReady: boolean }) {
  const { doc, provider, user } = useApp()
  const [status, setStatus] = useState<Status>(provider.wsconnected ? 'connected' : 'connecting')
  const [synced, setSynced] = useState(provider.synced)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onStatus = ({ status }: { status: Status }) => setStatus(status)
    const onSync = (s: boolean) => setSynced(s)
    provider.on('status', onStatus)
    provider.on('sync', onSync)
    return () => {
      provider.off('status', onStatus)
      provider.off('sync', onSync)
    }
  }, [provider])

  const date = new Date().toISOString().slice(0, 10)
  const online = status === 'connected'

  return (
    <header className="flex items-center gap-3 border-b px-4 py-2">
      <h1 className="text-base font-semibold">Kontakte</h1>
      {online && synced ? (
        <Badge variant="secondary" className="text-green-700">
          <Wifi /> Synchronisiert
        </Badge>
      ) : online ? (
        <Badge variant="secondary">
          <Loader2 className="animate-spin" /> Synchronisiere…
        </Badge>
      ) : (
        <Badge variant="secondary" className="text-amber-700" title={status === 'connecting' ? 'Versuche zu verbinden…' : undefined}>
          <CloudOff /> Offline – Änderungen werden lokal gespeichert und später übertragen
        </Badge>
      )}
      <Badge variant="outline" title="Vollständige Kopie in diesem Browser (IndexedDB)">
        <HardDrive /> {localReady ? 'Lokal gespeichert' : 'Lade lokal…'}
      </Badge>

      <div className="ml-auto flex items-center gap-2">
        <span className="text-xs text-muted-foreground">Du: {user}</span>
        <PresenceDots who={presence} />
        <Button variant="outline" size="sm" onClick={() => download(`kontakte-${date}.vcf`, exportVCards(doc), 'text/vcard')}>
          <Download /> vCard
        </Button>
        <Button
          variant="outline"
          size="sm"
          title="Lesbares JSON aller Daten"
          onClick={() => download(`kontakte-${date}.json`, JSON.stringify(doc.toJSON(), null, 2), 'application/json')}
        >
          <Download /> JSON
        </Button>
        <Button
          variant="outline"
          size="sm"
          title="Vollständiges Yjs-Backup (kann wieder importiert werden)"
          onClick={() => download(`kontakte-${date}.yjs`, Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer>, 'application/octet-stream')}
        >
          <Download /> Backup
        </Button>
        <Button variant="outline" size="sm" title="Backup importieren (wird zusammengeführt, nichts wird überschrieben)" onClick={() => fileRef.current?.click()}>
          <Upload /> Import
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".yjs"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) Y.applyUpdate(doc, new Uint8Array(await f.arrayBuffer()))
            e.target.value = ''
          }}
        />
        <Button variant="ghost" size="icon-sm" title="Neu verbinden" onClick={() => (provider.disconnect(), provider.connect())}>
          <RefreshCw />
        </Button>
      </div>
    </header>
  )
}
