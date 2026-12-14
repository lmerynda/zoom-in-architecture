import type { Tree } from './model'
import { INK, langOf, tokenize, type Lang, type LineState, type Token } from './syntax'

/** Where a file card shows its source this frame, in screen px. */
export interface CodeSlot { i: number; x: number; y: number; w: number; h: number; alpha: number }

/** The code is laid out once at this size and scaled; lines and characters in multiples of it. */
const BASE_PX = 16
const LINE = 1.45
const CHAR = 0.6
const LINE_PX = LINE * BASE_PX
const CHAR_PX = CHAR * BASE_PX
/** Wider lines are clipped: the shape of the code matters more than its far right. */
const MAX_COLS = 120
/**
 * Below this on-screen font size there is no minimap. Down to it a long file still shows its shape
 * (blocks, indentation, cited lines), so a large controller never looks emptier than a small DTO.
 */
const MIN_PX = 0.35
/** From this on-screen font size the code is text; below it, a drawn minimap of the same layout. */
const TEXT_PX = 6
/** Lines prepared, or drawn, per slice of work between frames. */
const SLICE = 600
/** Lines rendered beyond the view, so small moves need no new markup. */
const MARGIN = 0.5
/** Largest side of a minimap canvas, in canvas pixels. */
const MAX_CANVAS = 4096

/** Lines that links cite as evidence, per file path: each line with the relations citing it, in relation order. */
export function citedLines(tree: Tree): Map<string, Map<number, number[]>> {
  const out = new Map<string, Map<number, number[]>>()
  tree.relEvidence.forEach((evs, rel) => {
    for (const ev of evs ?? []) {
      const m = ev.at.match(/^(.+?):(\d+)(?:-(\d+))?$/)
      if (!m) continue
      const lines = out.get(m[1]) ?? out.set(m[1], new Map()).get(m[1])!
      for (let k = Number(m[2]); k <= Number(m[3] ?? m[2]); k++) {
        const rels = lines.get(k) ?? lines.set(k, []).get(k)!
        if (!rels.includes(rel)) rels.push(rel)
      }
    }
  })
  return out
}

/** A relation a line is evidence for, as its glyph says it: which way it runs from the file, and to what. */
export interface Cite { s: number; t: number; out: boolean; label: string }

/**
 * The glyphs of a file's cited lines, one per arrow (two relations between the same cards are one
 * arrow): `out` when the file is at the arrow's start. Clicking one opens that arrow.
 */
export function citesOf(tree: Tree, file: number, lines: Map<number, number[]> | undefined): Map<number, Cite[]> {
  const out = new Map<number, Cite[]>()
  for (const [n, rels] of lines ?? []) {
    const cs: Cite[] = []
    for (const k of rels) {
      const s = tree.rels[k * 2], t = tree.rels[k * 2 + 1]
      if (cs.some(c => c.s === s && c.t === t)) continue
      const from = s === file || tree.isAncestor(s, file)
      cs.push({ s, t, out: from, label: `Open the arrow ${tree.els[s].title} → ${tree.els[t].title}${tree.relTitles[k] ? `: ${tree.relTitles[k]}` : ''}` })
    }
    out.set(n, cs)
  }
  return out
}

/** The reading size: text unfolds into one column and stops growing here; the reader uses the same. */
export const READ_PX = 15
export const READ_LH = 22
/** One column unfolds once it would be this large across the card, and folds back below FOLD_PX. */
const UNFOLD_PX = 8
const FOLD_PX = 7
/** Characters across a reading column: its gutter (glyph, number, gap) and its code, within bounds. */
const readChars = (cols: number) => Math.min(MAX_COLS, Math.max(40, cols + 2))
/** Gutter of a reading column, in characters: a glyph, the number and a gap. */
const gutChars = (pad: number) => pad + 3

/** The file the screen offers to read (the caption names it): Enter, Read file and the wheel past its end read it. */
export interface Offer {
  i: number
  /** The line to open at: a third of the way down the code in view. */
  line: number
  /** The reading column: where that line's top sits and where its text starts, in screen px; the code's box in view. */
  at: { y: number; x: number; box: { x0: number; y0: number; x1: number; y1: number } } | null
}

