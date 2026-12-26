import type { OfPerson } from '../i18n/locale'
import { partsOf } from './address'
import { LEVEL_FIELD, LEVELS } from './languages'
import { currentAddress, propsOf, propValue } from './ops'
import type { YThing } from './schema'

/** Entries that say somebody doesn't speak it (yet, any more): no reason to show the app in it. */
const NOT_SPOKEN = ['learning', 'paused', 'forgotten']

/** What the address book says about how somebody reads: their languages, the best first, and the country they live in. */
export function localeOfPerson(t: YThing | undefined): OfPerson {
  const rank = (level: string) => {
    const at = LEVELS.findIndex((l) => l.key === level)
    // without a level: below the mother tongue
    return at < 0 ? 0.5 : at
  }
  const languages = propsOf(t, 'lang')
    .map(([, p]) => ({ tag: propValue(p).trim(), level: String(p.get(LEVEL_FIELD) ?? '') }))
    .filter((l) => l.tag && !NOT_SPOKEN.includes(l.level))
    .sort((a, b) => rank(a.level) - rank(b.level))
    .map((l) => l.tag)
  const adr = currentAddress(t)
  return { languages: [...new Set(languages)], country: (adr && partsOf(adr).country) || '' }
}
