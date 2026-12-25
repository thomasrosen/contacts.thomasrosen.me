import type { Session } from 'splat.js'
import { add, cross, dot, position, row, unit, upIn, type V3 } from './orbit'

/** As in the trainer's memory, see timeline.ts. */
const STRIDE = 16, SIZE = 3, OPACITY = 13
/** Not to be seen, and left out of the saved file. */
const GONE = -8

/** `reach`: how far beyond the box around the scene, 1 is the box itself. `size`: the largest splat, as part of the scene. */
export type Tidying = { on: boolean; reach: number; size: number }
export const TIDY: Tidying = { on: true, reach: 1, size: 0.05 }

const share = (sorted: Float32Array, part: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]

/** Takes away what sticks out of a scene: it can be asked again and again, nothing is lost. */
export class Tidy {
  private session: Session
  private splats: Float32Array<ArrayBuffer>
  private opacity: Float32Array
  /** for each splat: how far out it is (1 is the edge), and how large as part of the scene */
  private out: Float32Array
  private size: Float32Array
  /** seen by one photo alone, or right in front of a camera: nothing says where it really is */
  private loose: Uint8Array

  static async of(session: Session) {
    return new Tidy(session, (await session.exportRawState()).data)
  }

  private constructor(session: Session, data: Float32Array<ArrayBuffer>) {
    const recon = session.recon!, n = data.length / STRIDE
    this.session = session
    this.splats = data
    this.opacity = Float32Array.from({ length: n }, (_, i) => data[i * STRIDE + OPACITY])
    this.out = new Float32Array(n)
    this.size = new Float32Array(n)
    this.loose = new Uint8Array(n)

    const at = (i: number): V3 => [data[i * STRIDE], data[i * STRIDE + 1], data[i * STRIDE + 2]]
    const cameras = recon.cams.map((c) => {
      const from = position(c), { fw, fh } = session.frames[c.imgIdx], [right, down, ahead] = [0, 1, 2].map((k) => row(c, k))
      const depths = Float32Array.from(recon.points.flatMap(({ X }) => {
        const d = add(X as V3, from, -1), z = dot(d, ahead)
        return z > 0 && Math.abs(dot(d, right)) * c.f < (z * fw) / 2 && Math.abs(dot(d, down)) * c.f < (z * fh) / 2 ? z : []
      })).sort()
      return { from, right, down, ahead, x: fw / 2 / c.f, y: fh / 2 / c.f, near: depths.length ? 0.3 * share(depths, 0.05) : 0 }
    })
    for (let i = 0; i < n; i++) {
      const p = at(i)
      let seen = 0, close = false
      for (const c of cameras) {
        const dx = p[0] - c.from[0], dy = p[1] - c.from[1], dz = p[2] - c.from[2], z = dx * c.ahead[0] + dy * c.ahead[1] + dz * c.ahead[2]
        if (dx * dx + dy * dy + dz * dz < c.near * c.near) {
          close = true
          break
        }
        if (seen < 2 && z > 0 && Math.abs(dx * c.right[0] + dy * c.right[1] + dz * c.right[2]) < z * c.x && Math.abs(dx * c.down[0] + dy * c.down[1] + dz * c.down[2]) < z * c.y) seen++
      }
      this.loose[i] = close || seen < 2 ? 1 : 0
      this.size[i] = Math.exp(Math.max(data[i * STRIDE + SIZE], data[i * STRIDE + SIZE + 1], data[i * STRIDE + SIZE + 2]))
    }

    // the box stands upright and is turned to where it is smallest: along the walls of a room
    const solid = Array.from({ length: n }, (_, i) => i).filter((i) => !this.loose[i] && this.opacity[i] > 0), step = Math.ceil(solid.length / 50_000)
    const sample = (solid.length > 100 ? solid.filter((_, k) => k % step === 0).map(at) : recon.points.map((p) => p.X as V3)).concat(cameras.map((c) => c.from))
    const along = (axis: V3) => {
      const s = Float32Array.from(sample, (p) => dot(p, axis)).sort(), low = share(s, 0.01), high = share(s, 0.99)
      return { axis, middle: (low + high) / 2, half: ((high - low) / 2) * 1.03 || 1 }
    }
    const up = upIn(recon), east = unit(cross(Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], up)), north = cross(up, east)
    const turned = Array.from({ length: 30 }, (_, k) => {
      const a = (k * Math.PI) / 60, c = Math.cos(a), s = Math.sin(a)
      return [along(add([east[0] * c, east[1] * c, east[2] * c], north, s)), along(add([north[0] * c, north[1] * c, north[2] * c], east, -s))]
    })
    const sides = [...turned.reduce((a, b) => (b[0].half * b[1].half < a[0].half * a[1].half ? b : a)), along(up)]
    const across = 2 * Math.hypot(...sides.map((s) => s.half))
    for (let i = 0; i < n; i++) {
      const p = at(i)
      this.out[i] = Math.max(...sides.map((s) => Math.abs(dot(p, s.axis) - s.middle) / s.half))
      this.size[i] /= across
    }
  }

  apply({ on, reach, size }: Tidying) {
    const { splats, opacity, out, loose } = this, { trainer, view } = this.session
    for (let i = 0; i < opacity.length; i++) splats[i * STRIDE + OPACITY] = on && (loose[i] || out[i] > reach || this.size[i] > size) ? GONE : opacity[i]
    trainer.device.queue.writeBuffer(trainer.bufParams, 0, splats)
    if (view.camera) view.setCamera(view.camera)
  }
}
