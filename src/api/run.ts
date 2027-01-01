import * as Y from 'yjs'
import type { Key } from '../i18n'
import { keysOwner } from '../model/apiKeys'
import { areasForFile } from '../model/areas/files'
import { MAIN } from '../model/areas/scope'
import { NotYours } from '../model/areas/takeOut'
import { mediaKind, type ExifTag, type Media, type MediaLink, type MediaPatch, type MediaProps, type PreviewSize, type TextPart } from '../model/media'
import type { PilesOf } from '../model/mediaFar'
import type { Pile } from '../model/piles'
import { getThing, isDeleted, isShell, kindOf, linksOf } from '../model/ops'
import type { YThing } from '../model/schema'
import type { TextVersion } from '../model/writtenText'
import { areaOfKind, areaOfMedia, type Area, type Permission, type Verb } from './permissions'
import { wrong, type Of, type Schema } from './schema'

/*
 * Everything that can be done by hand in the app, as an action with a name: what it takes, what it needs
 * and what it does. The same code runs on this device (local.ts, no key) and on the server for whoever has
 * an API key (src/server/mcp.ts makes a tool of every action). There is no other way in: actions are not
 * reachable from outside by themselves.
 *
 * API keys are not here on purpose, and nothing here may touch them (see model/apiKeys.ts).
 */

/** The library of photos and files: here from the device, on the server from its own tables. */
export type Library = {
  all(): Media[] | Promise<Media[]>
  change(id: string, patch: MediaPatch): Promise<Media>
  add(file: { name: string; mime: string; data: Uint8Array; props: MediaProps; links: MediaLink[] }): Promise<Media>
  /** what was written in it, else what was read or said in it */
  text(id: string): Promise<TextPart[] | null>
  /** photos whose stack knows a better date, each with the one that knows it (stacks.ts) */
  dated(): Promise<[string, string][]>
  /** stacks in stacks, from the whole gallery on (piles.ts) */
  piles(q: PilesOf): Promise<(string | Pile)[]>
  /** who and what is mentioned in which text (`@{ID}`) */
  mentions(): Promise<{ thing: string; media: string }[]>
  /** files in which one of these can be read: pictures, videos, PDFs. More than that may be among them */
  reading(words: string[]): Promise<string[]>
  /** what a text said before, the newest first */
  versions(id: string): Promise<TextVersion[]>
  /** replaces what is written in a text file */
  write(id: string, text: string): Promise<void>
  exif(id: string): Promise<ExifTag[]>
  /** the file itself, or a small picture of it */
  data(m: Media, size: 'original' | PreviewSize): Promise<{ mime: string; data: Uint8Array } | null>
  /** cuts a square out (percent), stores it as a profile picture and gives its id */
  cut(m: Media, at?: { x: number; y: number; r: number }): Promise<string>
}
export type Picture = { mime: string; data: Uint8Array }
export type Context = {
  doc: Y.Doc
  /** whose doing it is */
  user: string
  library: Library
  may(p: Permission): boolean
}

/** Something the caller can do something about; anything else is an error of ours and its text stays here. */
export class ApiError extends Error {
  readonly code: 'input' | 'permission' | 'missing'
  constructor(code: 'input' | 'permission' | 'missing', message: string) {
    super(message)
    this.code = code
  }
}
export const bad = (message: string) => new ApiError('input', message)

/** read: changes nothing. add: only adds. change: replaces something (its history stays). danger: takes something away. */
export type Effect = 'read' | 'add' | 'change' | 'danger'
export type Action = {
  name: string
  title: Key
  about: string
  effect: Effect
  /** always needed; more may be asked for while it runs, by what it is about */
  needs: Permission[]
  input: Schema
  /**
   * Says in one sentence what would happen, without doing it. Whatever has it is only done over MCP once the
   * person said yes: everything that is `danger`, and what they want to decide on themselves (a new category).
   */
  preview?: (c: Context, input: never) => string | Promise<string>
  run: (c: Context, input: never) => unknown
}
export const action = <S extends Schema>(a: Omit<Action, 'preview' | 'run' | 'input'> & { input: S; preview?: (c: Context, input: Of<S>) => string | Promise<string>; run: (c: Context, input: Of<S>) => unknown }): Action => a as unknown as Action

/** Needs the person's yes. */
export const asks = (a: Action) => !!a.preview

/** An answer with a picture or a file next to it. */
export class WithPicture {
  readonly json: unknown
  readonly picture: Picture
  constructor(json: unknown, picture: Picture) {
    this.json = json
    this.picture = picture
  }
}

