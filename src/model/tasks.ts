import { locale } from '../i18n'
import type * as Y from 'yjs'
import { eventOf, parseHours, span, splitWhen, startsAt, whenText, wordSearch, type Dated, type EventInfo } from './events'
import { addProp, createThing, dateWithLabel, displayName, getThing, isDeleted, kindOf, liveThings, memoDoc, nextTo, propsOf, propValue, removeProp, resolveWho, setProp, setVal, softDeleteThing, val } from './ops'
import { approxDays, parseApprox } from './period'
import { addOrgCategory, categoriesOf } from './places'
import { getRoots, KIND, type YProp, type YThing } from './schema'

/*
 * Tasks: something that is to be done, with a date until when.
 *
 * - `title`; `note`: what it is about, written like every other text (notes.ts), so it is a document too.
 * - Its dates "Erstellt" and "Fällig" are props `date` as everywhere (events.ts): any part may be missing, each can be
 *   approximate, and the due one may have a time of day.
 * - `done`: the moment it was ticked off (ISO, in UTC); without it the task is open.
 * - `partOf`: the task it is a step of. A step is a task of its own, with everything a task has.
 * - `assignee`: one per person who is responsible for it. A step without one is taken care of by those of the task above.
 * - `event`: one per event it belongs to. `orgCategory`: one per label (places.ts, `usedFor` task).
 */

/** What its dates are called where they are kept. */
export const TASK_DATES = { created: 'Erstellt', due: 'Fällig' } as const
export type TaskDate = keyof typeof TASK_DATES

export type TaskInfo = { id: string; t: YThing; title: string; created: string; createdApprox: string; due: string; dueApprox: string; /** when it was ticked off; '' while it is open */ done: string }

const dateIn = (t: YThing | undefined, which: TaskDate): [string, YProp] | undefined => dateWithLabel(t, TASK_DATES[which])
export function taskOf(id: string, t: YThing): TaskInfo {
  const created = dateIn(t, 'created')?.[1], due = dateIn(t, 'due')?.[1]
  return {
    id,
    t,
    title: displayName(t),
    created: created ? propValue(created).trim() : '',
    createdApprox: String(created?.get('approx') ?? ''),
    due: due ? propValue(due).trim() : '',
    dueApprox: String(due?.get('approx') ?? ''),
    done: val(t, 'done').trim(),
  }
}
export const setTaskDate = (doc: Y.Doc, user: string, t: YThing, which: TaskDate, v: string) => {
  const entry = dateIn(t, which)
  if (entry) setProp(doc, user, t, entry[0], 'value', v)
  else if (v) addProp(doc, user, t, 'date', { label: TASK_DATES[which], value: v })
}
/** How exact it is, as for every date (`approx`). */
export const setTaskApprox = (doc: Y.Doc, user: string, t: YThing, which: TaskDate, v: string) => {
  const entry = dateIn(t, which)
  if (entry) setProp(doc, user, t, entry[0], 'approx', v)
}

const KEYS = ['title', 'date', 'done', 'partOf']
/** All of them, also the steps. */
export const liveTasks = (doc: Y.Doc): TaskInfo[] => memoDoc(doc, 'tasks', { keys: KEYS }, () => liveThings(doc, KIND.task).map(([id, t]) => taskOf(id, t)))

// ---------------------------------------------------------------- when

const DAY = 86400000
/** Its due date as something with a beginning, for what events have. */
const dated = (task: Pick<TaskInfo, 'due' | 'dueApprox'>): Dated => ({ start: task.due, end: '', startApprox: task.dueApprox, endApprox: '' })
/** "Di. 22. Dez. 2026 · 18:00 Uhr"; '' without one. */
export const dueText = (task: Pick<TaskInfo, 'due' | 'dueApprox'>) => whenText(dated(task))

/** The last moment its due date can mean: the end of that day, month or year, and what "about" adds. */
export function dueBy(task: Pick<TaskInfo, 'due' | 'dueApprox'>): number | null {
  const all = span(task.due)
  if (!all) return null
  if (splitWhen(task.due).time?.h !== undefined) return all[1].getTime() + parseHours(task.dueApprox).later * 3600_000
  const { later } = parseApprox(task.dueApprox), days = approxDays(later)
  if (days) return all[1].getTime() + days * DAY
  const end = new Date(all[1])
  end.setMonth(end.getMonth() + later)
  return end.getTime()
}

