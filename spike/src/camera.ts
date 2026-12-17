/**
 * Camera in float64: (x, y) is the world point at the screen centre, z is screen px per world
 * unit. All drawing happens in screen space from these, so deep zoom never hits float32 limits.
 */
export class Camera {
  x = 0
  y = 0
  z = 1
  w = 1
  h = 1
  /** How fast the view is changing, for motion effects: zoom in log units/s, pan in screen px/s. */
  zoomRate = 0
  panSpeed = 0
  /** Screen point the current zoom is anchored on, for effects that radiate from it. */
  focusX = 0
  focusY = 0

  private targetLogZ = 0
  private anchor: { sx: number; sy: number; wx: number; wy: number } | null = null
  private vx = 0
  private vy = 0
  private fly: Flight | null = null
  /**
   * The longest a flight takes. Long enough to see where you went, short enough not to wait on;
   * 0 (reduced motion) cuts straight to the destination.
   */
  maxFlightMs = 700
  /**
   * Called when the camera is moved other than inside `steer`: the reader's wheel, drag, keys,
   * minimap, or a flight they asked for that the page does not keep aimed. The page steers the
   * camera to what the reader asked to see inside `steer`; any other move makes the camera theirs.
   */
  onHand: (() => void) | null = null
  private steering = 0
  /** Runs `fn` as the page steering the camera, not the reader moving it: no `onHand`. */
  steer<T>(fn: () => T): T {
    this.steering++
    try { return fn() } finally { this.steering-- }
  }
  private hand() { if (!this.steering) this.onHand?.() }

