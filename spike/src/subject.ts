import type { Frame } from './camera'

/**
 * A relation the view is about (a folded wire, a card stepped to with ] or [, a change or a
 * problem's two ends), framed whole however far apart its ends stand (main.ts frameCards). Past a
 * distance the framing that fits both draws them as specks among every other route of the map: the
 * camera has shown the relation and the reader cannot see it. This module is the rule for when that
 * happens and where the ends' names go then (render.ts drawSubject).
 */

/** The smallest name, in screen px, read without leaning in: an end named smaller is not named. */
export const READABLE_PX = 12
/** The size an end's name is pinned at when its card cannot carry it. */
export const PIN_PX = 13

/**
 * Whether a relation framed whole is past legibility: some end does not carry its own name at a
 * readable size (`namePx`, 0 when it carries none). Then both names are pinned beside their ends,
 * the route is drawn above every other at full strength, and the rest of the map recedes.
 */
export function pastLegible(namePx: number[]): boolean {
  return namePx.some(px => !(px >= READABLE_PX))
}

/** A pinned name: its box on the screen, the point of the end it names, and whether that end lies outside the free frame (the name then stands at the frame's edge, toward it). */
export interface Pin { x: number; y: number; w: number; h: number; ax: number; ay: number; edge: boolean }

/**
 * Where the names of a relation's ends go: each above its end (a screen rect x, y, w, h), or below
 * where the frame's top leaves no room, inside the free frame that holds the end, `gap` px off it.
 * An end outside every frame has its name at the edge of the nearest, on the line toward it. A
 * second name that would cover the first takes the other side of its end, else steps clear of it.
 * `size` gives each name's box (w, h). Pure: the renderer measures and draws.
 */
export function placePins(ends: [number, number, number, number][], size: [number, number][], frames: Frame[], gap = 4): Pin[] {
  if (!frames.length) return []
  const pins: Pin[] = []
  const overlaps = (p: { x: number; y: number; w: number; h: number }, q: Pin) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h
  ends.forEach(([x, y, w, h], k) => {
    const [lw, lh] = size[k] ?? [0, 0]
    const ax = x + w / 2, ay = y + h / 2
    const inF = (f: Frame) => ax >= f[0] && ax <= f[2] && ay >= f[1] && ay <= f[3]
    const dist = (f: Frame) => Math.hypot(Math.max(f[0] - ax, 0, ax - f[2]), Math.max(f[1] - ay, 0, ay - f[3]))
    const f = frames.find(inF) ?? frames.reduce((a, c) => (dist(c) < dist(a) ? c : a))
    const edge = !inF(f)
    const clampX = (v: number) => Math.max(f[0], Math.min(f[2] - lw, v))
    const clampY = (v: number) => Math.max(f[1], Math.min(f[3] - lh, v))
    const above = { x: clampX(ax - lw / 2), y: clampY(y - gap - lh), w: lw, h: lh }
    const below = { x: clampX(ax - lw / 2), y: clampY(y + h + gap), w: lw, h: lh }
    // Above where the frame's top leaves room; an end past the frame's foot is named at its foot.
    let at = y - gap - lh >= f[1] && !(edge && ay > f[3]) ? above : below
    for (const q of pins) {
      if (!overlaps(at, q)) continue
      const other = at === above ? below : above
      if (!overlaps(other, q)) { at = other; continue }
      // Both sides covered: step clear of the name already placed, down where there is room, else up.
      const down = clampY(q.y + q.h + 2), up = clampY(q.y - lh - 2)
      at = { ...at, y: !overlaps({ ...at, y: down }, q) ? down : up }
    }
    pins.push({ ...at, ax, ay, edge })
  })
  return pins
}

/** A route cut short of its end by `r` px: from the first point that far back, to where the line crosses that distance. */
export function trimEnd(p: number[], r: number): number[] {
  const n = p.length, ex = p[n - 2], ey = p[n - 1]
  for (let j = n - 4; j >= 0; j -= 2) {
    const d0 = Math.hypot(p[j] - ex, p[j + 1] - ey)
    if (d0 < r) continue
    const d1 = Math.hypot(p[j + 2] - ex, p[j + 3] - ey), u = d0 > d1 ? (r - d1) / (d0 - d1) : 0
    return [...p.slice(0, j + 2), p[j + 2] + (p[j] - p[j + 2]) * u, p[j + 3] + (p[j + 1] - p[j + 3]) * u]
  }
  return p
}
