import type * as Y from 'yjs'
import { compact, HOME_ZONE, isDay, keepOpen, parseBlocks, readWhen, suffix, unesc, type Block, type Extras } from './caldav'
import { esc, foldLine } from './carddav'
import { momentOf, splitWhen } from './events'
import { addProp, getThing, propsOf, propValue, setProp, setVal, val } from './ops'
import type { YThing } from './schema'
import { createTask, mainTaskOf, responsibleFor, setTaskDate, setTaskDone, taskOf } from './tasks'

/*
 * Tasks for Apple's Reminders app: a second list next to the calendar (CalDAV, see src/server/caldav.ts), read and
 * written like the events (caldav.ts): only the difference to the file the device had is applied.
 *
 * - All tasks are there, also those without a date. A due date that is not known to the day ("2026", "December") only
 *   the app knows; it stays when nothing is entered on the device.
 * - Reminders shows steps of a task from such an account next to it, not below. So a step carries its task in the title:
 *   "Teig kneten (Kuchen backen)". `RELATED-TO` says it once more for apps that understand it.
 * - Labels, events and approximate dates have no place there and stay untouched.
 * - A due time reminds those responsible at that time, or everybody where nobody is, until somebody sets something else on
 *   their device. Reminders belong to the one who
 *   set them (`own`), like the alarms of an event.
 * - Priority, link, repeating and the like are kept (`Extras`) and handed back.
 */

/** What both directions compare. due: '' · "2026-12-22" · "2026-12-22T18:00"; done: a moment (ISO, UTC) or ''. */
export type Reminder = { title: string; note: string; due: string; done: string }
/** One person's alarms and the due date they were set for: once that changes in the app, they no longer fit. */
export type OwnAlarms = { due: string; lines: string[] }
export type TaskData = Reminder & { /** the task it is a step of */ main?: { id: string; uid: string; title: string }; /** who is responsible */ who: string[]; extras: Extras; createdAt: number }
export type ReadReminder = { task: Reminder; created: string; /** the UID of the task it is a step of */ main: string; extras: Extras; alarms: string[] }

function dueOf(t: YThing, id: string) {
  const { due } = taskOf(id, t), known = momentOf(due) || splitWhen(due).date
  return isDay(splitWhen(known).date) ? known : ''
}
const noteOf = (t: YThing) => propsOf(t, 'note').find(([, p]) => !p.get('day'))

/** The task as Reminders gets it. `extrasOf`: what is kept for it and for the task it is a step of. */
export function taskData(doc: Y.Doc, id: string, t: YThing, extrasOf: (id: string) => Extras | undefined): TaskData {
  const main = mainTaskOf(doc, id), note = noteOf(t)
  return {
    title: val(t, 'title').trim(),
    note: note ? propValue(note[1]) : '',
    due: dueOf(t, id),
    done: val(t, 'done').trim(),
    main: main && { id: main.id, uid: extrasOf(main.id)?.uid ?? main.id, title: val(main.t, 'title').trim() },
    who: responsibleFor(doc, { id, t }),
    extras: extrasOf(id) ?? {},
    createdAt: Number(t.get('createdAt')) || 0,
  }
}

const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, '')

/** "2026-12-22T18:00" on the clock at home → the moment in UTC. */
function moment(when: string) {
  const at = Date.parse(`${when}:00Z`)
  const clock = (ms: number) => Date.parse(new Date(ms).toLocaleString('sv-SE', { timeZone: HOME_ZONE }).replace(' ', 'T') + 'Z') - ms
  return at - clock(at - clock(at))
}