  /** A new window size keeps what was in view in view: the zoom scales with the window. */
  resize(w: number, h: number) {
    if (this.w > 0 && this.h > 0 && !this.fly) {
      const k = Math.min(w / this.w, h / this.h)
      this.z *= k
      this.targetLogZ += Math.log(k)
    }
    this.w = w; this.h = h; this.focusX = w / 2; this.focusY = h / 2
  }

  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.z + this.w / 2, (wy - this.y) * this.z + this.h / 2]
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [this.x + (sx - this.w / 2) / this.z, this.y + (sy - this.h / 2) / this.z]
  }

  get flying() { return this.fly != null }

  /** Nothing in motion or about to move: no flight, no zoom easing toward a wheel's target, no glide. */
  get settled() { return !this.fly && Math.abs(this.targetLogZ - Math.log(this.z)) < 1e-4 && Math.abs(this.vx) + Math.abs(this.vy) <= 0.02 }

  /** Duration of the flight in progress, in ms (0 when not flying). */
  get flightMs() { return this.fly?.dur ?? 0 }

  set(x: number, y: number, z: number) {
    this.hand()
    this.place(x, y, z)
  }

  private place(x: number, y: number, z: number) {
    this.x = x; this.y = y; this.z = z
    this.targetLogZ = Math.log(z)
    this.anchor = null; this.fly = null; this.vx = this.vy = 0
  }

  /**
   * Wheel zoom: keeps the world point under the cursor fixed while the zoom eases in. Zooming in
   * stops at `maxZ` (what is under the cursor has nothing further to show); a lower ceiling than
   * the current target never pulls the camera back.
   */
  zoomAt(sx: number, sy: number, factor: number, maxZ = Infinity, minZ = 0) {
    // No zoom (a sideways scroll) is no move: it neither stops a flight nor takes the camera.
    if (factor === 1) return
    this.hand()
    this.fly = null
    this.vx = this.vy = 0
    if (!this.anchor || this.anchor.sx !== sx || this.anchor.sy !== sy) {
      const [wx, wy] = this.toWorld(sx, sy)
      this.anchor = { sx, sy, wx, wy }
    }
    this.focusX = sx; this.focusY = sy
    const next = this.targetLogZ + Math.log(factor)
    // Past a limit the wheel stops, and never pulls back what a flight already reached.
    this.targetLogZ = factor > 1 ? Math.min(next, Math.max(Math.log(maxZ), this.targetLogZ)) : Math.max(next, Math.min(Math.log(minZ), this.targetLogZ))
  }

  /**
   * The world was laid out again under the camera: a card that stood at (ax, ay) now stands at
   * (bx, by), k times its old size. The view, a wheel zoom easing in and a flight under way all
   * move with it, so nothing in motion is stopped or sent to the old place.
   */
  remap(ax: number, ay: number, bx: number, by: number, k: number) {
    const mx = (x: number) => bx + (x - ax) * k, my = (y: number) => by + (y - ay) * k
    this.x = mx(this.x); this.y = my(this.y); this.z /= k
    this.targetLogZ -= Math.log(k)
    if (this.anchor) { this.anchor.wx = mx(this.anchor.wx); this.anchor.wy = my(this.anchor.wy) }
    const f = this.fly
    if (f) {
      const at = f.at, m = (p: View): View => [mx(p[0]), my(p[1]), p[2] * k]
      // The bend is in world units across, scaled as the world was; along the zoom it is a ratio, unchanged.
      const [ax, bx, ay, by, aw, bw] = f.bend
      this.fly = { ...f, at: s => m(at(s)), end: m(f.end), to: m(f.to), bend: [ax * k, bx * k, ay * k, by * k, aw, bw] }
    }
  }

  /**
   * Sends a flight under way to a new end, centre (x, y) at zoom z, on its own clock: from where
   * it is now, the path bends toward the new end over the time left, so a target that moves (a
   * resize, a layout moving into place) is met when the flight was due to land, with no jump,
   * restart or stall. False when not flying.
   */
  aim(x: number, y: number, z: number) {
    const f = this.fly
    if (!f) return false
    const to: View = [x, y, this.w / z]
    // The change of end, added in proportion to the progress made from here on: nothing now, all of it at the end.
    const d = [to[0] - f.to[0], to[1] - f.to[1], Math.log(to[2] / f.to[2])], left = 1 - f.e
    for (let k = 0; k < 3; k++) {
      if (left < 1e-6) { f.bend[k * 2 + 1] += d[k]; continue }
      f.bend[k * 2] += d[k] / left
      f.bend[k * 2 + 1] -= (d[k] * f.e) / left
    }
    f.to = to
    return true
  }

  /** Where a flight under way ends: its centre in world units and its zoom, or null. */
  get destination(): [number, number, number] | null {
    if (!this.fly) return null
    const [cx, cy, vw] = this.fly.to
    return [cx, cy, this.w / vw]
  }

  /** Pans by screen pixels. A zoom in progress keeps going, still anchored on the same screen point. */
  panBy(dx: number, dy: number) {
    this.hand()
    this.fly = null
    this.x -= dx / this.z
    this.y -= dy / this.z
    if (this.anchor) { this.anchor.wx -= dx / this.z; this.anchor.wy -= dy / this.z }
  }

  release(vx: number, vy: number) { if (vx || vy) this.hand(); this.vx = vx; this.vy = vy }

  /**
   * Fits a world rect along the van Wijk–Nuij optimal path: far jumps pull back, glide and dive
   * in; near ones are a plain zoom. Duration follows the path length.
   */
  flyTo(x: number, y: number, w: number, h: number, now: number, fill = 0.85, dur?: number) {
    const z1 = Math.min((this.w * fill) / w, (this.h * fill) / h)
    this.hand()
    this.anchor = null
    this.vx = this.vy = 0
    const f = flight(this.x, this.y, this.w / this.z, x + w / 2, y + h / 2, this.w / z1)
    const ms = Math.min(this.maxFlightMs, dur ?? Math.max(350, 300 + f.S * 120))
    const end = f.at(f.S)
    if (ms <= 0) { this.place(end[0], end[1], this.w / end[2]); return }
    this.fly = { ...f, t0: now, dur: ms, end, to: end, e: 0, bend: [0, 0, 0, 0, 0, 0] }
  }

  /** Ends a flight or a glide where it is now. */
  stop() {
    if (this.fly) { this.hand(); this.fly = null; this.targetLogZ = Math.log(this.z) }
    this.vx = this.vy = 0
  }

  /** Advances easing; returns true while the camera is still moving. */
  step(now: number, dt: number): boolean {
    const x0 = this.x, y0 = this.y, lz0 = Math.log(this.z)
    const moving = this.advance(now, dt)
    const s = Math.max(dt, 1) / 1000
    this.zoomRate = (Math.log(this.z) - lz0) / s
    this.panSpeed = Math.hypot(this.x - x0, this.y - y0) * this.z / s
    return moving
  }

  private advance(now: number, dt: number): boolean {
    if (this.fly) {
      const f = this.fly
      const u = Math.min(1, (now - f.t0) / f.dur)
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
      f.e = e
      // The path as planned, bent toward where the flight was sent since (aim), all of the way by its end.
      const [px, py, pw] = f.at(e * f.S), [ax, bx, ay, by, aw, bw] = f.bend
      this.x = px + ax * e + bx; this.y = py + ay * e + by; this.z = this.w / (pw * Math.exp(aw * e + bw))
      this.focusX = this.w / 2; this.focusY = this.h / 2
      if (u >= 1) { this.fly = null; this.targetLogZ = Math.log(this.z) }
      return true
    }
    let moving = false
    const logZ = Math.log(this.z)
    const d = this.targetLogZ - logZ
    if (Math.abs(d) > 1e-4) {
      // The step that comes within settling distance lands on the target: settled is then where it stays.
      const left = d * Math.exp(-dt / 70)
      this.z = Math.exp(Math.abs(left) > 1e-4 ? this.targetLogZ - left : this.targetLogZ)
      moving = true
    } else if (d !== 0) {
      this.z = Math.exp(this.targetLogZ)
    }
    if (this.anchor) {
      const a = this.anchor
      this.x = a.wx - (a.sx - this.w / 2) / this.z
      this.y = a.wy - (a.sy - this.h / 2) / this.z
      if (!moving) this.anchor = null
    }
    if (Math.abs(this.vx) + Math.abs(this.vy) > 0.02) {
      this.x -= (this.vx * dt) / this.z
      this.y -= (this.vy * dt) / this.z
      const decay = Math.exp(-dt / 180)
      this.vx *= decay; this.vy *= decay
      moving = true
    } else {
      this.vx = this.vy = 0
    }
    return moving
  }
}

