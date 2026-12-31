import { useState } from 'react'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { Link } from '@/components/icons'
import type { EventInfo } from '@/model/events'
import { getThing } from '@/model/ops'
import { createTask, dueText, linkTaskEvent, liveTasks, ownTasks, searchTasks, subTasks, tasksOfEvent, unlinkTaskEvent, byDue } from '@/model/tasks'
import { Group, RemoveButton } from '../Grouped'
import { IconButton } from '../IconButton'
import { PickExisting } from '../PickExisting'
import { NewTaskRow, TaskCircle, TaskRow } from './parts'

/** What is to be done for an event: its tasks, a new one, or one that is there already. */
export function TasksGroup({ event }: { event: EventInfo }) {
  const { doc, user } = useApp(), [linking, setLinking] = useState(false)
  const tasks = tasksOfEvent(doc, event.id), there = new Set(tasks.map((x) => x.id))
  return (
    <Group help="tasks" title={tr('common.tasks')}>
      {ownTasks(doc, tasks).map((x) => (
        <div key={x.id}>
          <TaskRow task={x} steps={(up) => subTasks(doc, up.id)} end={there.has(x.id) && <span className="py-1 opacity-60 hover:opacity-100"><RemoveButton title={tr('tasks.unlink-event', { title: event.title })} onClick={() => unlinkTaskEvent(doc, user, x.t, event.id)} /></span>} />
        </div>
      ))}
      {linking ? (
        <PickExisting
          placeholder={tr('tasks.search')}
          empty={tr('tasks.none-fitting')}
          find={(q) => searchTasks(doc, liveTasks(doc).filter((x) => !there.has(x.id)).sort(byDue), q).map((x) => ({ id: x.id, title: x.title, sub: dueText(x), icon: <TaskCircle done={!!x.done} /> }))}
          onPick={(id) => linkTaskEvent(doc, user, getThing(doc, id)!, event.id)}
          onNew={(title) => createTask(doc, user, { title, event: event.id })}
          onDone={() => setLinking(false)}
        />
      ) : (
        <NewTaskRow
          onAdd={(title) => createTask(doc, user, { title, event: event.id })}
          end={
            <IconButton title={tr('tasks.sub-link')} onClick={() => setLinking(true)}>
              <Link className="size-4.5" />
            </IconButton>
          }
        />
      )}
    </Group>
  )
}