/** The file for one person. `own`: the alarms they set themselves. */
export function toReminder(id: string, d: TaskData, viewer: string, own?: OwnAlarms): string {
  const { extras } = d, timed = !!splitWhen(d.due).time
  const alarms = own?.due === d.due ? own.lines : timed && !d.done && (!d.who.length || d.who.includes(viewer)) ? ['BEGIN:VALARM', `UID:${id}-due`, 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', `TRIGGER;VALUE=DATE-TIME:${stamp(moment(d.due))}`, 'END:VALARM'] : []
  const when = (name: string) => (timed ? `${name}:${compact(d.due)}00` : `${name};VALUE=DATE:${compact(d.due)}`)
  // a series counts from its due date; without one there is nothing to repeat
  const series = d.due ? extras.series?.lines ?? [] : []
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//contacts.thomasrosen.me//Tasks//DE',
    'CALSCALE:GREGORIAN',
    'BEGIN:VTODO',
    `UID:${extras.uid ?? id}`,
    `DTSTAMP:${stamp(d.createdAt)}`,
    `CREATED:${stamp(d.createdAt)}`,
    `SEQUENCE:${extras.sequence ?? 0}`,
    `SUMMARY:${esc([d.title, suffix(d.main?.title ?? '')].filter(Boolean).join(' '))}`,
    ...(d.note ? [`DESCRIPTION:${esc(d.note)}`] : []),
    ...(series.length ? [when('DTSTART')] : []),
    ...(d.due ? [when('DUE')] : []),
    ...(d.done ? ['STATUS:COMPLETED', 'PERCENT-COMPLETE:100', `COMPLETED:${stamp(Date.parse(d.done) || d.createdAt)}`] : ['STATUS:NEEDS-ACTION']),
    ...(d.main ? [`RELATED-TO;RELTYPE=PARENT:${d.main.uid}`] : []),
    ...series,
    ...(extras.lines ?? []),
    ...alarms,
    'END:VTODO',
    'END:VCALENDAR',
  ]
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

/** Lines the app has its own place for, or writes itself. */
const OURS = new Set(['UID', 'DTSTAMP', 'CREATED', 'LAST-MODIFIED', 'SEQUENCE', 'SUMMARY', 'DESCRIPTION', 'DTSTART', 'DUE', 'DURATION', 'STATUS', 'PERCENT-COMPLETE', 'COMPLETED', 'RELATED-TO'])
const SERIES = new Set(['RRULE', 'EXDATE', 'RDATE', 'EXRULE'])

/** What a device sends; throws when it is no reminder. */
export function readReminder(text: string): ReadReminder {
  const all = parseBlocks(text).blocks.find((b) => b.name === 'VCALENDAR')?.blocks.filter((b) => b.name === 'VTODO') ?? []
  const one = (b: Block, name: string) => b.lines.find((l) => l.name === name)
  const main = all.find((b) => !one(b, 'RECURRENCE-ID')) ?? all[0]
  if (!main) throw new Error('no reminder')
  const textOf = (name: string) => unesc(one(main, name)?.value ?? '')
  const dueLine = one(main, 'DUE'), due = dueLine ? readWhen(dueLine) : ''
  if (dueLine && !isDay(splitWhen(due).date)) throw new Error('no date')
  const at = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(textOf('COMPLETED').trim())
  const done = !!at || textOf('STATUS').trim().toUpperCase() === 'COMPLETED'
  const moment = at ? Date.parse(`${at[1]}-${at[2]}-${at[3]}T${at[4]}:${at[5]}:${at[6]}Z`) : NaN
  const created = one(main, 'CREATED')
  const day = created ? splitWhen(readWhen(created)).date : ''
  return {
    task: { title: textOf('SUMMARY').trim(), note: textOf('DESCRIPTION'), due, done: done ? new Date(Number.isNaN(moment) ? Date.now() : moment).toISOString() : '' },
    created: isDay(day) ? day : '',
    main: main.lines.find((l) => l.name === 'RELATED-TO' && (l.params.RELTYPE ?? 'PARENT').toUpperCase() === 'PARENT')?.value.trim() ?? '',
    extras: {
      uid: textOf('UID').trim() || undefined,
      sequence: Number(textOf('SEQUENCE')) || 0,
      lines: main.lines.filter((l) => !OURS.has(l.name) && !SERIES.has(l.name) && l.name !== 'RECURRENCE-ID').map((l) => l.raw),
      series: one(main, 'RRULE') ? { lines: main.lines.filter((l) => SERIES.has(l.name)).map((l) => l.raw), zones: [], changed: [] } : undefined,
    },
    alarms: main.blocks.filter((b) => b.name === 'VALARM').flatMap((b) => b.raw),
  }
}

/** A task changed on a device; `data` is what it had. */
export function applyReminder(doc: Y.Doc, user: string, id: string, data: TaskData, next: ReadReminder): Extras {
  const t = getThing(doc, id)!, was = readReminder(toReminder(id, data, user)).task, now = next.task
  doc.transact(() => {
    if (now.title !== was.title) {
      const end = suffix(data.main?.title ?? '')
      setVal(doc, user, t, 'title', (end && now.title.endsWith(end) ? now.title.slice(0, -end.length) : now.title).trim())
    }
    if (now.note.trim() !== was.note.trim()) {
      const note = noteOf(t)
      if (note) setProp(doc, user, t, note[0], 'value', now.note)
      else if (now.note.trim()) addProp(doc, user, t, 'note', { value: now.note, text: true })
    }
    if (now.due !== was.due) setTaskDate(doc, user, t, 'due', keepOpen(taskOf(id, t).due, now.due))
    if (!!now.done !== !!was.done) setTaskDone(doc, user, id, !!now.done, now.done || undefined)
  })
  return next.extras
}

/** A task entered on a device. */
export function createFromReminder(doc: Y.Doc, user: string, id: string, next: ReadReminder, idOf: (uid: string) => string | undefined): Extras {
  const { title, note, due, done } = next.task
  doc.transact(() => {
    createTask(doc, user, { title, due, main: next.main ? idOf(next.main) : undefined }, id)
    const t = getThing(doc, id)!
    if (next.created) setTaskDate(doc, user, t, 'created', next.created)
    if (note.trim()) addProp(doc, user, t, 'note', { value: note, text: true })
    if (done) setTaskDone(doc, user, id, true, done)
  })
  return next.extras
}
