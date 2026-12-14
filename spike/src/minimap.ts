import type { Camera } from './camera'
import type { World } from './layout'
import type { Tree } from './model'

/** A box of a canvas showing one card's inside: where it sits, and the scale from world to canvas. */
interface Pane { x: number; y: number; w: number; h: number; frame: number; s: number; ox: number; oy: number }

/**
 * A press on the minimap: on a part (or the empty space of a frame), and whether it became a drag.
 * `frame` is the local map's frame when pressed and `at` the pane pressed, as drawn then: a drag moves
 * the camera, and with it the place the minimap would frame, so the whole gesture is read and drawn
 * in the frame the press was made in. `inPart`: the press was made while in one of that frame's parts.
 */
interface Press { pane: 'global' | 'local'; target: number; x0: number; y0: number; drag: boolean; frame: number; at: Pane; inPart: boolean }

const FONT = '11px system-ui, -apple-system, "Segoe UI", sans-serif'
const BOLD = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif'
const HEAD = 16

/**
 * The level the global locator shows: the first from the root with more than one part, so a map
 * that is one system all the way down still names which of its parts you are in.
 */
export function globalLevel(tree: Tree): number {
  let g = 0
  while (tree.children[g].length === 1) g = tree.children[g][0]
  return g
}

/** The part of `level` that holds node n (n itself when it is one); -1 when n is not inside `level`. */
export function partOf(tree: Tree, level: number, n: number): number {
  for (let c = n; c > 0; c = tree.parent[c]) if (tree.parent[c] === level) return c
  return -1
}

/**
 * The local map's frame for a place: the place's parent, so the place is shown among its siblings.
 * A place at or above the global level frames the global level itself.
 */
export function localFrame(tree: Tree, here: number): number {
  const g = globalLevel(tree)
  if (here <= 0 || here === g || tree.isAncestor(here, g)) return g
  return tree.parent[here]
}

/**
 * Where a drag on the local map, pressed while in one of the frame's parts, settles: -1 when one
 * part fills at least half the view [x0, y0, x1, y1] (the reader dragged onto it), else the part
 * nearest the view's centre, which the drag was released toward. A view left between parts, on
 * the gap or on slices of two of them, lands on a destination instead.
 */
export function landing(tree: Tree, rect: Float64Array, frame: number, view: [number, number, number, number]): number {
  const [x0, y0, x1, y1] = view, area = Math.max(1e-12, (x1 - x0) * (y1 - y0)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  let most = 0, best = -1, bestD = Infinity
  for (const c of tree.children[frame]) {
    const l = rect[c * 4], t = rect[c * 4 + 1], r = l + rect[c * 4 + 2], b = t + rect[c * 4 + 3]
    most = Math.max(most, Math.max(0, Math.min(x1, r) - Math.max(x0, l)) * Math.max(0, Math.min(y1, b) - Math.max(y0, t)))
    const d = Math.hypot(Math.max(l - cx, 0, cx - r), Math.max(t - cy, 0, cy - b))
    if (d < bestD) { bestD = d; best = c }
  }
  return most / area >= 0.5 ? -1 : best
}

/** `s` cut with an ellipsis to fit `w` pixels in the context's font; '' when not even a letter fits. */
function fit(g: CanvasRenderingContext2D, s: string, w: number) {
  if (g.measureText(s).width <= w) return s
  let lo = 0, hi = s.length
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (g.measureText(s.slice(0, m) + '…').width <= w) lo = m; else hi = m - 1 }
  return lo ? s.slice(0, lo) + '…' : ''
}

/** `s` in at most `max` lines of `w` pixels, broken between words, the last cut with an ellipsis if need be. */
function wrap(g: CanvasRenderingContext2D, s: string, w: number, max: number) {
  const out: string[] = []
  let rest = s.split(' ')
  while (rest.length && out.length < max - 1) {
    let k = 1
    while (k < rest.length && g.measureText(rest.slice(0, k + 1).join(' ')).width <= w) k++
    if (g.measureText(rest.slice(0, k).join(' ')).width > w) break
    out.push(rest.slice(0, k).join(' '))
    rest = rest.slice(k)
  }
  if (rest.length) out.push(fit(g, rest.join(' '), w))
  return out.filter(Boolean)
}