export function need(c: Context, ...all: Permission[]) {
  const missing = all.filter((p) => !c.may(p))
  if (missing.length) throw new ApiError('permission', `This API key has no permission for: ${missing.join(', ')}. The person can change that in the app: Settings, Developer Tools, API Keys.`)
}
export const areaOf = (t: YThing): Area => areaOfKind(kindOf(t))

/** A thing that is there and of one of these kinds; asks for the permission for it. */
export function thing(c: Context, id: string, verb: Verb, kinds?: readonly string[], deleted = false): YThing {
  const t = getThing(c.doc, id)
  // one they have nothing of is there as long as a connection leads to it: something can be entered about it
  // what may not be read is said to be missing: otherwise ids could be tried
  if (!t || (!deleted && isDeleted(t) && !(isShell(t) && linksOf(c.doc, id, true).length)) || (kinds && !kinds.includes(kindOf(t))) || !c.may(`${areaOf(t)}.read` as Permission)) throw new ApiError('missing', `Nothing${kinds ? ` of kind ${kinds.join('/')}` : ''} with id "${id}". Use "search" to find ids.`)
  need(c, `${areaOf(t)}.${verb}` as Permission)
  return t
}
/** Whether it may be read. Notes on files and spots stand where they belong (get_notes); a note is as private as what it is on. Facts have actions of their own. */
export function sees(c: Context, m: Media): boolean {
  if (m.props.comment || m.props.fact || !c.may(`${areaOfMedia(m)}.read`)) return false
  const t = m.props.noteOf ? getThing(c.doc, m.props.noteOf) : undefined
  return !m.props.noteOf || (!!t && !isDeleted(t) && c.may(`${areaOf(t)}.read`))
}
/**
 * Puts a file into the library. No areas named: where what it belongs to is (a comment or transcript where its
 * file is), else only in the own area of whoever adds it (model/areas/files.ts).
 */
export async function addMedia(c: Context, file: Parameters<Library['add']>[0]): Promise<Media> {
  if (file.props.areas?.length) return c.library.add(file)
  const on = file.props.comment?.on ?? file.props.transcriptOf
  const other = on && !getThing(c.doc, on) ? (await c.library.all()).find((m) => m.id === on) : undefined
  const areas = areasForFile(c.doc, c.user, { things: file.links.map((l) => l.thing), props: file.props }, (id) => (id === other?.id ? other : undefined))
  // the first area alone is not written down
  return c.library.add({ ...file, props: { ...file.props, areas: areas.length === 1 && areas[0] === MAIN ? undefined : areas } })
}
export async function media(c: Context, id: string, verb: Verb): Promise<Media> {
  const m = (await c.library.all()).find((x) => x.id === id && !x.purged)
  if (!m || !sees(c, m)) throw new ApiError('missing', `No photo or file with id "${id}". Use "list_media" to find ids.`)
  need(c, `${areaOfMedia(m)}.${verb}` as Permission)
  if (m.props.noteOf) thing(c, m.props.noteOf, verb)
  return m
}
export const mediaName = (m: Media) => m.props.title || m.name || mediaKind(m)

export type Actions = ReadonlyMap<string, Action>
export function check(actions: Actions, c: Context, name: string, input: unknown): Action {
  const a = actions.get(name)
  if (!a) throw new ApiError('missing', `There is no "${name}".`)
  need(c, ...a.needs)
  const e = wrong(a.input, input)
  if (e) throw bad(e)
  return a
}
export async function runAction(actions: Actions, c: Context, name: string, input: unknown = {}): Promise<unknown> {
  const a = check(actions, c, name, input)
  const guard = watchKeys(c.doc)
  try {
    return await a.run(c, input as never)
  } catch (err) {
    // taking out what is not theirs: said like everything else an action can not do
    if (err instanceof NotYours) throw new ApiError('permission', `${err.message} See get_help, topic "areas".`)
    throw err
  } finally {
    guard()
  }
}

/** The last line of defence: an action that changed the API keys fails, and nothing it did is kept. */
function watchKeys(doc: Y.Doc) {
  let touched = false
  const see = (t: Y.Transaction) => {
    if (!t.local) return
    for (const type of t.changed.keys()) {
      let root = type as { _item: Y.Item | null }
      while (root._item) root = root._item.parent as typeof root
      if (keysOwner(Y.findRootTypeKey(root as Y.AbstractType<unknown>))) touched = true
    }
  }
  doc.on('afterTransaction', see)
  return () => {
    doc.off('afterTransaction', see)
    if (touched) throw new Error('An action changed the API keys')
  }
}
