import type { Key } from '../i18n'
import { mediaKind, type Media } from '../model/media'
import { KIND } from '../model/schema'

/*
 * What an API key may do: per area reading, writing (adding and changing) and deleting, each on its own.
 * "fields.delete" without "people.delete": take a phone number away, but never the person.
 */

export const VERBS = ['read', 'write', 'delete'] as const
export type Verb = (typeof VERBS)[number]
/** `areas`: who sees what (src/model/areas). The others are kinds of things. */
export const AREAS = ['people', 'orgs', 'fields', 'links', 'facts', 'events', 'places', 'photos', 'videos', 'files', 'portraits', 'maps', 'lists', 'areas', 'export'] as const
export type Area = (typeof AREAS)[number]
export type Permission = `${Area}.${Verb}`

/** Exporting only reads. */
export const verbsOf = (area: Area): readonly Verb[] => (area === 'export' ? ['read'] : VERBS)
export const ALL: Permission[] = AREAS.flatMap((a) => verbsOf(a).map((v): Permission => `${a}.${v}`))
export const isPermission = (s: unknown): s is Permission => (ALL as unknown[]).includes(s)
/** What a new key may do: everything but deleting, and but letting others into an area. */
export const USUAL = ALL.filter((p) => !p.endsWith('.delete') && p !== 'areas.write')

export const AREA_TITLES: Record<Area, Key> = {
  people: 'common.persons',
  orgs: 'common.orgs',
  fields: 'apiKeys.fields',
  links: 'common.connections',
  facts: 'common.facts',
  events: 'apiKeys.events',
  places: 'common.places',
  photos: 'common.photos',
  videos: 'common.videos',
  files: 'common.files',
  portraits: 'apiKeys.portraits',
  maps: 'apiKeys.maps',
  lists: 'apiKeys.lists',
  areas: 'areas.title',
  export: 'common.export',
}

const OF_KIND: Record<string, Area> = {
  [KIND.person]: 'people',
  [KIND.org]: 'orgs',
  [KIND.link]: 'links',
  [KIND.fact]: 'facts',
  [KIND.topic]: 'facts',
  [KIND.event]: 'events',
  [KIND.holiday]: 'events',
  [KIND.task]: 'events',
  [KIND.place]: 'places',
}
/** Categories, roles, generations and the like are all "lists". */
export const areaOfKind = (kind: string): Area => OF_KIND[kind] ?? 'lists'
export function areaOfMedia(m: Pick<Media, 'name' | 'mime'>): Area {
  const kind = mediaKind(m)
  return kind === 'image' || kind === 'raw' ? 'photos' : kind === 'video' ? 'videos' : 'files'
}