/** In which part of the list a task stands. */
export const TASK_TIMES = ['overdue', 'today', 'soon', 'later', 'someday', 'done'] as const
export type TaskTime = (typeof TASK_TIMES)[number]
export function timeOf(task: TaskInfo, now = new Date()): TaskTime {
  if (task.done) return 'done'
  const by = dueBy(task)
  if (by === null) return 'someday'
  if (by <= now.getTime()) return 'overdue'
  const day = (add: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + add).getTime()
  return by <= day(1) ? 'today' : by <= day(8) ? 'soon' : 'later'
}
export const isOverdue = (task: TaskInfo, now = new Date()) => timeOf(task, now) === 'overdue'

const madeAt = (task: TaskInfo) => Number(task.t.get('createdAt')) || 0
/** What is due first on top, then without a date in the order they were made; ticked off ones last, the latest first. */
export function byDue(a: TaskInfo, b: TaskInfo) {
  if (a.done || b.done) return !a.done ? -1 : !b.done ? 1 : b.done.localeCompare(a.done)
  const x = dueBy(a) ?? Infinity, y = dueBy(b) ?? Infinity
  return (x === y ? 0 : x - y) || madeAt(a) - madeAt(b) || a.title.localeCompare(b.title, locale)
}

// ---------------------------------------------------------------- steps

const liveTask = (doc: Y.Doc, id: string) => {
  const t = getThing(doc, id)
  return t && kindOf(t) === KIND.task && !isDeleted(t) ? t : undefined
}
const above = (doc: Y.Doc, id: string) => {
  const main = val(liveTask(doc, id), 'partOf')
  return main !== id && liveTask(doc, main) ? main : ''
}
/** The task this one is a step of. */
export function mainTaskOf(doc: Y.Doc, id: string): TaskInfo | undefined {
  const main = above(doc, id)
  if (!main) return undefined
  // two devices at once may have made two tasks steps of each other: then the one with the first id is the main one
  const seen = [id]
  for (let up = main; up; up = above(doc, up)) {
    if (up === id && seen.every((x) => x >= id)) return undefined
    if (seen.includes(up)) break
    seen.push(up)
  }
  return taskOf(main, getThing(doc, main)!)
}
/** All tasks it is a step of, the closest first. */
export function tasksAbove(doc: Y.Doc, id: string): TaskInfo[] {
  const main = mainTaskOf(doc, id)
  return main ? [main, ...tasksAbove(doc, main.id)] : []
}
/** Its steps in the order they were made; ticked off ones keep their place. */
export function subTasks(doc: Y.Doc, id: string): TaskInfo[] {
  const byMain = memoDoc(doc, 'subTasks', { keys: KEYS }, () => {
    const map = new Map<string, TaskInfo[]>()
    for (const task of liveTasks(doc)) {
      const main = mainTaskOf(doc, task.id)
      if (main) map.set(main.id, [...(map.get(main.id) ?? []), task])
    }
    for (const list of map.values()) list.sort((a, b) => madeAt(a) - madeAt(b) || a.title.localeCompare(b.title, locale))
    return map
  })
  return byMain.get(id) ?? []
}
/** Its steps, and the steps of those. */
export const allSubTasks = (doc: Y.Doc, id: string): TaskInfo[] => subTasks(doc, id).flatMap((x) => [x, ...allSubTasks(doc, x.id)])
/** What a list shows on its own: a step stands under its task, unless only the step is in the list. */
export function ownTasks(doc: Y.Doc, tasks: TaskInfo[]) {
  const there = new Set(tasks.map((x) => x.id))
  return tasks.filter((x) => !tasksAbove(doc, x.id).some((up) => there.has(up.id)))
}
/** Makes it a step of another one; '' makes it a task of its own. False where that would go round in a circle. */
export function setMainTask(doc: Y.Doc, user: string, id: string, main: string): boolean {
  const t = getThing(doc, id)
  if (!t || main === id || (main && (!liveTask(doc, main) || tasksAbove(doc, main).some((x) => x.id === id)))) return false
  if (main || val(t, 'partOf')) setVal(doc, user, t, 'partOf', main)
  return true
}