/** Fits card `frame`'s parts into the box, below its heading: its own header and margins would only shrink them. */
function pane(tree: Tree, world: World, frame: number, x: number, y: number, w: number, h: number): Pane {
  const r = world.rect, kids = tree.children[frame].length ? tree.children[frame] : [frame]
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const c of kids) { x0 = Math.min(x0, r[c * 4]); y0 = Math.min(y0, r[c * 4 + 1]); x1 = Math.max(x1, r[c * 4] + r[c * 4 + 2]); y1 = Math.max(y1, r[c * 4 + 1] + r[c * 4 + 3]) }
  const iw = w - 10, ih = h - HEAD - 8, fw = x1 - x0, fh = y1 - y0
  const s = Math.min(iw / fw, ih / fh)
  return { x, y, w, h, frame, s, ox: x + 5 + (iw - fw * s) / 2 - x0 * s, oy: y + HEAD + 3 + (ih - fh * s) / 2 - y0 * s }
}

/** The part of the pane's frame at canvas point (px, py), or -1 for its empty space. */
function partAt(tree: Tree, world: World, p: Pane, px: number, py: number) {
  const r = world.rect, wx = (px - p.ox) / p.s, wy = (py - p.oy) / p.s
  for (const c of tree.children[p.frame]) if (wx >= r[c * 4] && wy >= r[c * 4 + 1] && wx <= r[c * 4] + r[c * 4 + 2] && wy <= r[c * 4 + 1] + r[c * 4 + 3]) return c
  return -1
}

/**
 * Draws card `frame`'s parts in the pane, each named where its name fits: `mark` is the place you
 * are in, `hot` the one the pointer points at. Inside those two their own parts show faintly, and
 * `inner`, one of mark's parts, stands out among them: the way on toward where you are.
 */
export function drawFrame(g: CanvasRenderingContext2D, tree: Tree, world: World, p: Pane, title: string, mark: number, hot: number, inner = -1, names = true) {
  const r = world.rect
  const box = (i: number): [number, number, number, number] => [p.ox + r[i * 4] * p.s, p.oy + r[i * 4 + 1] * p.s, r[i * 4 + 2] * p.s, r[i * 4 + 3] * p.s]
  g.font = BOLD
  g.fillStyle = '#e2e8f0'
  g.textBaseline = 'middle'
  g.fillText(fit(g, title, p.w - 8), p.x + 4, p.y + HEAD / 2 + 1)
  g.save()
  g.beginPath(); g.rect(p.x, p.y + HEAD, p.w, p.h - HEAD); g.clip()
  for (const c of tree.children[p.frame]) {
    const [x, y, w, h] = box(c)
    const on = c === mark, lit = c === hot
    g.fillStyle = on ? 'rgba(96,165,250,0.34)' : lit ? 'rgba(251,191,36,0.24)' : 'rgba(148,163,184,0.16)'
    g.fillRect(x, y, w, h)
    g.strokeStyle = on ? '#93c5fd' : lit ? '#fbbf24' : 'rgba(148,163,184,0.5)'
    g.lineWidth = on || lit ? 1.5 : 1
    g.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
    if ((on || lit) && w > 16 && h > 16) {
      for (const k of tree.children[c]) {
        const [kx, ky, kw, kh] = box(k)
        g.fillStyle = k === inner ? 'rgba(248,250,252,0.55)' : 'rgba(226,232,240,0.14)'
        g.fillRect(kx, ky, kw, kh)
      }
    }
  }
  // Names last, over the shapes; the marked and pointed-at parts always name themselves, past their edge if need be.
  for (const c of names ? tree.children[p.frame] : []) {
    const [x, y, w, h] = box(c)
    const on = c === mark, lit = c === hot
    g.font = on || lit ? BOLD : FONT
    if (!on && !lit && (w < 26 || h < 12)) continue
    const room = on || lit ? Math.max(w - 6, 90) : w - 6
    const lines = wrap(g, tree.els[c].title, room, Math.max(1, Math.min(3, Math.floor((h - 3) / 13))))
    if (!lines.length) continue
    const tw = Math.max(...lines.map(l => g.measureText(l).width))
    const tx = Math.max(p.x + 2, Math.min(x + 3, p.x + p.w - tw - 4)), ty = Math.min(Math.max(y + 8, p.y + HEAD + 8), p.y + p.h - 8 - (lines.length - 1) * 13)
    if (on || lit) { g.fillStyle = 'rgba(4,6,12,0.78)'; g.fillRect(tx - 2, ty - 7, tw + 4, 14 + (lines.length - 1) * 13) }
    g.fillStyle = on ? '#f8fafc' : lit ? '#fde68a' : '#cbd5e1'
    lines.forEach((l, k) => g.fillText(l, tx, ty + k * 13))
  }
  g.restore()
}

