import { useEffect, useState } from 'react'

/** Below this width the list and the editor cover the whole window instead of sitting beside the graph. */
const QUERY = '(max-width: 1023px)'

export function useCompact() {
  const [compact, setCompact] = useState(() => window.matchMedia(QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(QUERY)
    const f = () => setCompact(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [])
  return compact
}
