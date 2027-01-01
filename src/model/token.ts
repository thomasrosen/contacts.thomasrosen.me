/**
 * One thing the search narrows everything down to; shown as a chip in the search field.
 * thing: a person, organisation, place or event. family: a person's relatives and the person.
 * links: everyone connected with them. kind: only people, only organisations. orgCategory:
 * whatever has a label (people, organisations, photos, files). text: whatever contains these words. area: whatever is in a circle
 * on the map (area.ts). query: anything else the language of the search can say, in its formal version
 * (searchLanguage.ts). like: photos similar to this one, the most similar first; stack: those in one stack with it
 * (likeThis.ts; the id of a photo or of a file only looked at here). hint: what makes others more similar to it, somebody on it
 * (id) or where it was taken ("geo:lat,lng"). pile: photos in this
 * stack of the gallery (id of a `Pile`, piles.ts). color: photos with this colour ("#ffcc00", photoColors.ts); other views leave it out.
 */
export type TokenKind = 'thing' | 'family' | 'links' | 'kind' | 'orgCategory' | 'text' | 'color' | 'area' | 'query' | 'like' | 'stack' | 'hint' | 'pile'
/** `as`: only photos of a person in this identity (identities.ts), '' for none. */
export type Token = { k: TokenKind; id: string; as?: string; role?: MediaRole }
/** Of photos and files: only those somebody is on, or only those they made; without: both. Other views leave it out. Of an event `at`: the map shows only where it took place (eventSpots.ts). */
export type MediaRole = 'on' | 'made' | 'at'
