import { useState } from 'react'

/** A list that starts over when `initial` does and can be changed in between. */
export function useOrder(initial: string[]) {
  const [state, set] = useState({ initial, order: initial })
  if (state.initial !== initial) set({ initial, order: initial })
  return [state.initial === initial ? state.order : initial, (f: (o: string[]) => string[]) => set((s) => ({ ...s, order: f(s.order) }))] as const
}
