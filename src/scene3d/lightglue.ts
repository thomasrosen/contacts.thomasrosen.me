import weights from '@/assets/match.bin?url'

/*
 * LightGlue (cvg/LightGlue, Apache 2.0) with its weights for SIFT, rewritten for WebGPU: says which
 * points of two photos are the same spot. It looks at all points of both photos at once instead of
 * comparing one by one. That finds several times as many pairs when the photos are far apart, and
 * confuses the windows of one house with those of the next much less.
 */

/** Points in a photo, as splat.js finds them; `desc` has 128 bytes for each. */
export type Points = { n: number; x: Float32Array; y: Float32Array; scale: Float32Array; angle: Float32Array; desc: Uint8Array }
/** The points of a photo as the network takes them. */
export type Ready = { n: number; index: Uint32Array; desc: Float32Array<ArrayBuffer>; turn: Float32Array<ArrayBuffer> }

const LAYERS = 9, WIDTH = 256, HEADS = 4, DESC = 128
/** Pairs it is less sure of are left out. */
const SURE = 0.1
/** So many pairs are on their way at the same time. */
const AHEAD = 3

const COMMON = /* wgsl */ `
struct Pair { a: u32, b: u32 }
/** how many points the first photo has, and both together */
@group(0) @binding(0) var<uniform> pair: Pair;
/** the points of the other photo, or of the same one */
fn others(row: u32, cross: bool) -> vec2u { return select(vec2u(pair.a, pair.b), vec2u(0, pair.a), (row < pair.a) != cross); }
`
/** Each row times a matrix. With TURN, the first two thirds are turned by where the point is. */
const PROJECT = /* wgsl */ `
override IN: u32; override OUT: u32; override TURN = false;
@group(0) @binding(1) var<storage> x: array<vec4f>;
@group(0) @binding(2) var<storage> weight: array<mat4x4f>;
@group(0) @binding(3) var<storage> bias: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> y: array<vec4f>;
@group(0) @binding(5) var<storage> turn: array<vec4f>;
var<workgroup> row: array<vec4f, 64>;
@compute @workgroup_size(64) fn main(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) me: u32) {
  let r = id.x;
  if (me < IN) { row[me] = x[r * IN + me]; }
  workgroupBarrier();
  for (var o = me; o < OUT; o += 64) {
    var sum = bias[o];
    for (var i = 0u; i < IN; i++) { sum += weight[o * IN + i] * row[i]; }
    if (TURN && o < 128) {
      let t = turn[r * 16 + o % 16];
      sum = sum * t.xxzz + vec4f(-sum.y, sum.x, -sum.w, sum.z) * t.yyww;
    }
    y[r * OUT + o] = sum;
  }
}`
/** Each point takes over something of all the points it is like, a quarter of the numbers at a time. */
const ATTEND = /* wgsl */ `
override CROSS: bool; override STRIDE: u32; override KEY: u32; override VALUE: u32;
@group(0) @binding(1) var<storage> x: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> y: array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let r = id.x / 4; let h = (id.x % 4) * 16;
  if (r >= pair.b) { return; }
  var q: array<vec4f, 16>; var sum: array<vec4f, 16>;
  for (var i = 0u; i < 16; i++) { q[i] = x[r * STRIDE + h + i] / 8; }
  var top = -1e30; var all = 0.0;
  let range = others(r, CROSS);
  for (var k = range.x; k < range.y; k++) {
    var s = 0.0;
    for (var i = 0u; i < 16; i++) { s += dot(q[i], x[k * STRIDE + KEY + h + i]); }
    if (s > top) {
      let less = exp(top - s);
      for (var i = 0u; i < 16; i++) { sum[i] *= less; }
      all *= less; top = s;
    }
    let w = exp(s - top);
    all += w;
    for (var i = 0u; i < 16; i++) { sum[i] += w * x[k * STRIDE + VALUE + h + i]; }
  }
  for (var i = 0u; i < 16; i++) { y[r * 64 + h + i] = sum[i] / all; }
}`
/** What it took over is worked into what the point already knows. */
const THINK = /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> x: array<vec4f>;
@group(0) @binding(2) var<storage> news: array<vec4f>;
@group(0) @binding(3) var<storage> w1: array<mat4x4f>;
@group(0) @binding(4) var<storage> b1: array<vec4f>; // bias, and the two of the norm
@group(0) @binding(5) var<storage> w2: array<mat4x4f>;
@group(0) @binding(6) var<storage> b2: array<vec4f>;
var<workgroup> row: array<vec4f, 128>;
var<workgroup> mid: array<vec4f, 128>;
var<workgroup> mean: f32;
var<workgroup> spread: f32;
fn gelu(v: vec4f) -> vec4f {
  let z = abs(v) * 0.70710678; let t = 1 / (1 + 0.3275911 * z);
  let e = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * exp(-z * z);
  return 0.5 * v * (1 + sign(v) * e);
}
@compute @workgroup_size(64) fn main(@builtin(workgroup_id) id: vec3u, @builtin(local_invocation_index) me: u32) {
  let r = id.x * 64;
  row[me] = x[r + me]; row[64 + me] = news[r + me];
  workgroupBarrier();
  for (var o = me; o < 128; o += 64) {
    var sum = b1[o];
    for (var i = 0u; i < 128; i++) { sum += w1[o * 128 + i] * row[i]; }
    mid[o] = sum;
  }
  workgroupBarrier();
  if (me == 0) {
    var m = 0.0; var s = 0.0;
    for (var i = 0u; i < 128; i++) { m += dot(mid[i], vec4f(1)); }
    m /= 512;
    for (var i = 0u; i < 128; i++) { let d = mid[i] - m; s += dot(d, d); }
    mean = m; spread = inverseSqrt(s / 512 + 1e-5);
  }
  workgroupBarrier();
  for (var o = me; o < 128; o += 64) { mid[o] = gelu((mid[o] - mean) * spread * b1[128 + o] + b1[256 + o]); }
  workgroupBarrier();
  var sum = b2[me];
  for (var i = 0u; i < 128; i++) { sum += w2[me * 128 + i] * mid[i]; }
  x[r + me] = row[me] + sum;
}`
/** How much each point is like all of the other photo together, as a logarithm. */
const TOTAL = /* wgsl */ `
@group(0) @binding(1) var<storage> x: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> total: array<vec2f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let r = id.x;
  if (r >= pair.b) { return; }
  var q: array<vec4f, 64>;
  for (var i = 0u; i < 64; i++) { q[i] = x[r * 65 + i]; }
  var top = -1e30; var all = 0.0;
  let range = others(r, true);
  for (var k = range.x; k < range.y; k++) {
    var s = 0.0;
    for (var i = 0u; i < 64; i++) { s += dot(q[i], x[k * 65 + i]); }
    if (s > top) { all *= exp(top - s); top = s; }
    all += exp(s - top);
  }
  // and how sure it is that the other photo shows the point at all
  let z = x[r * 65 + 64].x;
  total[r] = vec2f(top + log(all), min(z, 0) - log(1 + exp(-abs(z))));
}`
/** The most likely partner of each point, and how likely it is. */
const BEST = /* wgsl */ `
@group(0) @binding(1) var<storage> x: array<vec4f>;
@group(0) @binding(2) var<storage> total: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> best: array<vec2f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let r = id.x;
  if (r >= pair.b) { return; }
  var q: array<vec4f, 64>;
  for (var i = 0u; i < 64; i++) { q[i] = x[r * 65 + i]; }
  var top = -1e30; var at = 0u;
  let range = others(r, true);
  for (var k = range.x; k < range.y; k++) {
    var s = 0.0;
    for (var i = 0u; i < 64; i++) { s += dot(q[i], x[k * 65 + i]); }
    let sure = 2 * s - total[k].x + total[k].y;
    if (sure > top) { top = sure; at = k; }
  }
  best[r] = vec2f(f32(at - range.x), exp(top - total[r].x + total[r].y));
}`

const { STORAGE, UNIFORM, COPY_DST, COPY_SRC, MAP_READ } = { STORAGE: 128, UNIFORM: 64, COPY_DST: 8, COPY_SRC: 4, MAP_READ: 1 }

/** Reads the weights: one byte each, every row with its own scale (see scripts/lightglue.py). */
class Reader {
  private at = 0
  private device: GPUDevice
  private file: ArrayBuffer
  constructor(device: GPUDevice, file: ArrayBuffer) {
    this.device = device
    this.file = file
  }
  floats(n: number) {
    this.at += 4 * n
    return new Float32Array(this.file, this.at - 4 * n, n)
  }
  buffer(data: Float32Array<ArrayBuffer>) {
    const b = this.device.createBuffer({ size: data.byteLength, usage: STORAGE | COPY_DST })
    this.device.queue.writeBuffer(b, 0, data)
    return b
  }
  /** `more`: numbers that belong behind the bias, for each row */
  matrix(rows: number, cols: number, more = 0) {
    const scale = this.floats(rows), bias = this.floats(rows), bytes = new Int8Array(this.file, this.at, rows * cols), blocks = new Float32Array(rows * cols)
    this.at += rows * cols
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) blocks[((r >> 2) * (cols >> 2) + (c >> 2)) * 16 + (c & 3) * 4 + (r & 3)] = bytes[r * cols + c] * scale[r]
    const behind = new Float32Array(rows * (1 + more))
    behind.set(bias)
    behind.set(this.floats(rows * more), rows)
    return { weight: this.buffer(blocks), bias: this.buffer(behind) }
  }
}

export class LightGlue {
  private steps: { pipeline: GPUComputePipeline; group: GPUBindGroup; per: 'row' | 'head' | 'many' }[] = []
  private inputs!: { pair: GPUBuffer; desc: GPUBuffer; turn: GPUBuffer; best: GPUBuffer }
  private spare: GPUBuffer[] = []
  private waves!: Float32Array

  private device: GPUDevice
  private most: number

  private constructor(device: GPUDevice, most: number) {
    this.device = device
    this.most = most
  }

  /** `most`: points in one photo. */
  static async create(device: GPUDevice, most: number) {
    const file = await fetch(weights)
    if (!file.ok) throw new Error(`weights: ${file.status}`)
    const net = new LightGlue(device, most)
    await net.build(new Reader(device, await file.arrayBuffer()))
    return net
  }

  private async build(read: Reader) {
    const { device, most } = this, rows = 2 * most
    const buffer = (floats: number, usage = 0) => device.createBuffer({ size: 4 * floats, usage: STORAGE | usage })
    const pair = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST })
    const desc = buffer(rows * DESC, COPY_DST), turn = buffer(rows * 64, COPY_DST), x = buffer(rows * WIDTH), qkv = buffer(rows * 3 * WIDTH), news = buffer(rows * WIDTH), total = buffer(rows * 2), best = buffer(rows * 2, COPY_SRC)
    this.inputs = { pair, desc, turn, best }
    const pipeline = (code: string, constants?: Record<string, number>) => device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: COMMON + code }), constants } })
    const [enter, self, cross, leave, attendSelf, attendCross, think, sum, choose] = await Promise.all([
      pipeline(PROJECT, { IN: DESC / 4, OUT: WIDTH / 4 }), pipeline(PROJECT, { IN: 64, OUT: 192, TURN: 1 }), pipeline(PROJECT, { IN: 64, OUT: 128 }), pipeline(PROJECT, { IN: 64, OUT: 65 }),
      pipeline(ATTEND, { CROSS: 0, STRIDE: 192, KEY: 64, VALUE: 128 }), pipeline(ATTEND, { CROSS: 1, STRIDE: 128, KEY: 0, VALUE: 64 }), pipeline(THINK), pipeline(TOTAL), pipeline(BEST),
    ])
    const step = (p: GPUComputePipeline, per: 'row' | 'head' | 'many', buffers: (GPUBuffer | undefined)[]) =>
      this.steps.push({ pipeline: p, per, group: device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: buffers.flatMap((b, binding) => (b ? { binding, resource: { buffer: b } } : [])) }) })

    this.waves = read.floats(32 * 4).slice()
    const first = read.matrix(WIDTH, DESC)
    step(enter, 'row', [undefined, desc, first.weight, first.bias, x, turn])
    for (let layer = 0; layer < LAYERS; layer++) for (const mine of [true, false]) {
      const p = read.matrix(mine ? 768 : 512, WIDTH), one = read.matrix(512, 512, 2), two = read.matrix(WIDTH, 512)
      step(mine ? self : cross, 'row', [undefined, x, p.weight, p.bias, qkv, turn])
      step(mine ? attendSelf : attendCross, 'head', [pair, qkv, news])
      step(think, 'row', [undefined, x, news, one.weight, one.bias, two.weight, two.bias])
    }
    const last = read.matrix(WIDTH + 4, WIDTH)
    step(leave, 'row', [undefined, x, last.weight, last.bias, qkv, turn])
    step(sum, 'many', [pair, qkv, total])
    step(choose, 'many', [pair, qkv, total, best])
  }

  /** Takes the largest points: they are seen again from further away. */
  ready(p: Points, w: number, h: number): Ready {
    const index = Uint32Array.from({ length: p.n }, (_, i) => i).sort((a, b) => p.scale[b] - p.scale[a]).slice(0, this.most), n = index.length
    const desc = new Float32Array(n * DESC), turn = new Float32Array(n * 64), half = Math.max(w, h) / 2
    index.forEach((from, i) => {
      let length = 0
      for (let c = 0; c < DESC; c++) length += p.desc[from * DESC + c] ** 2
      length = Math.sqrt(length) || 1
      for (let c = 0; c < DESC; c++) desc[i * DESC + c] = p.desc[from * DESC + c] / length
      const at = [(p.x[from] - w / 2) / half, (p.y[from] - h / 2) / half, p.scale[from], p.angle[from]]
      for (let k = 0; k < 32; k++) {
        const angle = at.reduce((sum, v, c) => sum + v * this.waves[k * 4 + c], 0)
        turn[i * 64 + 2 * k] = Math.cos(angle)
        turn[i * 64 + 2 * k + 1] = Math.sin(angle)
      }
    })
    return { n, index, desc, turn }
  }

  /** The points that are the same in both: [one of a, one of b, …], counted as they came. */
  async match(a: Ready, b: Ready): Promise<Uint16Array | null> {
    if (!a.n || !b.n) return null
    const { device, most, inputs } = this, rows = a.n + b.n, { queue } = device
    queue.writeBuffer(inputs.pair, 0, new Uint32Array([a.n, rows]))
    queue.writeBuffer(inputs.desc, 0, a.desc)
    queue.writeBuffer(inputs.desc, a.n * DESC * 4, b.desc)
    queue.writeBuffer(inputs.turn, 0, a.turn)
    queue.writeBuffer(inputs.turn, a.n * 64 * 4, b.turn)
    const out = this.spare.pop() ?? device.createBuffer({ size: most * 2 * 8, usage: MAP_READ | COPY_DST })
    let encoder = device.createCommandEncoder()
    this.steps.forEach(({ pipeline, group, per }, i) => {
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(per === 'row' ? rows : Math.ceil(((per === 'head' ? HEADS : 1) * rows) / 64))
      pass.end()
      // not all at once: a slow graphics card would seem to hang
      if (i % 9 === 8) {
        queue.submit([encoder.finish()])
        encoder = device.createCommandEncoder()
      }
    })
    encoder.copyBufferToBuffer(inputs.best, 0, out, 0, rows * 8)
    queue.submit([encoder.finish()])
    await out.mapAsync(MAP_READ, 0, rows * 8)
    const best = new Float32Array(out.getMappedRange(0, rows * 8)), found: number[] = []
    for (let i = 0; i < a.n; i++) {
      const j = best[2 * i]
      if (best[2 * i + 1] > SURE && best[2 * (a.n + j)] === i) found.push(a.index[i], b.index[j])
    }
    out.unmap()
    this.spare.push(out)
    return Uint16Array.from(found)
  }

  /** All pairs, a few at a time. */
  async matchAll(photos: Ready[], pairs: [number, number][], signal: AbortSignal, onProgress: (done: number) => void) {
    const found = Array.from<Uint16Array | null>({ length: pairs.length })
    let next = 0, done = 0
    await Promise.all(Array.from({ length: AHEAD }, async () => {
      while (next < pairs.length) {
        const i = next++, [a, b] = pairs[i]
        signal.throwIfAborted()
        found[i] = await this.match(photos[a], photos[b])
        onProgress(++done)
      }
    }))
    return found
  }
}
