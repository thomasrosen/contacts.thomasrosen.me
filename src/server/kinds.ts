/*
 * The kinds of servers, and which of them may delete the original of a file. Every place that has
 * the address book is one, the browser too: it works on its own and brings its data to the others
 * when it can.
 *
 * - archive: keeps every file for good (a disk at home)
 * - relay:   takes every file, and is glad to get rid of those an archive has (the cloud)
 * - device:  gets rid of them as soon as any other server has them (the browser)
 */

export type ServerKind = 'archive' | 'relay' | 'device'
export type ServerConfig = {
  kind: ServerKind
  /** on so many other servers an original has to be before this one deletes its own */
  copies: number
  /**
   * Whether it really deletes them. Off for the cloud until that was tried out for long with
   * servers of our own (src/server/homes.ts): what is gone there is gone.
   */
  frees?: boolean
}

/** To be changed here; what somebody chooses for one device only (how much room files get) is in mediaKeep.ts. */
export const SERVERS: Record<ServerKind, ServerConfig> = {
  archive: { kind: 'archive', copies: 1 },
  relay: { kind: 'relay', copies: 1, frees: false },
  device: { kind: 'device', copies: 1 },
}

/** Whether this server may delete its original. `elsewhere`: those that said they have it whole. */
export function mayDrop({ kind, copies }: ServerConfig, elsewhere: ServerKind[]): boolean {
  if (kind === 'archive') return false
  const safe = elsewhere.filter((k) => (kind === 'relay' ? k === 'archive' : k !== 'device'))
  // never without any, whatever the config says
  return safe.length >= Math.max(1, copies)
}
