import { describe, expect, it } from 'vitest'
import { EMPTY_FILTER, filteredTasks } from '@/model/filter'
import { displayName, isDeleted, propsOf, propValue, softDeleteThing, val } from '@/model/ops'
import { assigneesOf, assignTask, byDue, createTask, deleteTask, eventsOfTask, isEmptyTask, labelsOfTask, linkTaskEvent, liveTasks, mainTaskOf, moveTaskLabel, ownTasks, responsibleFor, restoreTask, setMainTask, setTaskDate, setTaskDone, subTasks, taskOf, tasksOfEvent, tasksOfPerson, timeOf, todayDate, unassignTask, unlinkTaskEvent } from '@/model/tasks'
import { addInvented, ME, newBook, thing, twoDevices } from './book'

async function book() {
  const doc = await newBook()
  return { doc, ...addInvented(doc) }
}
type Book = Awaited<ReturnType<typeof book>>
const get = ({ doc }: Book, id: string) => taskOf(id, thing(doc, id))
const titles = (list: { title: string }[]) => list.map((x) => x.title)

describe('Tasks', () => {
  it('haben ab dem Anlegen Titel und Erstellt-Datum, Fällig nur, wenn es gesagt ist', async () => {
    const b = await book(), id = createTask(b.doc, ME, { title: ' Neu ' })
    expect(get(b, id)).toMatchObject({ title: 'Neu', created: todayDate(), due: '', done: '' })
    setTaskDate(b.doc, ME, thing(b.doc, id), 'due', '2024-08')
    expect(get(b, id).due).toBe('2024-08')
    // both are dates as everywhere
    expect(propsOf(thing(b.doc, id), 'date').map(([, p]) => p.get('label'))).toEqual(['Erstellt', 'Fällig'])
  })

  it('sagt, wann etwas dran ist, auch mit ungefährem Datum', async () => {
    const b = await book(), now = new Date(2024, 6, 4, 12)
    const at = (due: string, dueApprox = '') => timeOf({ ...get(b, b.tasks.aufräumen), due, dueApprox }, now)
    expect(at('2024-07-03')).toBe('overdue')
    expect(at('2024-07-03', '+7d')).toBe('soon')
    expect(at('2024-07-04')).toBe('today')
    expect(at('2024-07-04T11:00')).toBe('overdue')
    expect(at('2024-07-11')).toBe('soon')
    expect(at('2024-07')).toBe('later')
    expect(at('')).toBe('someday')
  })

  it('stehen in der Reihenfolge, in der sie fällig sind, erledigte zuletzt', async () => {
    const b = await book()
    setTaskDone(b.doc, ME, b.tasks.noten, true)
    expect(titles(ownTasks(b.doc, liveTasks(b.doc)).sort(byDue))).toEqual(['Kuchen backen', 'Raum anfragen', 'Keller aufräumen', 'Noten ausdrucken'])
  })
})

describe('Unter-Tasks', () => {
  it('hängen am Task und werden mit ihm erledigt; wieder geöffnet nur, was dabei erledigt wurde', async () => {
    const b = await book(), { doc, tasks } = b
    expect(titles(subTasks(doc, tasks.kuchen))).toEqual(['Äpfel kaufen', 'Mehl kaufen'])
    setTaskDone(doc, ME, tasks.äpfel, true, '2024-07-01T10:00:00.000Z')
    setTaskDone(doc, ME, tasks.kuchen, true, '2024-07-02T10:00:00.000Z')
    expect(subTasks(doc, tasks.kuchen).every((x) => x.done)).toBe(true)
    setTaskDone(doc, ME, tasks.kuchen, false)
    expect(subTasks(doc, tasks.kuchen).map((x) => !!x.done)).toEqual([true, false])
  })

  it('gehen nicht im Kreis, auch nicht, wenn zwei Geräte das gleichzeitig tun', async () => {
    const { doc, tasks } = await book()
    expect(setMainTask(doc, ME, tasks.kuchen, tasks.äpfel)).toBe(false)
    const { a, b, exchange } = twoDevices(doc)
    setMainTask(a, ME, tasks.raum, tasks.noten)
    setMainTask(b, ME, tasks.noten, tasks.raum)
    exchange()
    const mains = [tasks.raum, tasks.noten].filter((id) => !mainTaskOf(a, id))
    expect(mains).toHaveLength(1)
    expect(subTasks(a, mains[0])).toHaveLength(1)
  })

  it('kommen mit ihrem Task in den Papierkorb und zurück', async () => {
    const { doc, tasks } = await book()
    deleteTask(doc, ME, tasks.mehl)
    await new Promise((r) => setTimeout(r, 1100))
    deleteTask(doc, ME, tasks.kuchen)
    expect(isDeleted(thing(doc, tasks.äpfel))).toBe(true)
    restoreTask(doc, ME, tasks.kuchen)
    expect(isDeleted(thing(doc, tasks.äpfel))).toBe(false)
    // that one was deleted on its own before
    expect(isDeleted(thing(doc, tasks.mehl))).toBe(true)
  })
})