/** Sizes the canvas to its box at the screen's density and returns its context, cleared. */
function context(c: HTMLCanvasElement) {
  const dpr = devicePixelRatio, W = c.clientWidth, H = c.clientHeight
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) }
  const g = c.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, W, H)
  return { g, W, H }
}

/**
 * Two scales: a small global locator naming the part of the map you are in, and a larger local map
 * of the place's parent with its parts named and the view on it, so deep in a map it says where you
 * are among your siblings. Pressing previews: the part under the pointer is named (on the global
 * locator, the local map shows its inside) and the jump is made on release, cancelled by releasing
 * off the minimap. Dragging on the local map steers the view; released over a gap (landing), it
 * settles on the part nearest.
 */
export class Minimap {
  /** Go to part i, framed (release on a part). */
  onGo: (i: number) => void = () => {}
  /** Centre the view on a world point at this zoom (release on the local map's empty space). */
  onPick: (wx: number, wy: number) => void = () => {}
  /** Dragging on the local map moves the camera continuously, like an RTS; `first` on the drag's first move. */
  onDrag: (wx: number, wy: number, first: boolean) => void = () => {}
  /** The place marked: where you are, or where Space will bring you back to. */
  here = 0
  private cam: Camera | null = null
  private global: Pane | null = null
  private local: Pane | null = null
  private hot = -1
  private hotPane: 'global' | 'local' | null = null
  private press: Press | null = null

