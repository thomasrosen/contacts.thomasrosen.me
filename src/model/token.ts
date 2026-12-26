/**
 * One thing the search narrows everything down to; shown as a chip in the search field.
 * thing: a person, organisation, place or event. family: a person's relatives and the person.
 * links: everyone connected with them. kind: only people, only organisations. orgCategory:
 * organisations of a category. text: whatever contains these words. area: whatever is in a circle
 * on the map (area.ts). seen: photos with this on them (photoLook.ts); other views leave it out.
 */
export type TokenKind = 'thing' | 'family' | 'links' | 'kind' | 'orgCategory' | 'text' | 'seen' | 'area'
/** `as`: only photos of a person in this identity (identities.ts), '' for none. */
export type Token = { k: TokenKind; id: string; as?: string; role?: MediaRole }
/** Of photos and files: only those somebody is on, or only those they made; without: both. Other views leave it out. */
export type MediaRole = 'on' | 'made'
