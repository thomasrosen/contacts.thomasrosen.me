import { addProp, getThing, setVal } from '../../model/ops'
import { addOrgCategory, categoriesOf, orgCategories } from '../../model/places'
import { KIND, type YThing } from '../../model/schema'
import { assignTask, createTask, linkTaskEvent, setMainTask, setTaskApprox, setTaskDate, setTaskDone, TASK_DATES, type TaskDate } from '../../model/tasks'
import { task } from '../describe'
import { addSources, sources } from '../given'
import { action, bad, thing, type Context } from '../run'
import { approx, id, list, maybe, moment, object, text, yes, type Of } from '../schema'

/* Tasks: what is to be done. */

const fields = {
  due: maybe(moment('Until when it is to be done; empty: no date.')),
  dueApprox: maybe(approx('For "due".')),
  created: maybe(moment('When it came up. Left out for a new one: today.')),
  createdApprox: maybe(approx('For "created".')),
  done: maybe(yes('It is done: also ticks off its subtasks that are still open. false: open again.')),
  partOf: maybe(text('Id of the task it is a subtask of; empty: it is a task of its own.', { maxLength: 100 })),
  responsible: maybe(list(id('Id of a person.'), 'People who are responsible for it, added to those there are. A subtask without any is taken care of by those of its task.', 50)),
  events: maybe(list(id('Id of an event.'), 'Events it is for, added to those it has.', 20)),
  labels: maybe(list(id('Id of a label.'), 'Labels to add, only from get_options (those with "task" in usedFor). They are the columns of the board.', 20)),
  note: maybe(text('Its description in Markdown, added to what is there. Change one that is there with change_note.', { minLength: 1, maxLength: 100_000 })),
  sources,
}
async function fill(c: Context, x: string, t: YThing, i: { [K in keyof typeof fields]?: Of<(typeof fields)[K]> }) {
  const { doc, user } = c
  for (const which of Object.keys(TASK_DATES) as TaskDate[]) {
    const at = i[which], about = i[`${which}Approx`]
    if (at !== undefined) setTaskDate(doc, user, t, which, at)
    if (about !== undefined) setTaskApprox(doc, user, t, which, about)
  }
  if (i.partOf !== undefined) {
    if (i.partOf) thing(c, i.partOf, 'read', [KIND.task])
    if (!setMainTask(doc, user, x, i.partOf)) throw bad('A task cannot be a subtask of itself')
  }
  for (const p of i.responsible ?? []) {
    thing(c, p, 'read', [KIND.person])
    assignTask(doc, user, t, p)
  }
  for (const e of i.events ?? []) {
    thing(c, e, 'read', [KIND.event])
    linkTaskEvent(doc, user, t, e)
  }
  for (const l of new Set(i.labels ?? [])) {
    if (!orgCategories(doc).some((k) => k.id === l && k.uses.includes('task'))) throw bad(`No label "${l}" for a task. get_options lists them (usedFor "task").`)
    if (!categoriesOf(doc, t).some((k) => k.id === l)) addOrgCategory(doc, user, t, l)
  }
  if (i.note) addProp(doc, user, t, 'note', { value: i.note, text: true })
  if (i.done !== undefined) setTaskDone(doc, user, x, i.done)
  await addSources(c, t, i.sources)
}

export const tasks = [
  action({
    name: 'create_task',
    title: 'api.create-task',
    about: 'Adds a task: something that is to be done, with a date until when, a description, labels, subtasks (partOf), who is responsible and the events it is for. Look with list (kind task) first whether it is there already. What happens at a time is an event, not a task.',
    effect: 'add',
    needs: ['events.write', 'events.read'],
    input: object({ title: text('What is to be done, short.', { minLength: 1, maxLength: 500 }), ...fields }),
    run: async (c, i) => {
      // together with these, so that it goes where they are
      if (i.partOf) thing(c, i.partOf, 'read', [KIND.task])
      for (const e of i.events ?? []) thing(c, e, 'read', [KIND.event])
      const x = createTask(c.doc, c.user, { title: i.title, event: i.events?.[0], main: i.partOf || undefined }), t = getThing(c.doc, x)!
      await fill(c, x, t, i)
      return task(c, x, t, true)
    },
  }),
  action({
    name: 'change_task',
    title: 'api.change-task',
    about: 'Changes a task or ticks it off (done), or adds people who are responsible, events, labels and a description. These are taken away with remove_field.',
    effect: 'change',
    needs: ['events.write', 'events.read'],
    input: object({ id: id('Id of the task.'), title: maybe(text('New title.', { minLength: 1, maxLength: 500 })), ...fields }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'write', [KIND.task])
      if (i.title) setVal(c.doc, c.user, t, 'title', i.title.trim())
      await fill(c, i.id, t, i)
      return task(c, i.id, t, true)
    },
  }),
]