/** A reading column's hold on its card: which line (0-based, fractional) sits at which fraction of the card's height. */
interface Pin { line: number; frac: number; h: number; top: number; lh: number }

/** Characters between columns. */
const GAP = 4
const MAX_COLUMNS = 12
/** Width of one column in characters: the widest line, within bounds. */
const colChars = (cols: number) => Math.min(MAX_COLS, Math.max(40, cols))
/** Distance from one column's left edge to the next, in layout px. */
const pitch = (cols: number) => (colChars(cols) + GAP) * CHAR_PX

/**
 * How to lay `lines` lines of up to `cols` characters into a w × h box: in as many columns as
 * make the text largest, like a newspaper, and the on-screen font size that gives.
 */
export function codeLayout(lines: number, cols: number, w: number, h: number): { columns: number; px: number } {
  let best = { columns: 1, px: 0 }
  for (let c = 1; c <= Math.min(MAX_COLUMNS, lines); c++) {
    const px = Math.min(h / (Math.ceil(lines / c) * LINE), w / ((c * colChars(cols) + (c - 1) * GAP) * CHAR))
    if (px > best.px) best = { columns: c, px }
  }
  return best
}

/** A file card this wide on screen shows its source: small enough that a file you travel to already shows it. */
export const CODE_W = 110
/** The code fills the card below this fraction of its height; title, kind and description sit above. */
const CODE_TOP = 0.4
/** The text padding of a card, as a fraction of its width (as the renderer lays it out). */
const CARD_PAD = 0.07

/**
 * Where a file card of rect x, y, w, h shows its code: the same in screen px or world units.
 * `lower` moves its top down, as a share of the card's height, under a title on two lines.
 */
export function codeBox(x: number, y: number, w: number, h: number, lower = 0) {
  const pad = CARD_PAD * w, top = y + h * (CODE_TOP + lower)
  return { x: x + pad, y: top, w: w - 2 * pad, h: y + h - pad * 0.6 - top }
}

/** Left edge of the laid-out code inside a box: a long file is narrower than the card, and centred. */
const codeLeft = (box: { x: number; w: number }, cols: number, columns: number, scale: number) =>
  box.x + Math.max(0, (box.w - (columns * pitch(cols) - GAP * CHAR_PX) * scale) / 2)

/**
 * Where line `line` of a file sits on its card of world rect x, y, w, h: the world point at the
 * start of its text, and its font size in world units (on-screen px = font × zoom).
 */
export function linePoint(x: number, y: number, w: number, h: number, lines: number, cols: number, line: number) {
  const box = codeBox(x, y, w, h)
  const { columns, px } = codeLayout(lines, cols, box.w, box.h)
  const scale = px / BASE_PX, per = Math.ceil(lines / columns), k = Math.max(0, Math.min(lines, line) - 1)
  const left = codeLeft(box, cols, columns, scale)
  return {
    x: left + (Math.floor(k / per) * pitch(cols) + colChars(cols) * CHAR_PX * 0.4) * scale,
    y: box.y + ((k % per) + 0.5) * LINE_PX * scale,
    font: px,
  }
}

/** Rows (within each column) and columns that a view of layout rect [x0, x1] × [y0, y1] needs. */
export interface Window { c0: number; c1: number; r0: number; r1: number }

/**
 * The part of a laid-out file in view, widened by `margin` (a fraction of the view) on each side,
 * and clamped to the file. Columns hold `per` rows each.
 */
export function viewWindow(x0: number, x1: number, y0: number, y1: number, cols: number, columns: number, per: number, margin = 0): Window {
  const mx = (x1 - x0) * margin, my = (y1 - y0) * margin
  return {
    c0: Math.max(0, Math.floor((x0 - mx) / pitch(cols))),
    c1: Math.min(columns - 1, Math.floor((x1 + mx) / pitch(cols))),
    r0: Math.max(0, Math.floor((y0 - my) / LINE_PX)),
    r1: Math.min(per, Math.ceil((y1 + my) / LINE_PX)),
  }
}

const covers = (a: Window, b: Window) => a.c0 <= b.c0 && a.c1 >= b.c1 && a.r0 <= b.r0 && a.r1 >= b.r1

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The graph's marked lines of a file (routes, calls, stores…), from its `marks` metadata: "12:route 40:call". */
export function parseMarks(marks = ''): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const m of marks.split(' ')) {
    const [line, kind] = m.split(':')
    if (kind) out.set(Number(line), [...(out.get(Number(line)) ?? []), kind])
  }
  return out
}