interface Flight {
  t0: number
  dur: number
  /** Path length in the zoom-pan metric. */
  S: number
  /** Centre x, y and view width in world units at path position s in [0, S]. */
  at: (s: number) => View
  /** Where the planned path ends, and where the flight lands: that end, or where `aim` sent it since. */
  end: View
  to: View
  /** The eased progress reached, 0 to 1. */
  e: number
  /**
   * How far the flight is bent off its planned path, as a + b·e for x, y and the log of the view
   * width ([ax, bx, ay, by, aw, bw]): 0 until aimed elsewhere, then reaching `to` − `end` at e = 1.
   */
  bend: [number, number, number, number, number, number]
}

/** A view as its centre x, y and its width, in world units. */
type View = [number, number, number]

const RHO = 1.42

/**
 * van Wijk & Nuij, "Smooth and efficient zooming and panning" (2003): the path from view
 * (c0, w0) to (c1, w1) that is shortest when zooming out costs as much as panning.
 */
export function flight(x0: number, y0: number, w0: number, x1: number, y1: number, w1: number): Pick<Flight, 'S' | 'at'> {
  const dx = x1 - x0, dy = y1 - y0
  const u1 = Math.hypot(dx, dy)
  const r2 = RHO * RHO
  if (u1 < 1e-9 * Math.max(w0, w1)) {
    const k = w1 < w0 ? -1 : 1
    const S = Math.abs(Math.log(w1 / w0)) / RHO
    return { S, at: s => [x0 + dx * (S ? s / S : 1), y0 + dy * (S ? s / S : 1), w0 * Math.exp(k * RHO * s)] }
  }
  const b = (i: 0 | 1) => {
    const wi = i ? w1 : w0
    return (w1 * w1 - w0 * w0 + (i ? -1 : 1) * r2 * r2 * u1 * u1) / (2 * wi * r2 * u1)
  }
  const r = (i: 0 | 1) => { const bi = b(i); return Math.log(Math.sqrt(bi * bi + 1) - bi) }
  const r0 = r(0), r1 = r(1)
  const S = (r1 - r0) / RHO
  const c0 = Math.cosh(r0), s0 = Math.sinh(r0)
  return {
    S,
    at: s => {
      const u = (w0 / r2) * (c0 * Math.tanh(RHO * s + r0) - s0)
      return [x0 + (dx * u) / u1, y0 + (dy * u) / u1, (w0 * c0) / Math.cosh(RHO * s + r0)]
    },
  }
}

