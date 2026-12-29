/*
 * The sound of a timer that is over: three notes, again and again until somebody hears it. Made
 * here, so it needs no file and no connection. Browsers only let a page be heard after a tap;
 * that is the one that starts the timer (`allowSound`).
 */

/** Safari: whether the switch at the side of the iPhone silences it. */
type Session = { type: string }
const session = () => (navigator as { audioSession?: Session }).audioSession

const NOTES = [880, 1108.7, 1318.5], AGAIN = 2200, LONGEST = 90_000
let audio: AudioContext | undefined
let stop: (() => void) | undefined

export function allowSound() {
  audio ??= new AudioContext()
  // between the rings it sleeps: a running one keeps the phone awake
  void audio.resume().then(() => (stop ? undefined : audio!.suspend())).catch(() => {})
}
function chime(a: AudioContext) {
  NOTES.forEach((hz, i) => {
    const at = a.currentTime + 0.02 + i * 0.16, tone = a.createOscillator(), loud = a.createGain()
    tone.type = 'triangle'
    tone.frequency.value = hz
    loud.gain.setValueAtTime(0, at)
    loud.gain.linearRampToValueAtTime(0.5, at + 0.015)
    loud.gain.exponentialRampToValueAtTime(0.001, at + 0.9)
    tone.connect(loud).connect(a.destination)
    tone.start(at)
    tone.stop(at + 0.95)
  })
}
/** Rings until `stopRinging`, or until nobody came for a while. */
export function ring() {
  if (stop) return
  audio ??= new AudioContext()
  const a = audio, s = session()
  if (s) s.type = 'playback'
  const once = () => {
    chime(a)
    navigator.vibrate?.([200, 100, 200])
  }
  const timer = setInterval(once, AGAIN), end = setTimeout(() => stopRinging(), LONGEST)
  stop = () => {
    clearInterval(timer)
    clearTimeout(end)
    if (s) s.type = 'auto'
    void a.suspend().catch(() => {})
  }
  void a.resume().then(once).catch(() => {})
}
export function stopRinging() {
  stop?.()
  stop = undefined
}
