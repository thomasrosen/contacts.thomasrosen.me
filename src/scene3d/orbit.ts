import type { Reconstruction, SolvedCamera, View } from 'splat.js'

export type V3 = [number, number, number]
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const row = (c: { R: number[] }, i: number): V3 => [c.R[3 * i], c.R[3 * i + 1], c.R[3 * i + 2]]
export const position = (c: SolvedCamera): V3 => [0, 1, 2].map((k) => -(c.R[k] * c.t[0] + c.R[3 + k] * c.t[1] + c.R[6 + k] * c.t[2])) as V3

/** What was up in most photos. */
export const upIn = (recon: Reconstruction) => unit(recon.cams.reduce<V3>((sum, c) => add(sum, row(c, 1), -1), [0, 0, 0]))

const LIMIT = 1.5

/** A camera that turns around a point. It starts where a photo was taken; up is what was up in most photos. */
export class Orbit {
  private up: V3
  private east: V3
  private north: V3
  private target: V3 = [0, 0, 0]
  private yaw = 0
  private pitch = 0
  private distance = 1
  /** focal length by width and by height of the photo */
  private lens = { x: 1, y: 1 }
  private recon: Reconstruction

  constructor(recon: Reconstruction) {
    this.recon = recon
    this.up = upIn(recon)
    const any: V3 = Math.abs(this.up[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]
    this.east = unit(cross(any, this.up))
    this.north = cross(this.up, this.east)
  }

  private ahead(): V3 {
    const flat = add([0, 0, 0], add(add([0, 0, 0], this.east, Math.sin(this.yaw)), this.north, Math.cos(this.yaw)), Math.cos(this.pitch))
    return add(flat, this.up, -Math.sin(this.pitch))
  }

  /** To where a photo was taken, turning around what is in the middle of it. */
  toPhoto(camera: SolvedCamera, size: { fw: number; fh: number }) {
    const from = position(camera), ahead = row(camera, 2)
    const depths = this.recon.points
      .map(({ X }) => add(X as V3, from, -1))
      .filter((d) => {
        const z = dot(d, ahead)
        return z > 0 && Math.hypot(...add(d, ahead, -z)) < z * 0.35
      })
      .map((d) => dot(d, ahead))
      .sort((a, b) => a - b)
    this.distance = depths[depths.length >> 1] || 1
    this.target = add(from, ahead, this.distance)
    this.pitch = Math.max(-LIMIT, Math.min(LIMIT, -Math.asin(Math.max(-1, Math.min(1, dot(ahead, this.up))))))
    this.yaw = Math.atan2(dot(ahead, this.east), dot(ahead, this.north))
    this.lens = { x: camera.f / size.fw, y: camera.f / size.fh }
  }

  turn(dx: number, dy: number) {
    this.yaw -= dx * 0.005
    this.pitch = Math.max(-LIMIT, Math.min(LIMIT, this.pitch + dy * 0.005))
  }

  zoom(factor: number) {
    this.distance *= factor
  }

  /** Moves what is seen by this much of the height of the picture. */
  pan(dx: number, dy: number) {
    const ahead = this.ahead(), right = unit(cross(ahead, this.up)), by = this.distance / this.lens.y
    this.target = add(add(this.target, right, -dx * by), cross(ahead, right), -dy * by)
  }

  view(w: number, h: number): View {
    const ahead = this.ahead(), right = unit(cross(ahead, this.up)), down = cross(ahead, right)
    const from = add(this.target, ahead, -this.distance)
    return { R: [...right, ...down, ...ahead], t: [-dot(right, from), -dot(down, from), -dot(ahead, from)], f: Math.max(this.lens.x * w, this.lens.y * h), cx: w / 2, cy: h / 2, w, h }
  }
}
