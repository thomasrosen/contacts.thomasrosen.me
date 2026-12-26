import { API_KEYS } from './apiKeys'
import { tr } from '../i18n'
import * as Y from 'yjs'
import { download } from '../lib/download'
import { exportVCards } from './vcard'

const today = () => new Date().toISOString().slice(0, 10)

/** Full CRDT state: lossless, can be imported again (and is converted if the format changes). */
export const downloadYjs = (doc: Y.Doc) =>
  download(`${tr('backup.file')}-${today()}.yjs`, Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer>, 'application/octet-stream')

/** Only what the server doesn't have yet (unsent.ts); imported like a whole backup. */
export const downloadChanges = (update: Uint8Array) => download(`aenderungen-${today()}.yjs`, update as Uint8Array<ArrayBuffer>, 'application/octet-stream')

/** Everything readable as JSON (for people and other tools), without the API keys. */
export const downloadJson = (doc: Y.Doc) =>
  download(
    `${tr('backup.file')}-${today()}.json`,
    JSON.stringify(Object.fromEntries([...new Set(['meta', 'things', 'coreMembers', 'labels', ...doc.share.keys()])].filter((k) => k !== API_KEYS).map((k) => [k, doc.getMap(k).toJSON()])), null, 2),
    'application/json',
  )

/** Standard address book format; works in any contacts app, but drops history and some details. */
export const downloadVcf = (doc: Y.Doc, ids?: string[]) =>
  download(`${tr(ids ? 'backup.file-selection' : 'backup.file')}-${today()}.vcf`, exportVCards(doc, ids), 'text/vcard')
