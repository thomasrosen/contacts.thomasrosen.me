import { order, VERSION } from '../version.ts'

/*
 * What is new in each version. It is written in changelog.yaml; when the app is built,
 * scripts/changelog.ts adds when each version was published and with which commit.
 */

/** What a change is about, in the order in which it is shown: the views of the app, and what belongs to none. */
export const AREAS = ['security', 'contacts', 'map', 'photos', 'documents', 'events', 'tasks', 'facts', 'topics', 'graph', 'tree', 'orgs', 'stats', 'search', 'server', 'general'] as const
export type Area = (typeof AREAS)[number]
/** by language */
export type Said = Record<string, string>
export type Release = {
  version: string
  /** when it was published (ISO), and its commit; missing for one that is not published yet */
  at?: string
  commit?: string
  /** one or two sentences */
  summary: Said
  /** only with a new first number: what does not work any more with older versions */
  breaking?: Said
  changes: { area: Area; text: Said }[]
}

/** The changes by what they are about, security first. */
export const byArea = ({ changes }: Release) => AREAS.map((area) => ({ area, texts: changes.filter((c) => c.area === area).map((c) => c.text) })).filter((g) => g.texts.length)
/** Those this app does not have yet. */
export const newerThan = (all: Release[], version = VERSION) => all.filter((r) => order(r.version, version) > 0)
/** What is about more than the views of the app. */
const BESIDE: Area[] = ['security', 'server', 'general']
/** What an update brings where the server on this computer is at `server`: of versions the app has already only what is not about its views. */
export const newsFor = (all: Release[], server = VERSION, version = VERSION) =>
  newerThan(all, order(server, version) < 0 ? server : version)
    .map((r) => (order(r.version, version) > 0 ? r : { ...r, changes: r.changes.filter((c) => BESIDE.includes(c.area)) }))
    .filter((r) => r.changes.length || order(r.version, version) > 0)

/** What the server has to say about newer versions; [] if it can't be reached. `server`: the version of the one on this computer, if it is updated too. */
export async function whatsNew(server?: string): Promise<Release[]> {
  try {
    const res = await fetch('/changelog.json', { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    return res.ok ? newsFor((await res.json()) as Release[], server) : []
  } catch {
    return []
  }
}