  constructor(private canvas: HTMLCanvasElement, public tree: Tree, public world: World) {
    const at = (e: PointerEvent): [number, number] => [e.offsetX, e.offsetY]
    const paneAt = (x: number): 'global' | 'local' | null => (this.global && x < this.global.x + this.global.w + 4 ? 'global' : this.local ? 'local' : null)
    const pick = (name: 'global' | 'local' | null, x: number, y: number) => {
      const p = name === 'global' ? this.global : name === 'local' ? this.local : null
      return p ? partAt(this.tree, this.world, p, x, y) : -1
    }
    canvas.addEventListener('pointermove', e => {
      const [x, y] = at(e), pr = this.press
      if (!pr) { const name = paneAt(x); this.point(name, pick(name, x, y)); return }
      if (pr.pane === 'local') {
        if (!pr.drag && Math.hypot(x - pr.x0, y - pr.y0) < 5) return
        const first = !pr.drag
        pr.drag = true
        this.point(null, -1)
        const p = pr.at
        this.onDrag((x - p.ox) / p.s, (y - p.oy) / p.s, first)
        this.redraw()
      } else {
        // On the global locator a press only aims: the part under it is named and its inside previewed.
        pr.target = x < this.global!.x + this.global!.w + 4 ? pick('global', x, y) : pr.target
        this.point('global', pr.target)
      }
    })
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      const [x, y] = at(e), name = paneAt(x)
      if (!name) return
      canvas.setPointerCapture(e.pointerId)
      this.press = { pane: name, target: pick(name, x, y), x0: x, y0: y, drag: false, frame: this.shown, at: name === 'global' ? this.global! : this.local!, inPart: partOf(this.tree, this.shown, this.here) > 0 }
      this.point(name, this.press.target)
    })
    canvas.addEventListener('pointerup', e => {
      const pr = this.press
      this.press = null
      if (!pr) return
      const [x, y] = at(e)
      const off = x < 0 || y < 0 || x > canvas.clientWidth || y > canvas.clientHeight
      this.point(null, -1)
      if (pr.drag && pr.inPart && this.cam) {
        const [wx0, wy0] = this.cam.toWorld(0, 0), [wx1, wy1] = this.cam.toWorld(this.cam.w, this.cam.h)
        const to = landing(this.tree, this.world.rect, pr.frame, [wx0, wy0, wx1, wy1])
        if (to > 0) this.onGo(to)
      }
      if (pr.drag || off) return
      if (pr.target > 0) return this.onGo(pr.target)
      if (pr.pane === 'local') { const p = pr.at; this.onPick((x - p.ox) / p.s, (y - p.oy) / p.s) }
    })
    canvas.addEventListener('pointercancel', () => { this.press = null; this.point(null, -1) })
    canvas.addEventListener('pointerleave', () => { if (!this.press) this.point(null, -1) })
  }

  /** The part the pointer points at, or presses; the local map previews it. */
  private point(name: 'global' | 'local' | null, i: number) {
    if (i === this.hot && name === this.hotPane) return
    this.hot = i; this.hotPane = i > 0 ? name : null
    this.canvas.style.cursor = i > 0 ? 'pointer' : this.press?.drag ? 'grabbing' : 'crosshair'
    this.canvas.title = i > 0 ? `${this.tree.els[i].title}: release to go there` : ''
    this.redraw()
  }

  /** What the local map shows: what a press on the global locator aims at, the frame a press on it was made in, else the place's parent. */
  get shown() {
    if (this.hotPane === 'global' && this.hot > 0) return this.hot
    return this.press?.pane === 'local' ? this.press.frame : localFrame(this.tree, this.here)
  }

  private redraw() { if (this.cam) this.draw(this.cam) }

  draw(cam: Camera) {
    this.cam = cam
    const { tree, world } = this
    const { g, W, H } = context(this.canvas)
    const top = globalLevel(tree), frame = this.shown
    const previewing = this.hotPane === 'global' && this.hot > 0
    // Inside a top part: the locator on the left, a quarter wide; at the top level the local map is all of it.
    const split = frame !== top || previewing
    const gw = split ? Math.round(Math.min(W * 0.3, Math.max(72, W * 0.26))) : 0
    this.global = split ? pane(tree, world, top, 0, 0, gw, H) : null
    this.local = pane(tree, world, frame, gw ? gw + 6 : 0, 0, W - (gw ? gw + 6 : 0), H)
    const part = partOf(tree, top, this.here)
    if (this.global) {
      drawFrame(g, tree, world, this.global, part > 0 ? tree.els[part].title : tree.els[top].title, part, this.hotPane === 'global' ? this.hot : -1, -1, false)
      g.fillStyle = 'rgba(148,163,184,0.25)'
      g.fillRect(gw + 2, 4, 1, H - 8)
    }
    // Said in words too, for a screen reader: what the drawing shows.
    const name = (i: number) => (i > 0 ? tree.els[i].title : 'the whole map')
    const said = `Minimap: ${previewing ? `pressing on ${name(frame)}, which holds` : `in ${name(frame)}`} ${tree.children[frame].map(name).join(', ')}${!previewing && this.here > 0 && tree.parent[this.here] === frame ? `; you are in ${name(this.here)}` : ''}${part > 0 ? `; part of ${name(part)}` : ''}`
    if (this.canvas.getAttribute('aria-label') !== said) this.canvas.setAttribute('aria-label', said)
    const hot = this.hotPane === 'local' ? this.hot : -1
    const kids = tree.children[frame].length
    const title = previewing ? `Release: ${tree.els[frame].title}` : `${frame > 0 ? tree.els[frame].title : 'Whole map'} · ${kids} part${kids === 1 ? '' : 's'}`
    // Previewing a part: its inside, the way on toward where you are standing out.
    drawFrame(g, tree, world, this.local, title, previewing ? -1 : this.here, hot, -1)
    if (previewing) this.drawWay(g, this.local, partOf(tree, frame, this.here))
    this.drawView(g, cam, this.local, !previewing)
    if (this.global) this.drawView(g, cam, this.global, false)
  }

  /** In a preview of a part you are inside, the part of it on your way in. */
  private drawWay(g: CanvasRenderingContext2D, p: Pane, i: number) {
    if (i <= 0) return
    const r = this.world.rect
    g.strokeStyle = '#93c5fd'
    g.lineWidth = 1.5
    g.strokeRect(p.ox + r[i * 4] * p.s, p.oy + r[i * 4 + 1] * p.s, r[i * 4 + 2] * p.s, r[i * 4 + 3] * p.s)
  }

  /** The view on the pane: its box, or a crosshair when it is too small to be one. */
  private drawView(g: CanvasRenderingContext2D, cam: Camera, p: Pane, box: boolean) {
    const [wx0, wy0] = cam.toWorld(0, 0), [wx1, wy1] = cam.toWorld(cam.w, cam.h)
    const vx = p.ox + wx0 * p.s, vy = p.oy + wy0 * p.s, vw = (wx1 - wx0) * p.s, vh = (wy1 - wy0) * p.s
    // Clipped to the pane: zoomed out past it, the view is the pane's own edge, not a line off it.
    g.save()
    g.beginPath(); g.rect(p.x + 1, p.y + HEAD, p.w - 2, p.h - HEAD - 1); g.clip()
    g.strokeStyle = '#f8fafc'
    g.lineWidth = 1.5
    const cx = vx + vw / 2, cy = vy + vh / 2
    if (!box || vw < 6) {
      const k = box ? 7 : 4
      g.beginPath(); g.moveTo(cx - k, cy); g.lineTo(cx + k, cy); g.moveTo(cx, cy - k); g.lineTo(cx, cy + k); g.stroke()
    } else g.strokeRect(vx, vy, vw, vh)
    g.restore()
  }
}

