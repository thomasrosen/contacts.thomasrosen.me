/*
 * What an action takes, as JSON Schema (which is what an AI gets to read), and the check of what it was
 * given. Only the small part of JSON Schema that is used here.
 */

export type Schema = {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  description?: string
  enum?: readonly string[]
  pattern?: string
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  items?: Schema
  minItems?: number
  maxItems?: number
  properties?: Record<string, Schema>
  required?: string[]
  additionalProperties?: boolean
}
type Is<T> = Schema & { readonly is?: T }
type Optional<T> = Is<T> & { readonly optional: true }

export const text = (description: string, more: Partial<Schema> = {}): Is<string> => ({ type: 'string', description, maxLength: 2000, ...more })
export const longText = (description: string): Is<string> => text(description, { maxLength: 200_000 })
export const oneOf = <const T extends string>(of: readonly T[], description: string): Is<T> => ({ type: 'string', enum: of, description })
export const number = (description: string, minimum: number, maximum: number): Is<number> => ({ type: 'number', description, minimum, maximum })
export const whole = (description: string, minimum: number, maximum: number): Is<number> => ({ type: 'integer', description, minimum, maximum })
export const yes = (description: string): Is<boolean> => ({ type: 'boolean', description })
export const list = <T>(items: Is<T>, description: string, maxItems = 100): Is<T[]> => ({ type: 'array', items, description, maxItems })
export const id = (description: string) => text(description, { maxLength: 200 })

const DATE = String.raw`(\d{4}(-(\d{2}|XX)(-\d{2})?)?|--\d{2}(-\d{2})?|---\d{2})`
/** "2023", "2023-10", "2023-10-04", "--10-04" */
export const date = (description: string) => text(`${description} ISO 8601, cut off after the part that is known: "2023", "2023-10", "2023-10-04"; without a year "--10-04". Never invent missing parts.`, { pattern: `^${DATE}$`, maxLength: 10 })
export const moment = (description: string) => text(`${description} Like "2023", "2023-10", "2023-10-04" or with a local time "2023-10-04T21:00". Never invent missing parts.`, { pattern: String.raw`^${DATE}(T\d{2}(:\d{2})?)?$`, maxLength: 16 })
export const approx = (description: string) => text(`${description} How inexact a date is: "+2" = up to 2 years later, "-5" = up to 5 years earlier, "+2/-5" = both; months "+3m", days "+3d", hours "+2h". Empty = exact.`, { pattern: String.raw`^([+-]\d{1,3}[mdh]?(/[+-]\d{1,3}[mdh]?)?)?$`, maxLength: 12 })

type Shape = Record<string, Is<unknown>>
type Given<S extends Shape> = { [K in keyof S as S[K] extends { optional: true } ? never : K]: S[K] extends Is<infer T> ? T : never } & { [K in keyof S as S[K] extends { optional: true } ? K : never]?: S[K] extends Is<infer T> ? T : never }
/** Marks something that may be left out. */
export const maybe = <T>(s: Is<T>): Optional<T> => Object.defineProperty({ ...s }, 'optional', { value: true, enumerable: false }) as Optional<T>
export function object<S extends Shape>(shape: S, description?: string): Is<{ [K in keyof Given<S>]: Given<S>[K] }> {
  const required = Object.keys(shape).filter((k) => !('optional' in shape[k]))
  return { type: 'object', ...(description ? { description } : {}), properties: shape, ...(required.length ? { required } : {}), additionalProperties: false }
}
export type Of<S> = S extends Is<infer T> ? T : never

/** What is wrong with a value; '' if nothing is. */
export function wrong(s: Schema, v: unknown, at = 'input'): string {
  if (s.type === 'string') {
    if (typeof v !== 'string') return `${at} must be a string`
    if (s.enum && !s.enum.includes(v)) return `${at} must be one of: ${s.enum.join(', ')}`
    if (s.minLength && v.trim().length < s.minLength) return `${at} must not be empty`
    if (s.maxLength && v.length > s.maxLength) return `${at} is too long (at most ${s.maxLength} characters)`
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) return `${at} has the wrong form. ${s.description ?? ''}`
    return ''
  }
  if (s.type === 'number' || s.type === 'integer') {
    if (typeof v !== 'number' || !Number.isFinite(v) || (s.type === 'integer' && !Number.isInteger(v))) return `${at} must be a ${s.type === 'integer' ? 'whole number' : 'number'}`
    return (s.minimum !== undefined && v < s.minimum) || (s.maximum !== undefined && v > s.maximum) ? `${at} must be between ${s.minimum} and ${s.maximum}` : ''
  }
  if (s.type === 'boolean') return typeof v === 'boolean' ? '' : `${at} must be true or false`
  if (s.type === 'array') {
    if (!Array.isArray(v)) return `${at} must be a list`
    if (v.length < (s.minItems ?? 0)) return `${at} needs at least ${s.minItems}`
    if (v.length > (s.maxItems ?? Infinity)) return `${at} takes at most ${s.maxItems} at once`
    for (const [i, x] of v.entries()) {
      const e = wrong(s.items!, x, `${at}[${i}]`)
      if (e) return e
    }
    return ''
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return `${at} must be an object`
  const props = s.properties ?? {}, given = v as Record<string, unknown>
  for (const k of s.required ?? []) if (given[k] === undefined) return `${at}.${k} is missing`
  for (const [k, x] of Object.entries(given)) {
    if (!Object.hasOwn(props, k) && s.additionalProperties) continue
    if (!Object.hasOwn(props, k)) return `${at}.${k} is not known. Known: ${Object.keys(props).join(', ')}`
    const e = x === undefined ? '' : wrong(props[k], x, `${at}.${k}`)
    if (e) return e
  }
  return ''
}