/** A screen frame: left, top, right, bottom in screen px. */
export type Frame = [number, number, number, number]

/** The share of a screen rect [x, y, w, h] that stands inside frame f: 0 when wholly outside or empty. */
export function shareIn(rect: [number, number, number, number], f: Frame): number {
  const [x, y, w, h] = rect
  if (w <= 0 || h <= 0) return 0
  const iw = Math.max(0, Math.min(x + w, f[2]) - Math.max(x, f[0])), ih = Math.max(0, Math.min(y + h, f[3]) - Math.max(y, f[1]))
  return (iw * ih) / (w * h)
}

/**
 * Whether a camera (centre x, y and zoom z on a w × h screen) already shows a relation: each box
 * (world [x0, y0, x1, y1]) at least `k` inside one of `frames`, and its route (flat x, y pairs)
 * there too, `margin` px clear of a frame's edges: every bend, and the middle of every stretch, where
 * its label is drawn. The route's two ends stand on the boxes, which answer for them.
 */
export function composed(boxes: number[][], route: number[], frames: Frame[], cam: { x: number; y: number; z: number; w: number; h: number }, k = 0.9, margin = 8): boolean {
  if (!frames.length) return false
  const sx = (x: number) => (x - cam.x) * cam.z + cam.w / 2, sy = (y: number) => (y - cam.y) * cam.z + cam.h / 2
  const inside = (x: number, y: number) => frames.some(f => x >= f[0] + margin && x <= f[2] - margin && y >= f[1] + margin && y <= f[3] - margin)
  for (const b of boxes) {
    const r: [number, number, number, number] = [sx(b[0]), sy(b[1]), (b[2] - b[0]) * cam.z, (b[3] - b[1]) * cam.z]
    if (Math.max(...frames.map(f => shareIn(r, f))) < k) return false
  }
  for (let j = 2; j + 3 < route.length; j += 2) if (!inside(sx(route[j]), sy(route[j + 1]))) return false
  for (let j = 0; j + 3 < route.length; j += 2) if (!inside(sx((route[j] + route[j + 2]) / 2), sy((route[j + 1] + route[j + 3]) / 2))) return false
  return true
}

/**
 * The camera that shows a composition whole: every box (world [x0, y0, x1, y1]) and every point of
 * `points` (a route, flat x, y pairs) inside frame f of a w × h screen, `margin` px clear of its
 * edges, centred in it, and no closer than `most`. It never overflows the frame: a composition that
 * fits only further out than `least` (where its cards stop being drawn as themselves, their
 * containers closed) says by how much in `hold`, the factor the containers holding the cards open
 * sooner by while it is the view's subject (render.ts hold), so they are still drawn there, named.
 * Returns the world point at the screen's centre, the zoom (camera x, y, z) and that hold (1: none needed).
 */
export function frameAll(boxes: number[][], points: number[], f: Frame, w: number, h: number, most: number, least = 0, margin = 16): { x: number; y: number; z: number; hold: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const b of boxes) { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]) }
  for (let j = 0; j + 1 < points.length; j += 2) { x0 = Math.min(x0, points[j]); y0 = Math.min(y0, points[j + 1]); x1 = Math.max(x1, points[j]); y1 = Math.max(y1, points[j + 1]) }
  const fw = Math.max(1, f[2] - f[0] - 2 * margin), fh = Math.max(1, f[3] - f[1] - 2 * margin)
  const z = Math.min(Math.max(most, least), fw / Math.max(1e-9, x1 - x0), fh / Math.max(1e-9, y1 - y0))
  // The composition's centre at the frame's centre, which is off the screen's where panels take a side.
  return { x: (x0 + x1) / 2 - ((f[0] + f[2]) / 2 - w / 2) / z, y: (y0 + y1) / 2 - ((f[1] + f[3]) / 2 - h / 2) / z, z, hold: Math.max(1, least / z) }
}
