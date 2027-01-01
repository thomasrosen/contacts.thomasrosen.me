import { useSyncExternalStore } from 'react'
import { hasKeys, onKeys } from './seen'

/**
 * Room that floating menus and popovers keep from the screen edges: the iPhone's notch/status bar
 * and the search at the bottom with the home indicator (safe area) plus a small margin, so nothing opens where it can't be tapped.
 * Measured from the CSS env() values once per viewport size.
 */
const MARGIN = 8
/** Right under the status bar a finger still hits that: what is at the top there must be easy to tap. */
const BELOW_BAR = 20
/** The search, which stands over everything (topLayer.tsx), and how far it is from the edge at least. */
const SEARCH = 48, EDGE = 12
let cached: { key: string; value: { top: number; right: number; bottom: number; left: number } } | null = null

/** The same while a screen keyboard is open: it covers the search, so below only the margin is kept. */
export function useCollisionPadding() {
  const keys = useSyncExternalStore(onKeys, hasKeys, () => false), room = safeCollisionPadding()
  return keys ? { ...room, bottom: MARGIN } : room
}

export function safeCollisionPadding() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) return { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN }
  const key = `${window.innerWidth}x${window.innerHeight}`
  if (cached?.key === key) return cached.value
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
  document.body.appendChild(probe)
  const s = getComputedStyle(probe)
  const px = (v: string) => (parseFloat(v) || 0) + MARGIN
  const value = { top: parseFloat(s.paddingTop) > 0 ? parseFloat(s.paddingTop) + BELOW_BAR : MARGIN, right: px(s.paddingRight), bottom: Math.max(EDGE, parseFloat(s.paddingBottom) || 0) + SEARCH + MARGIN, left: px(s.paddingLeft) }
  probe.remove()
  cached = { key, value }
  return value
}