/** What could still become a step of this one: tasks of their own that it is not a step of; the open ones first. */
export function linkableTasks(doc: Y.Doc, id: string) {
  const above = new Set(tasksAbove(doc, id).map((x) => x.id))
  return liveTasks(doc).filter((x) => x.id !== id && !above.has(x.id) && !mainTaskOf(doc, x.id)).sort(byDue)
}
/** Those with these words in their name, label or description. */
export function searchTasks(doc: Y.Doc, tasks: TaskInfo[], query: string) {
  if (!query.trim()) return tasks
  const found = wordSearch(query)
  return tasks.filter((x) => found([x.title, ...categoriesOf(doc, x.t).map((c) => c.label), ...propsOf(x.t, 'note').map(([, p]) => propValue(p))]))
}

// ---------------------------------------------------------------- making, ticking off, deleting

const pad = (n: number) => String(n).padStart(2, '0')
export const todayDate = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

export type NewTask = { title?: string; /** the event it is for */ event?: string; /** the task it is a step of */ main?: string; /** who is responsible */ who?: string; labels?: string[]; due?: string; dueApprox?: string }
/** A new one, made today. Out of the page of an event or of another task it goes where that is. */
export function createTask(doc: Y.Doc, user: string, { title = '', event, main, who, labels = [], due = '', dueApprox }: NewTask = {}, id?: string): string {
  return nextTo(doc, [main, event], () =>
    createThing(
      doc,
      user,
      KIND.task,
      [
        { key: 'title', value: title.trim() },
        { key: 'date', label: TASK_DATES.created, value: todayDate() },
        ...(due ? [{ key: 'date', label: TASK_DATES.due, value: due, ...(dueApprox ? { extra: { approx: dueApprox } } : {}) }] : []),
        ...(main ? [{ key: 'partOf', value: main }] : []),
        ...(event ? [{ key: 'event', value: event }] : []),
        ...(who ? [{ key: 'assignee', value: who }] : []),
        ...labels.map((value) => ({ key: 'orgCategory', value })),
      ],
      id,
    ),
  )
}

/** Ticks it off with all steps still open, as in Apple's Reminders; or opens it again, with the steps that were ticked off by that. */
export function setTaskDone(doc: Y.Doc, user: string, id: string, done: boolean, at = new Date().toISOString()) {
  const t = getThing(doc, id)
  if (!t) return
  const was = val(t, 'done').trim()
  if (!!was === done) return
  doc.transact(() => {
    for (const x of allSubTasks(doc, id)) if (done ? !x.done : x.done === was) setVal(doc, user, x.t, 'done', done ? at : '')
    setVal(doc, user, t, 'done', done ? at : '')
  })
}

/** Into the trash, with its steps. */
export function deleteTask(doc: Y.Doc, user: string, id: string) {
  const steps = allSubTasks(doc, id)
  doc.transact(() => {
    for (const x of steps) softDeleteThing(doc, user, x.id)
    softDeleteThing(doc, user, id)
  })
}
/** Brings it back, with the steps that were deleted together with it. */
export function restoreTask(doc: Y.Doc, user: string, id: string) {
  const at = Number(getThing(doc, id)?.get('deletedAt'))
  const together = [...getRoots(doc).things].filter(([, t]) => kindOf(t) === KIND.task && Math.abs(Number(t.get('deletedAt')) - at) < 1000)
  const ids = new Set([id])
  // a Set also visits what is added on the way: the steps of steps
  for (const main of ids) for (const [x, t] of together) if (val(t, 'partOf') === main) ids.add(x)
  doc.transact(() => {
    for (const x of ids) softDeleteThing(doc, user, x, false)
  })
}
/** Nothing was entered: it goes away again when it is left. */
export const isEmptyTask = (doc: Y.Doc, id: string) => {
  const t = liveTask(doc, id)
  return !!t && !['title', 'note', 'assignee', 'event', 'orgCategory', 'partOf'].some((k) => propsOf(t, k).some(([, p]) => propValue(p).trim())) && !taskOf(id, t).due && !subTasks(doc, id).length
}

// ---------------------------------------------------------------- who is responsible