describe('Termine und Kategorien eines Tasks', () => {
  it('verbindet und löst Termine', async () => {
    const { doc, tasks, events } = await book()
    expect(titles(tasksOfEvent(doc, events.sommerfest))).toEqual(['Kuchen backen'])
    linkTaskEvent(doc, ME, thing(doc, tasks.kuchen), events.chorprobe)
    linkTaskEvent(doc, ME, thing(doc, tasks.kuchen), events.chorprobe)
    expect(titles(eventsOfTask(doc, thing(doc, tasks.kuchen)))).toEqual(['Sommerfest', 'Chorprobe'])
    unlinkTaskEvent(doc, ME, thing(doc, tasks.kuchen), events.sommerfest)
    expect(tasksOfEvent(doc, events.sommerfest)).toEqual([])
  })

  it('tauscht beim Ziehen von Spalte zu Spalte nur die eine Kategorie', async () => {
    const { doc, tasks, labels } = await book(), raum = thing(doc, tasks.raum), names = () => labelsOfTask(doc, raum).map((c) => c.id).sort()
    moveTaskLabel(doc, ME, raum, labels.besorgen, labels.anrufen)
    expect(names()).toEqual([labels.anrufen])
    moveTaskLabel(doc, ME, raum, labels.anrufen, labels.besorgen)
    expect(names()).toEqual([labels.besorgen])
    moveTaskLabel(doc, ME, raum, labels.besorgen, '')
    expect(names()).toEqual([])
    moveTaskLabel(doc, ME, raum, '', labels.anrufen)
    expect(names()).toEqual([labels.anrufen])
  })
})

it('kennt die Verantwortlichen, bei Schritten die des Tasks darüber', async () => {
  const { doc, tasks } = await book(), kuchen = thing(doc, tasks.kuchen), of = (id: string) => titles(tasksOfPerson(doc, id)).sort()
  const who = (id: string) => responsibleFor(doc, { id, t: thing(doc, id) })
  assignTask(doc, ME, kuchen, 'max')
  assignTask(doc, ME, kuchen, 'max')
  expect(assigneesOf(doc, kuchen).map((p) => p.id)).toEqual(['max'])
  expect(of('max')).toEqual(['Kuchen backen', 'Mehl kaufen', 'Äpfel kaufen'])
  assignTask(doc, ME, thing(doc, tasks.mehl), 'clara')
  expect([who(tasks.äpfel), who(tasks.mehl), who(tasks.raum)]).toEqual([['max'], ['clara'], []])
  expect(titles(filteredTasks(doc, { ...EMPTY_FILTER, tokens: [{ k: 'thing', id: 'max' }] }, liveTasks(doc)))).toContain('Äpfel kaufen')
  // whoever is deleted is nobody any more
  softDeleteThing(doc, ME, 'clara')
  expect(who(tasks.mehl)).toEqual(['max'])
  unassignTask(doc, ME, kuchen, 'max')
  expect(of('max')).toEqual([])
})

it('findet Tasks nach Kategorie, Termin, Gästen und Wörtern', async () => {
  const { doc, labels, events } = await book(), all = liveTasks(doc)
  const only = (k: 'orgCategory' | 'thing' | 'text', id: string) => titles(filteredTasks(doc, { ...EMPTY_FILTER, tokens: [{ k, id }] }, all)).sort()
  expect(only('orgCategory', labels.anrufen)).toEqual(['Raum anfragen'])
  expect(only('thing', events.chorprobe)).toEqual(['Noten ausdrucken'])
  // whoever is at the event it is for
  expect(only('thing', 'clara')).toEqual(['Kuchen backen'])
  expect(only('text', 'Garten')).toEqual(['Kuchen backen'])
  expect(titles(filteredTasks(doc, { ...EMPTY_FILTER, query: 'Noten' }, all))).toEqual(['Noten ausdrucken'])
})

it('hält einen ohne Eingaben für leer und nennt ihn trotzdem', async () => {
  const { doc, tasks } = await book(), id = createTask(doc, ME)
  expect(isEmptyTask(doc, id)).toBe(true)
  expect(isEmptyTask(doc, tasks.aufräumen)).toBe(false)
  expect(displayName(thing(doc, id))).toBe('Task ohne Namen')
  expect(propValue(propsOf(thing(doc, tasks.kuchen), 'note')[0][1])).toContain('Äpfeln')
  expect(val(thing(doc, tasks.äpfel), 'partOf')).toBe(tasks.kuchen)
})
