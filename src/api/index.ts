import { areas } from './actions/areas'
import { notes } from './actions/notes'
import { events } from './actions/events'
import { facts } from './actions/facts'
import { help } from './actions/help'
import { lists } from './actions/lists'
import { links } from './actions/links'
import { mediaActions } from './actions/media'
import { moneyActions } from './actions/money'
import { people } from './actions/people'
import { reading } from './actions/read'
import { tasks } from './actions/tasks'
import type { Actions } from './run'

/**
 * Everything the app can do, by name. Whatever is new in the app goes here too: that alone makes it a
 * tool of the MCP server (src/server/mcp.ts) and shows it in the texts.
 */
export const ACTIONS: Actions = new Map([...reading, ...help, ...people, ...facts, ...events, ...tasks, ...lists, ...mediaActions, ...moneyActions, ...links, ...notes, ...areas].map((a) => [a.name, a]))
export { BATCH, batchAbout, batchInput, MAX_STEPS, runSteps, stepsOf, type Done, type Step } from './batch'
export { ApiError, asks, check, runAction, WithPicture, type Action, type Context, type Effect, type Library } from './run'
