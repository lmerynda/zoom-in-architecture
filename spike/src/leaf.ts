import { kindName, type Tree } from './model'

/**
 * A leaf's last zoom level. A card with nothing inside and no source to open has no deeper
 * representation: the wheel stops with it framed at a readable size, its siblings round it, and it
 * says what it talks to; the zoom readout names the level instead of a magnification that has
 * stopped meaning anything.
 */

/** How much of the free frame a resting leaf takes on its tighter axis: room left for its siblings round it. */
export const LEAF_FILL = 0.66

/**
 * Past this share of the screen on either axis a leaf is a place the reader is in (the breadcrumb
 * names it and it rests), rather than a card they look at: under LEAF_FILL of any frame most of a
 * screen, over the 0.4 a search or the outline frames a leaf at.
 */
export const LEAF_PLACE = 0.45

/** Whether a leaf w × h on a W × H screen is a place the reader is in. */
export const leafIsPlace = (w: number, h: number, W: number, H: number) => Math.max(w / W, h / H) >= LEAF_PLACE

/** Whether element i ends the map here: nothing inside it and no source file to read on into. */
export function restsAtLeaf(tree: Tree, i: number): boolean {
  return i > 0 && !tree.children[i].length && !tree.els[i].metadata?.path
}

/**
 * The resting view of a leaf at world rect [x, y, w, h]: centred in the free frame [left, top,
 * right, bottom] of a W × H screen, LEAF_FILL of it on the tighter axis. Camera centre and zoom.
 */
export function leafRest(rect: ArrayLike<number>, frame: readonly [number, number, number, number], W: number, H: number) {
  const [x, y, w, h] = [rect[0], rect[1], rect[2], rect[3]]
  const [l, t, r, b] = frame
  const fw = Math.max(40, r - l), fh = Math.max(40, b - t)
  const z = LEAF_FILL * Math.min(fw / w, fh / h)
  // The frame's centre is off the screen's: the camera centre is moved so the leaf sits in the frame's.
  return { x: x + w / 2 - ((l + r) / 2 - W / 2) / z, y: y + h / 2 - ((t + b) / 2 - H / 2) / z, z }
}

type Rel = { other: number; title: string }

/**
 * What a resting leaf says under its description: where it stands in its parent, then what it uses
 * and what uses it, one line per neighbour with every way they talk, and where a neighbour that is
 * not a sibling lives.
 */
export function leafDossier(tree: Tree, i: number, out: Rel[], inn: Rel[], most = 8): string {
  const p = tree.parent[i], sibs = tree.children[p] ?? []
  const lines: string[] = []
  if (p > 0 && sibs.length > 1) lines.push(`${sibs.indexOf(i) + 1} of ${sibs.length} parts in ${tree.els[p].title}`, '')
  const list = (head: string, arrow: string, rels: Rel[]) => {
    const by = new Map<number, string[]>()
    for (const r of rels) { const t = by.get(r.other) ?? []; if (!t.includes(r.title)) t.push(r.title); by.set(r.other, t) }
    if (!by.size) return
    const rows = [...by].map(([o, ts]) => `${arrow} ${tree.els[o].title}${tree.parent[o] === p || tree.parent[o] <= 0 ? '' : ` (${tree.els[tree.parent[o]].title})`} · ${ts.join(', ')}`)
    lines.push(head, ...(rows.length > most ? [...rows.slice(0, most), `  … ${rows.length - most} more`] : rows), '')
  }
  list('USES', '→', out)
  list('USED BY', '←', inn)
  if (!out.length && !inn.length) lines.push('Talks to nothing else on this map')
  while (lines.at(-1) === '') lines.pop()
  return lines.join('\n')
}

/**
 * The zoom readout: a percentage of the whole map while that still means something, and past ten
 * times the whole map the kind of place the reader is in (Component, Module), the percentage kept
 * for the tooltip.
 */
export function scaleReadout(z: number, whole: number, here: { kind: string; metadata?: Record<string, string> } | null): { text: string; title: string } {
  const p = (100 * z) / whole
  const pct = `${p >= 10000 ? `${(p / 1000).toFixed(p >= 100000 ? 0 : 1)}k` : Math.round(p)}%`
  const kind = here ? kindName(here) : ''
  if (p < 1000 || !kind) return { text: pct, title: 'Zoom: 100% is the whole map' }
  const name = kind[0].toUpperCase() + kind.slice(1)
  return { text: name, title: `Zoom ${pct} of the whole map, at a ${kind.toLowerCase()}` }
}
