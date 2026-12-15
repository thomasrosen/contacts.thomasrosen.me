import { useSyncExternalStore } from 'react'

/*
 * Dark mode follows the system setting (index.css: prefers-color-scheme). For things drawn
 * outside CSS (graph canvas, map styles) this tells whether it is dark right now.
 */
const query = () => window.matchMedia('(prefers-color-scheme: dark)')

export const isDark = () => query().matches

export function onDarkChange(cb: () => void) {
  const q = query()
  q.addEventListener('change', cb)
  return () => q.removeEventListener('change', cb)
}

export const useDark = () => useSyncExternalStore(onDarkChange, isDark, () => false)
