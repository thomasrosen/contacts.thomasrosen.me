/* Hands on the sound of the microphone as it comes in (voice.ts), 2048 samples at a time. */

declare const registerProcessor: (name: string, processor: unknown) => void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

const SIZE = 2048
class Tap extends AudioWorkletProcessor {
  private kept = new Float32Array(SIZE)
  private n = 0
  process([[sound]]: Float32Array[][]) {
    if (!sound) return true
    if (this.n + sound.length > SIZE) {
      this.port.postMessage(this.kept.slice(0, this.n))
      this.n = 0
    }
    this.kept.set(sound, this.n)
    this.n += sound.length
    return true
  }
}
registerProcessor('tap', Tap)
