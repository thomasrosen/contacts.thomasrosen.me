/**
 * Desktop: how much of a view lies under the small card, at its left and at its right, in px (`--pane-l` and
 * `--pane-r`, set in App.tsx). In the small card itself, on a phone and without one it is nothing.
 */
export function paneRoom(el: Element | null | undefined) {
  const css = el ? getComputedStyle(el) : null, px = (name: string) => parseFloat(css?.getPropertyValue(name) ?? '') || 0
  return { left: px('--pane-l'), right: px('--pane-r') }
}
