import type * as Y from 'yjs'
import { writeCategoryFields, needsCategoryFields } from './categoryFields'
import { convertLegacyOrgs, needsLegacyOrgConversion } from './legacyOrgs'
import { ensureDefaultGenerations, needsDefaultGenerations } from './generations'
import { convertLeadRoles, convertRoleTypes, needsLeadRoles, needsRoleTypes } from './leadRoles'
import { ensureDefaults, ensureLegacyUsers, migrate, needsDefaults, needsLegacyUsers, needsMigration } from './migrate'
import { ensurePlaceCategories, needsLikeRemoved, needsPlaceCategories, removeLike } from './places'
import { ensureDefaultServices, needsDefaultServices } from './profileServices'
import { getRoots, SCHEMA_VERSION } from './schema'
import { convertUniformDates, needsUniformDates } from './uniformDates'

/*
 * Every one-time data conversion, in one list and in the order they run.
 *
 * Each step is idempotent: `needs` checks the data itself (not a version number, because older
 * app versions still open somewhere can write old data again), `run` converts and is safe to
 * repeat. The server runs the list when its Durable Object starts (worker/index.ts checkData,
 * with a backup before each step that has work); a loaded backup runs it on its throw-away copy.
 * The app itself then only reads the current fields, without fallbacks for old ones.
 *
 * Adding one: write `needs`/`run` in its own file under src/model (relative imports only, the
 * worker bundles them), add it at the end here, and bump SCHEMA_VERSION in schema.ts so big
 * address books (which are not checked on every start) run it too. A step can be removed once
 * every address book and backup that still matters has been converted.
 */

export type Migration = {
  id: string
  /** when it was added, to judge when it can go */
  since: string
  needs: (doc: Y.Doc) => boolean
  run: (doc: Y.Doc) => unknown
}

export const MIGRATIONS: Migration[] = [
  { id: 'v2-to-v3', since: '2026-12-12', needs: (doc) => needsMigration(doc) || getRoots(doc).meta.get('schemaVersion') !== SCHEMA_VERSION, run: migrate },
  // early in the list: the steps below read a connection's dates
  { id: 'uniform-dates', since: '2026-12-22', needs: needsUniformDates, run: convertUniformDates },
  // not a conversion, but kept here so it runs at the same moment: missing default categories
  { id: 'default-categories', since: '2026-12-12', needs: needsDefaults, run: ensureDefaults },
  { id: 'legacy-orgs', since: '2026-12-12', needs: needsLegacyOrgConversion, run: convertLegacyOrgs },
  { id: 'legacy-users', since: '2026-12-12', needs: needsLegacyUsers, run: ensureLegacyUsers },
  { id: 'category-fields', since: '2026-12-17', needs: needsCategoryFields, run: writeCategoryFields },
  // like the default categories: Wikipedia and Wikidata among the profile templates
  { id: 'default-services', since: '2026-12-22', needs: needsDefaultServices, run: ensureDefaultServices },
  { id: 'lead-roles', since: '2026-12-22', needs: needsLeadRoles, run: convertLeadRoles },
  // like the default categories: names for years of birth
  { id: 'default-generations', since: '2026-12-23', needs: needsDefaultGenerations, run: ensureDefaultGenerations },
  { id: 'role-types', since: '2026-12-22', needs: needsRoleTypes, run: convertRoleTypes },
  // like the default categories: categories of places, and what an address is to a person
  { id: 'default-place-categories', since: '2026-12-23', needs: needsPlaceCategories, run: ensurePlaceCategories },
  { id: 'label-like', since: '2026-12-23', needs: needsLikeRemoved, run: removeLike },
]

/** Run every step that has work; `before` is called first for each of them (e.g. to take a backup). */
export async function runMigrations(doc: Y.Doc, before?: (m: Migration) => Promise<void> | void) {
  const ran: string[] = []
  for (const m of MIGRATIONS) {
    if (!m.needs(doc)) continue
    await before?.(m)
    m.run(doc)
    ran.push(m.id)
  }
  return ran
}
