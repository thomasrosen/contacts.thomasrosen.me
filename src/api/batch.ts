import { asks, type Action, type Actions } from './run'
import { list, maybe, object, text, wrong, type Schema } from './schema'

/*
 * Several actions in one go, one after the other in the order they are given. Each is as whole as when it is
 * called alone: one that fails leaves nothing behind and does not keep the others from being done, only those
 * that need what it would have made. Whatever needs the person's yes can't be in it: they are asked about
 * each such thing alone, so that one yes never covers several. Used by the MCP server (src/server/mcp.ts) and
 * on the device (local.ts).
 */

export const BATCH = 'batch'
export const MAX_STEPS = 10
/** What an action takes differs, so it is checked when its turn comes. */
const anything = { type: 'object', description: 'What that tool takes, exactly as when it is called alone.', additionalProperties: true } as Schema & { readonly is?: Record<string, unknown> }
const step = object({
  tool: text('Name of another tool here, such as "search" or "create_person". None that has to be confirmed by the person (those with "confirm").', { minLength: 1, maxLength: 100 }),
  input: maybe(anything),
  as: maybe(text('A name for what this step makes, such as "anna". Later steps can write "$anna" wherever they need its id.', { pattern: '^[A-Za-z][A-Za-z0-9_]{0,40}$' })),
})
export const batchInput = object({ steps: { ...list(step, 'What to do, in this order.', MAX_STEPS), minItems: 1 } })
export const batchAbout = `Does up to ${MAX_STEPS} things in one request, strictly one after the other, reading and writing mixed. Every tool here can be a step, except those that need the person's yes (they have "confirm"): call each of these alone. More than ${MAX_STEPS} things: several batches, one after the other; names given with "as" only work within the same one, so use the ids from its answer in the next. Use it whenever you have more than one thing to do, for example look up everybody who was mentioned at once, or add the document, then the people, then what connects them. Example: {"steps": [{"tool": "add_file", "as": "protocol", "input": {…}}, {"tool": "create_person", "as": "anna", "input": {…}}, {"tool": "connect", "input": {"a": "$anna", "b": "id-of-ben", "category": "parent", "sources": [{"media": "$protocol", "words": "…"}]}}]}. The answer is {"steps": [{"step": 1, "tool": …, "result": …}, …]} in the same order; a step that did not work has "error" instead of "result", and the others are still done.`

export type Step = { tool: string; input?: Record<string, unknown>; as?: string }
export type Done = { step: number; tool: string; as?: string; result?: unknown; error?: string }

/** The names a step needs that others give, "$anna". */
function named(v: unknown, known: ReadonlySet<string>): string[] {
  if (typeof v === 'string') return v.startsWith('$') && known.has(v.slice(1)) ? [v.slice(1)] : []
  return v && typeof v === 'object' ? Object.values(v).flatMap((x) => named(x, known)) : []
}
const filled = (v: unknown, ids: ReadonlyMap<string, string>): unknown =>
  typeof v === 'string' ? (v.startsWith('$') ? (ids.get(v.slice(1)) ?? v) : v) : Array.isArray(v) ? v.map((x) => filled(x, ids)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, filled(x, ids)])) : v
/** The id of what an action made or changed. */
function idOf(result: unknown): string | undefined {
  const r = result as { id?: unknown; created?: { id?: unknown }; merged?: { id?: unknown } } | undefined, id = r?.id ?? r?.created?.id ?? r?.merged?.id
  return typeof id === 'string' ? id : undefined
}

/** The steps, or what is wrong with them: then none of them is done. `alone`: what can't be one. */
export function stepsOf(actions: Actions, input: unknown, alone: (a: Action) => boolean = asks): Step[] | string {
  const many = (input as { steps?: unknown } | undefined)?.steps
  if (Array.isArray(many) && many.length > MAX_STEPS) return `Nothing was done: ${many.length} steps are too many, a batch takes at most ${MAX_STEPS}. Split them into several, one after the other.`
  const e = wrong(batchInput, input)
  if (e) return e
  const { steps } = input as { steps: Step[] }, names = new Set<string>()
  for (const [i, s] of steps.entries()) {
    const at = `input.steps[${i}]`, a: Action | undefined = actions.get(s.tool)
    if (!a) return `${at}.tool: there is no "${s.tool}"${s.tool === BATCH ? ' inside a batch' : ''}`
    if (alone(a)) return `Nothing was done. ${at}: ${s.tool} needs the person's yes, so it can't be inside a batch. Call it alone, once for each thing.`
    if (s.as && names.has(s.as)) return `${at}.as: "${s.as}" is there twice`
    if (s.as) names.add(s.as)
  }
  return steps
}

/** `run` does one of them, and gives what came of it or why it did not work. */
export async function runSteps(steps: Step[], run: (s: Step & { input: Record<string, unknown> }) => Promise<{ result: unknown } | { error: string }>): Promise<Done[]> {
  const ids = new Map<string, string>(), names = new Set<string>(), out: Done[] = []
  for (const [i, s] of steps.entries()) {
    const head = { step: i + 1, tool: s.tool, ...(s.as ? { as: s.as } : {}) }
    const missing = named(s.input, names).find((n) => !ids.has(n))
    const done = missing ? { error: `Not done: "$${missing}" is not there, its step did not work.` } : await run({ ...s, input: (filled(s.input ?? {}, ids) ?? {}) as Record<string, unknown> })
    if (s.as) names.add(s.as)
    const id = 'result' in done ? idOf(done.result) : undefined
    if (s.as && id) ids.set(s.as, id)
    out.push({ ...head, ...done })
  }
  return out
}
