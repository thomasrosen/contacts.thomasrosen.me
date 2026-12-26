import type { Prop } from './types'

/** Which props fill.tsx can give a value to, going by name and type (on its own for tests/model/components.test.ts). */
export const isFunction = (p: Prop) => p.type === 'function' || /=>/.test(p.type)
export const bare = (p: Prop) => p.type.replace(/ \| (undefined|null)$/, '')
const TYPES = new Set(['Y.Doc', 'YThing', 'Media', 'EventInfo', 'PlaceInfo', 'Fact', 'IconType', 'ReactNode', 'string', 'number'])
export const canGuess = (p: Prop) => p.optional || isFunction(p) || !!p.values || TYPES.has(bare(p)) || /\[\]$/.test(bare(p)) || p.name === 'propId' || p.name === 'prop' || p.name === 'open'
