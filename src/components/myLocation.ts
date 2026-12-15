import * as maplibregl from 'maplibre-gl'
import type { Map as MLMap } from 'maplibre-gl'

/*
 * "Where am I": the first tap asks for the location (the browser asks the person), then a blue
 * dot follows it live, and every tap flies the map there. Moving the map does not move the dot.
 */
export type LocationState = 'off' | 'asking' | 'on' | 'denied'

export function myLocation(map: MLMap, onState: (s: LocationState) => void) {
  let watch: number | null = null
  let marker: maplibregl.Marker | null = null
  let last: { lng: number; lat: number; acc: number } | null = null
  let flyOnFix = false

  const dot = () => {
    const el = document.createElement('div')
    el.className = 'my-location'
    el.innerHTML = '<span class="my-location-accuracy"></span><span class="my-location-dot"></span>'
    return el
  }
  const fly = () => {
    if (!last) return
    map.flyTo({ center: [last.lng, last.lat], zoom: Math.max(map.getZoom(), 14), duration: 1200 })
  }
  const show = (p: GeolocationPosition) => {
    last = { lng: p.coords.longitude, lat: p.coords.latitude, acc: p.coords.accuracy }
    if (!marker) marker = new maplibregl.Marker({ element: dot(), anchor: 'center' }).setLngLat([last.lng, last.lat]).addTo(map)
    else marker.setLngLat([last.lng, last.lat])
    // accuracy circle in pixels at the current zoom
    const mPerPx = (40075016.686 * Math.cos((last.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
    const r = Math.min(200, last.acc / mPerPx)
    marker.getElement().style.setProperty('--acc', `${Math.max(0, r)}px`)
    onState('on')
    if (flyOnFix) {
      flyOnFix = false
      fly()
    }
  }
  const onZoom = () => last && marker && show({ coords: { longitude: last.lng, latitude: last.lat, accuracy: last.acc } } as GeolocationPosition)
  map.on('zoom', onZoom)

  return {
    /** the button: start following (asks once), or fly to the dot again */
    locate() {
      if (!('geolocation' in navigator)) return onState('denied')
      if (last) return fly()
      flyOnFix = true
      if (watch !== null) return
      onState('asking')
      watch = navigator.geolocation.watchPosition(show, (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          stop()
          onState('denied')
        }
      }, { enableHighAccuracy: true, maximumAge: 10000 })
    },
    stop,
  }
  function stop() {
    if (watch !== null) navigator.geolocation.clearWatch(watch)
    watch = null
    marker?.remove()
    marker = null
    last = null
    map.off('zoom', onZoom)
  }
}
