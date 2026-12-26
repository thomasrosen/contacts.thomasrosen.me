import { createElement, Fragment, type ReactNode } from 'react'
import { form, textOf, type Key } from './index'

/** Like tr, for gaps that are filled with elements. */
export function trx(key: Key, values: Record<string, ReactNode>): ReactNode {
  return form(textOf(key), values.n)
    .split(/(\{\w+\})/)
    .map((part, i) => createElement(Fragment, { key: i }, /^\{\w+\}$/.test(part) ? values[part.slice(1, -1)] : part))
}
