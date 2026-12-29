import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import { ObservableV2 } from 'lib0/observable'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import type * as Y from 'yjs'
import type { PeerState } from '../server/peerTypes'
import { ask, change, onServer, say, serverReady, serverState, startServer } from './page'

/*
 * Keeps the document of the page the same as the one of this browser's server, and says who else is
 * there. `wsconnected` and `synced` are about the other servers (the cloud): with the own one there
 * is always a connection, nobody has to be told about it.
 */

const SYNC = 0, AWARENESS = 1
const LIVE = '__YPS:'

type Events = {
  status: (e: { status: 'connected' | 'disconnected' }) => void
  sync: (synced: boolean) => void
  /** photos, files, texts and more that changed */
  'custom-message': (text: string) => void
  /** the document of this browser is here */
  here: () => void
  /** how the servers are, or what waits for them */
  state: () => void
}

export class BookProvider extends ObservableV2<Events> {
  doc: Y.Doc
  awareness: awarenessProtocol.Awareness
  wsconnected = false
  synced = false
  /** the document is as the server of this browser has it */
  here = false
  private ends: (() => void)[]

  constructor(doc: Y.Doc) {
    super()
    this.doc = doc
    this.awareness = new awarenessProtocol.Awareness(doc)
    this.ends = [onServer('ready', this.begin), onServer('sync', this.take), onServer('state', this.look)]
    doc.on('update', this.send)
    this.awareness.on('update', this.present)
    globalThis.addEventListener?.('pagehide', this.leave)
  }
  connect(since: string, old?: boolean) {
    startServer(since, old)
    this.look()
    if (serverReady()) this.begin()
  }
  /** Leaves the other servers and comes back. */
  reconnect = () => void ask('/device/again', { method: 'POST' })

  private message(type: number, write: (e: encoding.Encoder) => void) {
    const e = encoding.createEncoder()
    encoding.writeVarUint(e, type)
    write(e)
    say(encoding.toUint8Array(e))
  }
  private begin = () => {
    this.message(SYNC, (e) => syncProtocol.writeSyncStep1(e, this.doc))
    if (this.awareness.getLocalState()) this.message(AWARENESS, (e) => encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])))
  }
  private take = (data: Uint8Array | string) => {
    if (typeof data === 'string') return void (data.startsWith(LIVE) && this.emit('custom-message', [data.slice(LIVE.length)]))
    const d = decoding.createDecoder(data), type = decoding.readVarUint(d)
    if (type === SYNC) {
      const e = encoding.createEncoder()
      encoding.writeVarUint(e, SYNC)
      const step = syncProtocol.readSyncMessage(d, e, this.doc, this)
      if (encoding.length(e) > 1) say(encoding.toUint8Array(e))
      if (step === syncProtocol.messageYjsSyncStep2) {
        this.here = true
        this.emit('here', [])
        this.look()
      }
    } else if (type === AWARENESS) awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(d), this)
  }
  private look = () => {
    const peers = serverState()?.peers ?? [], connected = peers.some((p: PeerState) => p.connected), synced = this.here && peers.some((p: PeerState) => p.synced)
    const was = { connected: this.wsconnected, synced: this.synced }
    this.wsconnected = connected
    this.synced = synced
    if (was.connected !== connected) this.emit('status', [{ status: connected ? 'connected' : 'disconnected' }])
    if (was.synced !== synced) this.emit('sync', [synced])
    this.emit('state', [])
  }
  private send = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return
    const e = encoding.createEncoder()
    encoding.writeVarUint(e, SYNC)
    syncProtocol.writeUpdate(e, update)
    change(encoding.toUint8Array(e))
  }
  private present = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    // what others said is known to the server
    if (origin !== this) this.message(AWARENESS, (e) => encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed])))
  }
  private leave = () => awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'leaves')

  override destroy() {
    this.leave()
    this.ends.forEach((f) => f())
    this.doc.off('update', this.send)
    this.awareness.off('update', this.present)
    globalThis.removeEventListener?.('pagehide', this.leave)
    this.awareness.destroy()
    super.destroy()
  }
}
