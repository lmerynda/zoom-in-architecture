// What an investigation draws over the map, with the arrows (Renderer.overlay): ghost routes for
// arrows gone since the upload before, a cycle's two ways as opposing routes, a what-if's faded
// uses, the siblings a coupling rank counts, and the structure before while C is held. It reads the
// renderer's layout and routes and never changes them.
import type { Graphics } from 'pixi.js'
import type { Camera } from './camera'
import type { Renderer } from './render'
import { dashes } from './render'

/** A route between two cards: drawn from a to b, to one side when its way back is drawn too. */
export interface OverlayRoute {
  a: number
  b: number
  color: number
  alpha: number
  width: number
  /** Ghost: dashed and faint, for something that is not (or would not be) there. */
  ghost?: boolean
  /** Offset to the right of travel, in px: two ways between one pair sit side by side. */
  side?: number
  head?: boolean
}

export interface OverlayState {
  routes: OverlayRoute[]
  /** Cards outlined: siblings a rank counts, the structure before's new cards (veiled). */
  rings: { i: number; color: number; alpha: number; width?: number }[]
  veils: number[]
}

export const emptyOverlay = (): OverlayState => ({ routes: [], rings: [], veils: [] })

/** Colours, by meaning: the flagged way of a problem, its other way, a ghost, the before. */
export const COLOR = { flagged: 0xf87171, back: 0x94a3b8, ghost: 0xcbd5e1, fresh: 0x4ade80, partner: 0xf8fafc, moved: 0xc084fc, veil: 0x04060c } as const

/** The first fraction `f` (0..1) of a polyline, by length: an arrow drawing into place. */
export function revealed(pts: number[], f: number): number[] {
  if (f >= 1 || pts.length < 4) return pts
  if (f <= 0) return []
  let total = 0
  for (let k = 2; k < pts.length; k += 2) total += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1])
  let left = total * f
  const out = [pts[0], pts[1]]
  for (let k = 2; k < pts.length && left > 0; k += 2) {
    const d = Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]), u = Math.min(1, left / Math.max(1e-9, d))
    out.push(pts[k - 2] + (pts[k] - pts[k - 2]) * u, pts[k - 1] + (pts[k + 1] - pts[k - 1]) * u)
    left -= d
  }
  return out
}

/** A polyline moved `d` px to the right of its travel, each corner along the mean of its two sides' normals. */
export function offsetPath(pts: number[], d: number): number[] {
  if (!d || pts.length < 4) return pts
  const n = pts.length / 2, out: number[] = []
  const normal = (j: number) => {
    const dx = pts[j * 2 + 2] - pts[j * 2], dy = pts[j * 2 + 3] - pts[j * 2 + 1], l = Math.hypot(dx, dy) || 1
    return [-dy / l, dx / l]
  }
  for (let j = 0; j < n; j++) {
    const a = normal(Math.max(0, j - 1)), b = normal(Math.min(n - 2, j))
    let nx = a[0] + b[0], ny = a[1] + b[1]
    const l = Math.hypot(nx, ny) || 1
    // A right-angle corner moves by d along both sides: its diagonal is longer by √2.
    const k = d / Math.max(0.5, (nx * a[0] + ny * a[1]) / l)
    nx /= l; ny /= l
    out.push(pts[j * 2] + nx * k, pts[j * 2 + 1] + ny * k)
  }
  return out
}

/** Where the segment from a rect's centre toward (x, y) leaves the rect. */
function border(r: number[], x: number, y: number): [number, number] {
  const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2, dx = x - cx, dy = y - cy
  const s = Math.min(Math.abs(dx) > 1e-9 ? r[2] / 2 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? r[3] / 2 / Math.abs(dy) : Infinity, 1)
  return [cx + dx * s, cy + dy * s]
}

/**
 * Screen polyline from card a to card b as the map would draw it: the arrow's own route where the
 * map has one (either way round), else a straight line from border to border (a removed arrow has none).
 */
export function screenRoute(r: Renderer, cam: Camera, a: number, b: number): number[] | null {
  const ra = r.rep(a), rb = r.rep(b)
  if (ra === rb || ra < 0 || rb < 0) return null
  const fwd = r.router.route(ra, rb), back = fwd ? null : r.router.route(rb, ra)
  const world = fwd ?? (back ? reverse(back) : null)
  if (world) {
    const out: number[] = []
    for (let k = 0; k < world.length; k += 2) out.push(...cam.toScreen(world[k], world[k + 1]))
    return out
  }
  const sa = r.screenRectOf(ra), sb = r.screenRectOf(rb)
  if (sa[2] < 2 || sb[2] < 2) return null
  const [x0, y0] = border(sa, sb[0] + sb[2] / 2, sb[1] + sb[3] / 2), [x1, y1] = border(sb, sa[0] + sa[2] / 2, sa[1] + sa[3] / 2)
  return [x0, y0, x1, y1]
}

const reverse = (p: number[]) => { const o: number[] = []; for (let k = p.length - 2; k >= 0; k -= 2) o.push(p[k], p[k + 1]); return o }

const stroke = (g: Graphics, p: number[]) => { g.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]) }

/** Draws the state into the renderer's overlay, for this frame. */
export function drawOverlay(r: Renderer, cam: Camera, s: OverlayState) {
  const g = r.overlay
  g.clear()
  for (const i of s.veils) {
    const [x, y, w, h] = r.screenRectOf(i)
    if (w < 4) continue
    g.roundRect(x - 2, y - 2, w + 4, h + 4, 12).fill({ color: COLOR.veil, alpha: 0.78 })
    for (const p of dashes([x, y, x + w, y, x + w, y + h, x, y + h, x, y], 5, 4)) stroke(g, p)
    g.stroke({ width: 1.5, color: COLOR.ghost, alpha: 0.6 })
  }
  for (const ring of s.rings) {
    const [x, y, w, h] = r.screenRectOf(r.rep(ring.i))
    if (w < 4) continue
    g.roundRect(x - 5, y - 5, w + 10, h + 10, 15).stroke({ width: ring.width ?? 2, color: ring.color, alpha: ring.alpha })
  }
  for (const rt of s.routes) {
    const base = screenRoute(r, cam, rt.a, rt.b)
    if (!base) continue
    const p = offsetPath(base, rt.side ?? 0)
    for (const part of rt.ghost ? dashes(p, 6, 6) : [p]) stroke(g, part)
    g.stroke({ width: rt.width, color: rt.color, alpha: rt.alpha, cap: 'round', join: 'round' })
    if (rt.head !== false && p.length >= 4) {
      const n = p.length, x1 = p[n - 2], y1 = p[n - 1], ang = Math.atan2(y1 - p[n - 3], x1 - p[n - 4]), L = 7 + rt.width * 1.6, sp = 0.45
      g.poly([x1, y1, x1 - L * Math.cos(ang - sp), y1 - L * Math.sin(ang - sp), x1 - L * Math.cos(ang + sp), y1 - L * Math.sin(ang + sp)]).fill({ color: rt.color, alpha: rt.alpha })
    }
  }
}
