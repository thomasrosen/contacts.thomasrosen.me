import { tr } from '@/i18n'
import type { SendError } from './transfer'

/** Why it did not work, for people. */
export function reasonOf(err: unknown): string {
  const { status, kind } = err as SendError
  if (kind === 'timeout') return tr('transfer.timeout')
  if (kind === 'unreadable') return tr('transfer.unreadable')
  if (kind === 'away') return tr('servers.original-away')
  if (status === undefined) return kind === 'offline' ? tr('transfer.offline') : tr('transfer.unexpected')
  if (status === 401) return tr('transfer.password')
  if (status === 404) return tr('transfer.unknown-file')
  if (status === 413) return tr('transfer.too-big')
  if (status === 429) return tr('transfer.too-many')
  return status >= 500 ? tr('transfer.server-error', { status }) : tr('transfer.rejected', { status })
}