export interface CodeMarks { cited?: Set<number>; marks?: Map<number, string[]>; lang?: Lang }

/** A file's lines as the code view shows them: tabs expanded, no trailing empty line. */
export function splitLines(text: string): string[] {
  const lines = text.replace(/\r/g, '').replace(/\t/g, '  ').split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/**
 * Line `n` as markup: its number, coloured tokens, and its marks. A line a link cites is
 * highlighted, and a line the graph marked carries its kinds (route, call, store…) at the end.
 */
export function lineHtml(n: number, pad: number, tokens: Token[], cited: boolean, kinds?: string[]): string {
  const cls = [cited && 'cited', kinds && 'mark'].filter(Boolean).join(' ')
  const body = tokens.map(([kind, t]) => (kind ? `<em class="${kind}">${escape(t)}</em>` : escape(t))).join('')
  const tags = kinds ? kinds.map(kind => `<b>${kind}</b>`).join('') : ''
  return `<span${cls ? ` class="${cls}"` : ''}><i>${String(n).padStart(pad)}</i>${body || ' '}${tags}</span>`
}


/** A file fetched and prepared in slices: tokens and markup per line, and minimaps per column count. */
interface Source {
  lines: string[]
  tokens: Token[][]
  html: string[]
  cols: number
  pad: number
  /** The cited lines, each with the arrows it is evidence for. */
  cited: Map<number, Cite[]>
  marks: Map<number, string[]>
  ready: boolean
  maps: Map<number, HTMLCanvasElement | 'drawing'>
  /** Copies of a minimap, for when one file shows on several cards at once (the Requests view). */
  copies: Map<string, HTMLCanvasElement>
}

interface Shown { wrap: HTMLDivElement; pre: HTMLPreElement; map: HTMLCanvasElement | null; key: string; win: Window | null }

/** A reading column on screen: its box, its lines and its gutter, and the lines they hold now. */
interface Column { wrap: HTMLDivElement; lines: HTMLDivElement; gut: HTMLDivElement; key: string; r0: number; r1: number }

/**
 * Puts a file's minimap canvas in the box showing that file. A canvas is one element, and boxes
 * trade files as the view moves, so another box may hold it still: the box showing the file takes
 * it, and a box only ever removes a canvas that is still inside it.
 */
export function holdMinimap(s: Pick<Shown, 'wrap' | 'pre' | 'map' | 'key' | 'win'>, canvas: HTMLCanvasElement) {
  if (s.map === canvas && canvas.parentElement === s.wrap) return
  s.pre.replaceChildren()
  if (s.map && s.map !== canvas && s.map.parentElement === s.wrap) s.map.remove()
  s.map = canvas
  s.wrap.append(canvas)
  s.key = ''
  s.win = null
}

/** A copy of a drawn minimap, made once per key and kept with its source. */
function copyOf(src: Source, key: string, canvas: HTMLCanvasElement): HTMLCanvasElement {
  let c = src.copies.get(key)
  if (!c) {
    c = document.createElement('canvas')
    c.width = canvas.width; c.height = canvas.height
    c.style.cssText = canvas.style.cssText
    c.getContext('2d')!.drawImage(canvas, 0, 0)
    src.copies.set(key, c)
  }
  return c
}

/** Runs `step` until it returns false, a slice at a time, yielding to frames in between. */
function sliced(step: () => boolean) {
  const run = () => { if (step()) setTimeout(run, 0) }
  setTimeout(run, 0)
}

/**
 * The 0-based (fractional) line under screen point (fx, fy) of a file laid out like a newspaper
 * in a slot: the column the point is over, the row at its height.
 */
export function newspaperLine(slot: { x: number; y: number; w: number; h: number }, lines: number, cols: number, fx: number, fy: number): number {
  const { columns, px } = codeLayout(lines, cols, slot.w, slot.h)
  const scale = px / BASE_PX, per = Math.ceil(lines / columns)
  const c = Math.max(0, Math.min(columns - 1, Math.floor((fx - codeLeft(slot, cols, columns, scale)) / (pitch(cols) * scale))))
  const r = Math.max(0, Math.min(per, (fy - slot.y) / (LINE_PX * scale)))
  return Math.min(lines, c * per + r)
}

/**
 * Where a reading column of `lines` lines of height `lh` starts (its first line's top, screen px)
 * in a slot, held by its pin: the pinned line at its fraction of the card, yet never leaving a gap
 * above the first line or below the last; a file shorter than the slot starts at its top.
 */
export function columnTop(slot: { y: number; h: number }, lines: number, lh: number, pin: { line: number; frac: number }): number {
  const total = lines * lh
  if (total <= slot.h) return slot.y
  return Math.min(slot.y, Math.max(slot.y + slot.h - total, slot.y + pin.frac * slot.h - pin.line * lh))
}

/** Lines rendered beyond a reading column's view, so scrolling and zooming need no new markup each frame. */
const COLUMN_MARGIN = 30

/**
 * Past a file card's last level, the file itself. Far out it is a drawn minimap of the code, laid
 * out like a newspaper to fill the lower part of the card; once one column of it would be large
 * enough across the card, it unfolds into one reading column: the line under the pointer stays
 * where it is, numbers stand in a gutter locked to the view's left edge, and the text grows only to
 * the reading size. Only the lines in view are in the page, and all preparation runs in slices
 * between frames, starting as soon as the card is big enough to ask for the file. The dev server
 * serves the source from the mapped repository; without one (a static build) cards stay as they are.
 */
export class CodeView {
  private shown: Shown[] = []
  private columns: Column[] = []
  private sources = new Map<string, Source | 'loading' | null>()
  private cited = new Map<string, Map<number, number[]>>()
  /** Per card, how much further the camera may zoom in before its code has nothing more to show. */
  private rooms = new Map<number, number>()
  private pins = new Map<number, Pin>()
  /** Where the reader left a file, to pin its column there on the next frame: line (1-based) at screen y. */
  private pending: { i: number; line: number; y: number } | null = null
  private cap = document.createElement('div')
  private offered: Offer | null = null
  /** How far a wheel past the end has gone toward reading, 0 to 1, shown on the caption. */
  private pressed = 0
  /** Read file on the caption, and a click on a cited line's glyph. */
  onRead: (i: number) => void = () => {}
  onCite: (c: Cite) => void = () => {}

  constructor(private root: HTMLElement, private model: string, private tree: Tree) {
    this.cited = citedLines(tree)
    this.cap.className = 'code-cap'
    this.cap.hidden = true
    root.append(this.cap)
    this.cap.addEventListener('click', e => { if ((e.target as Element).closest('button') && this.offered) this.onRead(this.offered.i) })
    root.addEventListener('click', e => {
      const g = (e.target as Element).closest<HTMLElement>('.cite')
      const col = g?.closest('.code-read') as HTMLElement | null
      if (!g || !col) return
      const i = Number(col.dataset.i), path = this.tree.els[i]?.metadata?.path, src = path ? this.sources.get(path) : null
      const c = src && src !== 'loading' ? src.cited.get(Number(g.dataset.line))?.[Number(g.dataset.k)] : null
      if (c) this.onCite(c)
    })
  }

  /** A new model version: its files may have changed, and so may what they cite and mark. */
  reset(tree: Tree) {
    this.tree = tree
    this.cited = citedLines(tree)
    this.sources.clear()
    this.pins.clear()
    for (const s of this.shown) s.key = ''
    for (const c of this.columns) c.key = ''
  }

  private load(path: string, i: number) {
    this.sources.set(path, 'loading')
    fetch(`${import.meta.env.BASE_URL}source/${this.model}?path=${encodeURIComponent(path)}`)
      .then(r => (r.ok ? r.text() : null))
      .then(text => {
        if (text == null) return this.sources.set(path, null)
        const lines = splitLines(text)
        const src: Source = {
          lines, tokens: [], html: [], pad: String(lines.length).length, ready: false, maps: new Map(),
          cols: Math.max(...lines.map(l => l.length)) + String(lines.length).length + 1,
          cited: citesOf(this.tree, i, this.cited.get(path)), marks: parseMarks(this.tree.els[i]?.metadata?.marks), copies: new Map(),
        }
        this.sources.set(path, src)
        const lang = langOf(path), state: LineState = { open: '', close: '' }
        let k = 0
        sliced(() => {
          for (const end = Math.min(lines.length, k + SLICE); k < end; k++) {
            src.tokens[k] = tokenize(lines[k], lang, state)
            src.html[k] = lineHtml(k + 1, src.pad, src.tokens[k], src.cited.has(k + 1), src.marks.get(k + 1))
          }
          if (k < lines.length) return true
          src.ready = true
          return false
        })
      })
      .catch(() => this.sources.set(path, null))
  }

  /** Draws the minimap for a column count, in slices; it shows once complete. */
  private draw(src: Source, columns: number) {
    src.maps.set(columns, 'drawing')
    const per = Math.ceil(src.lines.length / columns)
    const w = columns * pitch(src.cols) - GAP * CHAR_PX, h = per * LINE_PX
    // About a canvas pixel per character, less for files too big for one canvas.
    const q = Math.min(1 / CHAR_PX, MAX_CANVAS / w, MAX_CANVAS / h)
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(w * q); canvas.height = Math.ceil(h * q)
    canvas.style.cssText = `width:${w}px;height:${h}px`
    const g = canvas.getContext('2d')!
    const bar = Math.max(1, LINE_PX * q * 0.55), cw = CHAR_PX * q
    let k = 0
    sliced(() => {
      for (const end = Math.min(src.lines.length, k + SLICE); k < end; k++) {
        const x0 = Math.floor(k / per) * pitch(src.cols) * q, y = (k % per) * LINE_PX * q
        const n = k + 1
        if (src.cited.has(n) || src.marks.has(n)) {
          // Cited lines are violet, as in the reader and the panel: a citation backs a link.
          g.fillStyle = src.cited.has(n) ? 'rgba(196,181,253,0.35)' : 'rgba(34,211,238,0.25)'
          g.fillRect(x0, y, colChars(src.cols) * cw, LINE_PX * q)
        }
        let x = x0 + (src.pad + 1) * cw
        for (const [kind, t] of src.tokens[k]) {
          const lead = t.length - t.trimStart().length, body = t.trim().length
          if (body) { g.fillStyle = INK[kind]; g.fillRect(x + lead * cw, y + (LINE_PX * q - bar) / 2, body * cw, bar) }
          x += t.length * cw
        }
      }
      if (k < src.lines.length) return true
      src.maps.set(columns, canvas)
      return false
    })
  }

  /** How many times further the camera may zoom in on card i: its code then reads at full size across the view. */
  room(i: number): number | undefined { return this.rooms.get(i) }

  /** The file the caption offers to read now, or null when the screen offers none. */
  offer(): Offer | null { return this.offered }

  /** Shows how far a wheel past the end has gone toward reading (0 to 1) on the caption. */
  press(f: number) {
    this.pressed = Math.max(0, Math.min(1, f))
    this.cap.style.setProperty('--press', String(this.pressed))
    this.cap.classList.toggle('pressing', this.pressed > 0)
  }

  /** Pins card i's reading column on the next frame so line `line` (1-based) has its top at screen y: where the reader left it. */
  pin(i: number, line: number, y: number) { this.pending = { i, line, y } }

  /** A file's line count and width once it is fetched and prepared, or null if it has no source. */
  async measure(i: number): Promise<{ lines: number; cols: number } | null> {
    const src = await this.prepared(i)
    return src && { lines: src.lines.length, cols: src.cols }
  }

  /**
   * Card i's file fetched and prepared: its lines, their markup (numbers, colours, marks), and which
   * lines are cited (with their arrows) and marked; null when there is no source to show (a static
   * build, a failed fetch). A failed fetch is tried again on the next call.
   */
  async prepared(i: number): Promise<{ lines: string[]; html: string[]; cols: number; cited: Map<number, Cite[]>; marks: Map<number, string[]> } | null> {
    const path = this.tree.els[i]?.metadata?.path
    if (!path) return null
    if (this.sources.get(path) === null) this.sources.delete(path)
    if (!this.sources.has(path)) this.load(path, i)
    for (let t = 0; t < 400; t++) {
      const src = this.sources.get(path)
      if (src === null || src === undefined) return null
      if (src !== 'loading' && src.ready) return src
      await new Promise(r => setTimeout(r, 25))
    }
    return null
  }

  /**
   * Lays out each file card's code for this frame. `focus` is where a zoom centres (the pointer,
   * else the view's middle): a reading column keeps the line there in place as the zoom changes.
   */
  update(slots: CodeSlot[], W: number, H: number, focus: [number, number] | null) {
    this.rooms.clear()
    let k = 0, kc = 0
    // A canvas is one element: a second card showing the same minimap this frame gets a copy.
    const used = new Map<HTMLCanvasElement, number>()
    const reading = new Set<number>()
    let best: { offer: Offer; area: number; text: string; pos: [number, number] } | null = null
    // The caption names the file pointed at (or at the view's middle) before the one taking most of the view.
    const [px, py] = focus ?? [W / 2, H / 2]
    const rank = (x0: number, y0: number, x1: number, y1: number) => (x1 - x0) * (y1 - y0) + (px >= x0 && px <= x1 && py >= y0 && py <= y1 ? 1e12 : 0)
    // A file still loading that would outrank every loaded one (the one pointed at): the caption waits for it rather than naming a neighbour.
    let awaited = 0
    for (const slot of slots) {
      const path = this.tree.els[slot.i]?.metadata?.path
      if (!path) continue
      if (!this.sources.has(path)) this.load(path, slot.i)
      const src = this.sources.get(path)
      if (!src || src === 'loading' || !src.ready) {
        const x0 = Math.max(slot.x, 0), y0 = Math.max(slot.y, 0), x1 = Math.min(slot.x + slot.w, W), y1 = Math.min(slot.y + slot.h, H)
        if (x1 > x0 && y1 > y0) awaited = Math.max(awaited, rank(x0, y0, x1, y1))
        continue
      }
      const n = src.lines.length, across = readChars(src.cols) * CHAR
      // Room to zoom until one column reads at full size and the code spans most of the view.
      this.rooms.set(slot.i, Math.max(across * READ_PX, W * 0.9) / slot.w)
      // Only the visible part of the card gets a box, however far it is zoomed; the code moves inside it.
      const x0 = Math.max(slot.x, 0), y0 = Math.max(slot.y, 0)
      const x1 = Math.min(slot.x + slot.w, W), y1 = Math.min(slot.y + slot.h, H)
      if (x1 <= x0 || y1 <= y0) continue
      const fw = slot.w / across
      if (fw >= (this.pins.has(slot.i) ? FOLD_PX : UNFOLD_PX)) {
        reading.add(slot.i)
        const c = (this.columns[kc] ??= this.makeColumn())
        kc++
        const offer = this.column(c, slot, src, Math.min(READ_PX, fw), [x0, y0, x1, y1], focus)
        const area = rank(x0, y0, x1, y1)
        if (x1 - x0 >= 260 && (!best || area > best.area)) best = { offer, area, text: `${offer.line}/${n}`, pos: [x0 + 8, y0 - 36] }
        continue
      }
      const { columns, px } = codeLayout(n, src.cols, slot.w, slot.h)
      if (px < MIN_PX) continue
      const text = px >= TEXT_PX
      const map = text ? null : src.maps.get(columns)
      if (!text && !map) this.draw(src, columns)
      if (!text && !(map instanceof HTMLCanvasElement)) continue

      const s = (this.shown[k] ??= this.make())
      k++
      s.wrap.hidden = false
      s.wrap.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px;opacity:${slot.alpha}`
      // A long file fills the card's height and is narrower than it: centred, so zooming in on the
      // card's middle (where a fly-in aims) lands on code.
      const scale = px / BASE_PX
      const ox = codeLeft(slot, src.cols, columns, scale)
      const transform = `translate(${ox - x0}px,${slot.y - y0}px) scale(${scale})`
      // A file that fills much of the screen but is still too small to read says what it is, and how to read it.
      if (x1 - x0 >= Math.min(W * 0.5, 360)) {
        const area = rank(x0, y0, x1, y1)
        const line = Math.floor(newspaperLine(slot, n, src.cols, (x0 + x1) / 2, (y0 + y1) / 2)) + 1
        const marked = new Set([...src.cited.keys(), ...src.marks.keys()]).size
        if (!best || area > best.area) best = { offer: { i: slot.i, line: Math.min(n, line), at: null }, area, text: `${n} lines${marked ? ` · ${marked} marked` : ''}`, pos: [x0 + 8, y0 - 36] }
      }
      if (!text) {
        const n2 = used.get(map as HTMLCanvasElement) ?? 0
        used.set(map as HTMLCanvasElement, n2 + 1)
        const canvas = n2 ? copyOf(src, `${columns}:${n2}`, map as HTMLCanvasElement) : (map as HTMLCanvasElement)
        holdMinimap(s, canvas)
        canvas.style.transform = transform
        s.pre.hidden = true
        continue
      }
      if (s.map) { if (s.map.parentElement === s.wrap) s.map.remove(); s.map = null }
      s.pre.hidden = false
      s.pre.style.transform = transform
      // Text: only the lines in view (and a margin) are in the page, re-rendered when the view leaves them.
      const per = Math.ceil(n / columns)
      const view = [(x0 - ox) / scale, (x1 - ox) / scale, (y0 - slot.y) / scale, (y1 - slot.y) / scale] as const
      const need = viewWindow(...view, src.cols, columns, per)
      const key = `${path}|${columns}`
      if (s.key !== key || !s.win || !covers(s.win, need)) {
        // Render past the view, so the next small moves (and every zoom in) need no new markup.
        const win = viewWindow(...view, src.cols, columns, per, MARGIN)
        let html = ''
        const width = colChars(src.cols) * CHAR_PX
        for (let c = win.c0; c <= win.c1; c++) {
          const from = c * per + win.r0, to = Math.min(n, c * per + win.r1)
          if (from >= to) continue
          html += `<div style="left:${c * pitch(src.cols)}px;top:${win.r0 * LINE_PX}px;width:${width}px">${src.html.slice(from, to).join('')}</div>`
        }
        s.pre.innerHTML = html
        s.key = key
        s.win = win
      }
    }
    for (let j = k; j < this.shown.length; j++) this.shown[j].wrap.hidden = true
    for (let j = kc; j < this.columns.length; j++) this.columns[j].wrap.hidden = true
    // A column folded away forgets where it stood; the reader's place waits only one frame.
    for (const i of this.pins.keys()) if (!reading.has(i)) this.pins.delete(i)
    this.pending = null
    if (best && awaited > best.area) best = null
    this.caption(best && { ...best.offer, text: best.text, pos: best.pos })
  }

  /** The one caption: the file offered, where in it, and Read file. Never shown without a file to read. */
  private caption(o: (Offer & { text: string; pos: [number, number] }) | null) {
    const was = this.offered
    this.offered = o && { i: o.i, line: o.line, at: o.at }
    this.cap.hidden = !o
    if (!o) { if (this.pressed) this.press(0); return }
    if (was?.i !== o.i) this.press(0)
    // Just above the code in view, off the lines it names; where that is under the top bar, just below the bar.
    const [left, top] = o.pos
    this.cap.style.left = `${left}px`
    this.cap.style.top = `max(${top}px, calc(var(--bar, 52px) + 8px))`
    const path = this.tree.els[o.i].metadata!.path
    const key = `${o.i}|${o.text}`
    if (this.cap.dataset.key === key) return
    this.cap.dataset.key = key
    const name = document.createElement('span')
    name.className = 'cap-path'
    name.textContent = path
    const at = document.createElement('span')
    at.className = 'cap-at'
    at.textContent = o.text
    const read = document.createElement('button')
    read.className = 'cap-read'
    read.innerHTML = 'Read file <kbd>Enter</kbd>'
    read.title = `Read ${path} (Enter, or keep scrolling)`
    const bar = document.createElement('i')
    bar.className = 'cap-press'
    bar.setAttribute('aria-hidden', 'true')
    this.cap.replaceChildren(name, at, read, bar)
  }

  /**
   * Card slot.i's code as one reading column at font size f: pinned so the line under the zoom's
   * focus stays put while the zoom changes and moves with the card when it pans; the gutter locked
   * to the view's left edge. Returns the offer to read it from here.
   */
  private column(c: Column, slot: CodeSlot, src: Source, f: number, [x0, y0, x1, y1]: number[], focus: [number, number] | null): Offer {
    const i = slot.i, n = src.lines.length, lh = (f * READ_LH) / READ_PX
    const inside = focus && focus[0] >= x0 && focus[0] <= x1 && focus[1] >= y0 && focus[1] <= y1
    const [fx, fy] = inside ? focus! : [(x0 + x1) / 2, (y0 + y1) / 2]
    let pin = this.pins.get(i)
    const unfolding = !pin
    if (this.pending?.i === i) {
      pin = { line: this.pending.line - 1, frac: (this.pending.y - slot.y) / slot.h, h: slot.h, top: 0, lh }
    } else if (!pin) {
      // Unfolding: the line the pointer was over in the miniature stays under it.
      pin = { line: newspaperLine(slot, n, src.cols, fx, fy), frac: (fy - slot.y) / slot.h, h: slot.h, top: 0, lh }
    } else if (Math.abs(slot.h / pin.h - 1) > 1e-6) {
      pin.line = (fy - pin.top) / pin.lh
      pin.frac = (fy - slot.y) / slot.h
    }
    const top = columnTop(slot, n, lh, pin)
    Object.assign(pin, { h: slot.h, top, lh })
    this.pins.set(i, pin)
    const ch = CHAR * f, gw = gutChars(src.pad) * ch
    // The column at the card's left; a card running off the view's left edge has it start just inside
    // the view instead, so line starts and numbers always show (a long line's end may be cut).
    const left = slot.x >= x0 ? slot.x : x0 + 8
    const r0 = Math.max(0, Math.floor((y0 - top) / lh)), r1 = Math.min(n, Math.ceil((y1 - top) / lh))
    const key = `${this.tree.els[i].id}|${src.lines.length}`
    if (c.key !== key || r0 < c.r0 || r1 > c.r1) {
      c.r0 = Math.max(0, r0 - COLUMN_MARGIN); c.r1 = Math.min(n, r1 + COLUMN_MARGIN); c.key = key
      c.lines.innerHTML = src.html.slice(c.r0, c.r1).join('')
      let gut = ''
      for (let m = c.r0 + 1; m <= c.r1; m++) {
        const cites = src.cited.get(m)
        const glyphs = cites ? cites.slice(0, 2).map((x, j) => `<b class="cite${x.out ? '' : ' in'}" data-line="${m}" data-k="${j}" title="${escape(x.label)}" aria-label="${escape(x.label)}" role="button">${x.out ? '→' : '←'}</b>`).join('') : ''
        gut += `<span${cites ? ' class="cited"' : ''}>${glyphs}${m}</span>`
      }
      c.gut.innerHTML = gut
    }
    c.wrap.hidden = false
    c.wrap.dataset.i = String(i)
    c.wrap.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px;opacity:${slot.alpha};--a:${fy - y0}px`
    const gx = Math.max(left, x0) - x0
    c.lines.style.cssText = `left:${left + gw - x0}px;top:${top + c.r0 * lh - y0}px;font-size:${f}px;line-height:${lh}px`
    c.gut.style.cssText = `left:${gx}px;top:${top + c.r0 * lh - y0}px;width:${gw}px;font-size:${f}px;line-height:${lh}px`
    if (unfolding && this.pending?.i !== i) { c.wrap.classList.remove('unfold'); void c.wrap.offsetWidth; c.wrap.classList.add('unfold') }
    // The line named and opened: a third of the way down the code in view, as the reader names it.
    const line = Math.max(1, Math.min(n, Math.floor((y0 + (y1 - y0) / 3 - top) / lh) + 1))
    return { i, line, at: { y: top + (line - 1) * lh, x: left + gw, box: { x0, y0, x1, y1 } } }
  }

  private make(): Shown {
    const wrap = document.createElement('div')
    wrap.className = 'code'
    const pre = document.createElement('pre')
    wrap.append(pre)
    this.root.insertBefore(wrap, this.cap)
    return { wrap, pre, map: null, key: '', win: null }
  }

  private makeColumn(): Column {
    const wrap = document.createElement('div')
    wrap.className = 'code-read'
    const lines = document.createElement('div')
    lines.className = 'code-lines'
    const gut = document.createElement('div')
    gut.className = 'code-gut'
    wrap.append(lines, gut)
    this.root.insertBefore(wrap, this.cap)
    return { wrap, lines, gut, key: '', r0: 0, r1: 0 }
  }
}
