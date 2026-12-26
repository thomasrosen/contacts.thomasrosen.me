import type { TableInfo } from '@/model/media'
import { TABLE } from './files'

/** What the app would find out about the table of the examples. */
export function parseCsvInfo(): TableInfo {
  const [head, ...rows] = TABLE.trim().split('\n').map((line) => line.split(';'))
  const types = ['date', 'text', 'number', 'person'] as const
  return { header: true, columns: head.map((name, i) => ({ name, type: types[i], ...(i === 2 && { unit: 'min' }) })), rows: rows.length, sample: rows }
}
