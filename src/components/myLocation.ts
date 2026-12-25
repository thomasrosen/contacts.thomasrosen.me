import * as maplibregl from 'maplibre-gl'
import type { Map as MLMap } from 'maplibre-gl'
import { follow, useWhere, type LocationState } from './whereAmI'

/*
 * "Where am I": the first tap asks for the location (the browser asks the person), then a blue
 * dot follows it live, and every tap flies the map there. Moving the map does not move the dot.
 */
export type { LocationState }

export function locationDot() {
  const el = document.createElement('div')
  el.className = 'my-location'
  el.innerHTML = '<span class="my-location-accuracy"></span><span class="my-location-dot"></span>'
  return el
}

export function myLocation(map: MLMap, onState: (s: LocationState) => void) {
  let unfollow: (() => void) | null = null
  let marker: maplibregl.Marker | null = null
  let flyOnFix = false

  const fly = () => {
    const { at } = useWhere.getState()
    if (at) map.flyTo({ center: at, zoom: Math.max(map.getZoom(), 14), duration: 1200 })
  }
  const show = () => {
    const { at, acc, state } = useWhere.getState()
    if (!unfollow) return
    onState(state)
    if (state === 'denied') return stop()
    if (!at) return
    if (!marker) marker = new maplibregl.Marker({ element: locationDot(), anchor: 'center' }).setLngLat(at).addTo(map)
    else marker.setLngLat(at)
    // accuracy circle in pixels at the current zoom
    const mPerPx = (40075016.686 * Math.cos((at[1] * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
    marker.getElement().style.setProperty('--acc', `${Math.max(0, Math.min(200, acc / mPerPx))}px`)
    if (flyOnFix) {
      flyOnFix = false
      fly()
    }
  }
  const off = useWhere.subscribe(show)
  map.on('zoom', show)

  return {
    /** the button: start following (asks once), or fly to the dot again */
    locate() {
      if (marker) return fly()
      flyOnFix = true
      unfollow ??= follow()
      show()
    },
    stop() {
      stop()
      off()
      map.off('zoom', show)
    },
  }
  function stop() {
    unfollow?.()
    unfollow = null
    marker?.remove()
    marker = null
  }
}