/**
 * Over the breadcrumb: an ancestor among its siblings, with the way on toward where you are inside
 * it, shown while the pointer rests on its crumb or the keyboard is on it.
 */
export class Neighbourhood {
  private canvas = document.createElement('canvas')
  private shown = -1

  constructor(public tree: Tree, public world: World) {
    this.canvas.className = 'neighbourhood panel'
    this.canvas.hidden = true
    this.canvas.setAttribute('aria-hidden', 'true')
    document.body.append(this.canvas)
  }

  /** Shows ancestor `a` of the path under the crumb `under`; `path` runs from the top part down to where you are. */
  show(a: number, path: number[], under: HTMLElement) {
    const { tree, world, canvas } = this
    const frame = a > 0 ? tree.parent[a] : 0
    const r = under.getBoundingClientRect()
    canvas.hidden = false
    const w = canvas.clientWidth
    canvas.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`
    canvas.style.top = `${r.bottom + 6}px`
    this.shown = a
    const { g, W, H } = context(canvas)
    const mark = a > 0 ? a : path[0] ?? -1, inner = path[path.indexOf(mark) + 1] ?? -1
    const kids = tree.children[frame].length
    drawFrame(g, tree, world, pane(tree, world, frame, 0, 0, W, H), `${frame > 0 ? tree.els[frame].title : 'Whole map'} · ${kids} part${kids === 1 ? '' : 's'}`, mark, -1, inner)
  }

  hide() { this.canvas.hidden = true; this.shown = -1 }
  get showing() { return this.shown }
}