/** The people who are responsible for it, each once; those deleted are left out, as with events (`eventPeople`). */
export function assigneesOf(doc: Y.Doc, t: YThing): { propId: string; id: string }[] {
  const seen = new Set<string>()
  return propsOf(t, 'assignee').flatMap(([propId, p]) => {
    const id = resolveWho(doc, propValue(p))
    if (seen.has(id) || isDeleted(getThing(doc, id))) return []
    seen.add(id)
    return [{ propId, id }]
  })
}
/** Who takes care of it: for a step without people of its own those of the closest task above that has some. */
export const responsibleFor = (doc: Y.Doc, task: Pick<TaskInfo, 'id' | 't'>): string[] =>
  [task, ...tasksAbove(doc, task.id)].map((x) => assigneesOf(doc, x.t).map((p) => p.id)).find((l) => l.length) ?? []
export function assignTask(doc: Y.Doc, user: string, t: YThing, who: string) {
  if (!assigneesOf(doc, t).some((p) => p.id === who)) addProp(doc, user, t, 'assignee', { value: who })
}
export function unassignTask(doc: Y.Doc, user: string, t: YThing, who: string) {
  for (const [propId, p] of propsOf(t, 'assignee')) if (resolveWho(doc, propValue(p)) === who) removeProp(doc, user, t, propId)
}
/** The tasks a person is responsible for, also through the task above; the open ones first. */
export function tasksOfPerson(doc: Y.Doc, who: string): TaskInfo[] {
  const byPerson = memoDoc(doc, 'tasksOfPerson', { keys: [...KEYS, 'assignee'] }, () => {
    const map = new Map<string, TaskInfo[]>()
    for (const task of liveTasks(doc)) for (const id of responsibleFor(doc, task)) map.set(id, [...(map.get(id) ?? []), task])
    return map
  })
  return [...(byPerson.get(who) ?? [])].sort(byDue)
}

// ---------------------------------------------------------------- events and labels

/** The events it belongs to, each once, by when they are. */
export function eventsOfTask(doc: Y.Doc, t: YThing): (EventInfo & { propId: string })[] {
  const seen = new Set<string>()
  return propsOf(t, 'event')
    .flatMap(([propId, p]) => {
      const id = resolveWho(doc, propValue(p)), e = getThing(doc, id)
      if (!e || seen.has(id) || isDeleted(e) || kindOf(e) !== KIND.event) return []
      seen.add(id)
      return [{ ...eventOf(id, e), propId }]
    })
    .sort((a, b) => (startsAt(a) ?? Infinity) - (startsAt(b) ?? Infinity))
}
/** The tasks of an event, the open ones first. */
export function tasksOfEvent(doc: Y.Doc, event: string): TaskInfo[] {
  const byEvent = memoDoc(doc, 'tasksOfEvent', { keys: [...KEYS, 'event'] }, () => {
    const map = new Map<string, TaskInfo[]>()
    for (const task of liveTasks(doc)) for (const id of new Set(propsOf(task.t, 'event').map(([, p]) => resolveWho(doc, propValue(p))))) map.set(id, [...(map.get(id) ?? []), task])
    return map
  })
  return [...(byEvent.get(event) ?? [])].sort(byDue)
}
export function linkTaskEvent(doc: Y.Doc, user: string, t: YThing, event: string) {
  if (!eventsOfTask(doc, t).some((e) => e.id === event)) addProp(doc, user, t, 'event', { value: event })
}
export function unlinkTaskEvent(doc: Y.Doc, user: string, t: YThing, event: string) {
  for (const [propId, p] of propsOf(t, 'event')) if (resolveWho(doc, propValue(p)) === event) removeProp(doc, user, t, propId)
}

/** The labels of a task, each once. */
export const labelsOfTask = (doc: Y.Doc, t: YThing) => categoriesOf(doc, t).filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i)
/** From one column to another: the label it was picked up from goes, the new one comes ('' is the column without one). */
export function moveTaskLabel(doc: Y.Doc, user: string, t: YThing, from: string, to: string) {
  if (from === to) return
  doc.transact(() => {
    const has = categoriesOf(doc, t)
    // without a label is without any
    for (const c of has) if (c.id === from || !to) removeProp(doc, user, t, c.propId)
    if (to && !has.some((c) => c.id === to)) addOrgCategory(doc, user, t, to)
  })
}
