import type { PeersHost } from '@/server/peerTypes'
import type { memory } from './library'

/** The files of the server in the browser, in memory. */
export const deviceOf = ({ files, types, store }: ReturnType<typeof memory>): PeersHost['files'] => ({
  ...store,
  blob: async (key) => {
    const data = files.get(key)
    return data ? new Blob([data as Uint8Array<ArrayBuffer>], { type: types.get(key) ?? '' }) : null
  },
  keep: async (key, blob, type) => store.put(key, await blob.arrayBuffer(), type),
})
