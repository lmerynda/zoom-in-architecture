import { BitmapFont, BitmapText, BlurFilter, Container, Graphics, NineSliceSprite, Rectangle, Sprite, Texture, type Application } from 'pixi.js'
import type { Camera, Frame } from './camera'
import { pastLegible, PIN_PX, placePins, trimEnd, type Pin } from './subject'
import { EdgeRouter } from './edges'
import { CODE_W, codeBox, type CodeSlot } from './code'
import { drawGlyph, formOf, glyphOf, GLYPHS, type Form, type Glyph } from './icons'
import { heatColor, type Lens } from './lens'
import { CARD_W, HEADER, openScale, PAD, rankLine, type World } from './layout'
import { aggregateEdges, arrowLabel, kindName, type EvidenceJson, type ShownEdge, type Tree } from './model'
import { leafDossier, leafIsPlace, restsAtLeaf } from './leaf'
import { revealed } from './overlay'

const FONT = 'ui'
/** Metadata (kinds, counts, ranks, lens values) in a programming face, as on a drawing's title block. */
const MONO = 'mono'
const FONT_PX = 32
/**
 * A container opens, and its children get labels, between these on-screen child widths: a child
 * narrower than OPEN_A could not carry its name, so until then the container stays a closed card.
 */
export const OPEN_A = 105
export const OPEN_B = 165
/** Below this on-screen width a card is a plain coloured pip. */
const PIP = 30
const DESC_WRAP = 500
/** Screen insets the HUD covers; sticky labels and edge chips stay inside them. */
// Below the top bar, so sticky titles and chips never sit under it; the bar wraps on a phone, and
// the page sets `top` from its measured height (setSafeTop).
const SAFE = { top: 60, left: 12, right: 12, bottom: 14 }
/** The top bar's height on screen, plus a margin: where sticky titles and chips may start. */
export function setSafeTop(barHeight: number) { SAFE.top = Math.round(barHeight) + 8 }
export const safeTop = () => SAFE.top
/**
 * The palette, one system with the page's CSS variables: a deep-ocean canvas, slate surfaces and
 * ice-white text. Element colours survive only as a hint in a card's title block and icon; strong
 * colour is kept for what is being investigated (the focus's arrows, a lens, a problem).
 */
export const CANVAS = 0x0d2130
const SURFACE = 0x193747
/** A file's sheet: a lighter slate than the surfaces around it. */
const PAPER = 0x24495c
const ICE = 0xe7f6f8
const MUTED = 0xaac4d0
const BG = CANVAS
const EDGE = 0x86a6b8
const OUT = 0xfbbf24
const IN = 0x22d3ee
/** A call at runtime (HTTP, a store, a queue), as opposed to a use in code. */
const RUNTIME = 0xc4b5fd
/** A problem's line (problems.ts): a warning red halo under it, unlike any arrow kind. */
const WARN = 0xf43f5e
/** An arrow new since the upload before, under the Changed lens. */
const FRESH = 0x4ade80
const FLASH_MS = 3200
/** Past this many files on screen, arrows wait for a card in focus. */
const RESTING_FILES = 12
/** Icon size and the gap after it, in multiples of the title's font size. */
const ICON = 1.05
const ICON_GAP = 0.4
/** The smallest the kind and technology line may get before it is cut short instead. */
const SUB_MIN = 10
/** No line under a title is drawn smaller than this, in px: smaller is not read, only seen as noise. */
const MIN_TEXT = 9
/** How far a long title may shrink below its level's size before it is cut or wrapped: siblings' names read near one size. */
const TITLE_SHRINK = 0.85
/** ...but never below this, in px: a whole name smaller than this is not read. */
const TITLE_MIN = 9
/** How much lower, as a share of a file card's height, its code starts under a two-line title. */
const LONG_TITLE = 0.12
/**
 * Type has a life of its own: a title grows with its card only up to its level's ceiling, so a
 * larger card is more room, not a larger word. Applications speak loudest, then stores, people and
 * systems outside, then components and files.
 */
const LEVEL: Record<Form, number> = { app: 21, browser: 21, mobile: 21, queue: 18, store: 18, person: 18, external: 18, component: 17, file: 17, type: 15 }
/** The place you are in, and the ancestor framed around it, in px. */
const PLACE_PX = 26
const FRAME_PX = 14
const DESC_PX = 14.5
/** A wrap width in font px spanning `inner` screen px of text at size px: up to twice a description's, on 8 px steps so it holds still. */
const restWrap = (inner: number, px: number) => Math.max(DESC_WRAP, Math.floor(Math.min((inner * FONT_PX) / px, DESC_WRAP * 2) / 8) * 8)
const META_PX = 12.5
/** Below this a whole title is not read: a card that small keeps a short landmark label at this size instead. */
const LEGIBLE = 11
/**
 * A closed container draws its children as faint regions where they stand, between these
 * on-screen child widths; past them its description has given way, and opening it turns the
 * regions into the children themselves.
 */
const MINI_A = 12
const MINI_B = 40
/** Selecting quiets what is not in play over this long, in ms. */
const QUIET_MS = 140
/** A container's interior expands over about 3 of these, in ms. */
const REVEAL_TAU = 95
/** How strongly the rest of the map's routes draw under a relation past legibility (drawSubject). */
const RECEDE = 0.3
/** The ring round a relation's end too small to outline, in px. */
const RING = 7
/** A followed arrow's one pulse, in ms. */
const PULSE_MS = 520
const REDUCED = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const still = () => !!REDUCED?.matches
/** The frame drawn around the workspace at depth: insets from the screen edges, outer ancestor then the place. */
const FRAME_INSET = [4, 12]
/** How far below the bar's safe line each frame's top runs. */
const FRAME_TOP = [4, 32]

/**
 * A title's size: its level's size (`level`, the same for siblings), shrunk to fit `room` for a
 * title `em` wide, down to TITLE_SHRINK of the level or TITLE_MIN px, whichever is larger. A name
 * is cut only when shrinking that far would not save it: a whole name beats a uniform size.
 */
export function titlePx(level: number, room: number, em: number): number {
  return Math.min(level, Math.max(room / em, Math.min(level, Math.max(TITLE_MIN, level * TITLE_SHRINK))))
}

const PALETTE: Record<string, number> = {
  primary: 0x3b82f6, blue: 0x3b82f6, secondary: 0x0ea5e9, sky: 0x0ea5e9, muted: 0x64748b,
  slate: 0x64748b, gray: 0x6b7280, indigo: 0x6366f1, green: 0x22c55e, amber: 0xf59e0b, red: 0xef4444,
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function mix(a: number, b: number, t: number) {
  const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t
  const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t
  const bl = (a & 255) * (1 - t) + (b & 255) * t
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl)
}

interface NodeView {
  pip?: Sprite
  shadow?: NineSliceSprite
  fill?: NineSliceSprite
  border?: NineSliceSprite
  glow?: NineSliceSprite
  header?: NineSliceSprite
  headerSq?: Sprite
  title?: BitmapText
  /** The title on two lines, for a name that would otherwise be cut. */
  title2?: BitmapText
  sub?: BitmapText
  desc?: BitmapText
  dossier?: BitmapText
  /** A person's round token, its ring, and the region a child is drawn as inside its closed parent. */
  disc?: Sprite
  discRing?: Sprite
  mini?: NineSliceSprite
  miniShape?: Sprite
  /** The landmark label's width per px, for the label it was measured for. */
  landEm?: number
  landFull?: string
  metric?: BitmapText
  /** The card's rank in the Coupling layout, in its corner. */
  rank?: BitmapText
  /** An open container's kind, count and rank, right of its header title. */
  meta?: BitmapText
  icon?: Sprite
  /** Under a lens, the heat as a stripe down the card's left edge. */
  stripe?: Sprite
  /** Width per px of the full sub line, measured once per text, so cutting it never re-measures. */
  subEm?: number
  /** The full sub line subEm was measured for. */
  subFull?: string
  /** The same for the full title. */
  titleEm?: number
  /** Width per px of the header's kind and counts, for the text it was measured for. */
  metaEm?: number
  metaFull?: string
  /** The two-line title last worked out, and the room it was worked out for. */
  wrap?: { src: string; wrap: number; px: number } | null
  wrapKey?: string
}

interface Chip { bg: NineSliceSprite; text: BitmapText }

export interface FrameStats {
  nodes: number
  texts: number
  edges: number
  chips: number
  /** Arrows drawn green as new since the upload before (the Changed lens). */
  fresh: number
  /** Cards on screen that do not just surround it: 0 means the reader is looking at empty space. */
  inView: number
  cpuMs: number
}

/** Edge colour classes, drawn as separate strokes. */
/** Edge stroke classes, drawn as separate strokes: code uses by weight, the focus's out and in, runtime calls. */
const enum Kind { Thin, Mid, Thick, Out, In, Runtime, Step, Aside }
/** A selected request's step-to-step line: the colour of the panel's "The request, in order". */
const STEP = 0x6ee7b7

export class Renderer {
  readonly stage = new Container()
  readonly router: EdgeRouter
  /** The focus outlines, drawn above cards. */
  private fxG = new Graphics()
  private cardLayers: Container[] = []
  /** Per level, above its cards: the drawn parts of shapes (a store's layers, a file's fold, labelled edges). */
  private decor: Graphics[] = []
  private textLayers: Container[] = []
  /** What each card is drawn as (icons.ts). */
  private forms: Form[]
  /** The colour each drawn card leaves behind it: its children's background, a labelled edge's plate. */
  private inner: Int32Array
  /** Where each closed card's name and kind end on screen this frame: its children's regions start below. */
  private textBottom: Float32Array
  private minis: number[] = []
  private miniStamp: Int32Array
  /** Each container's interior as shown, easing toward how far it is open. */
  private reveal: Float32Array
  private revealAt: Float64Array
  /** The selection's quieting of everything else, 0 to 1, and when the selection last changed. */
  private quiet = 1
  private selPrev = -1
  private selT0 = -1e9
  /** The arrow pulsing once, with when it started. */
  private pulseOn: { s: number; t: number; t0: number } | null = null
  private edgePrev = ''
  /** The last two containers you are in, framed around the workspace; and where arrows leave the screen. */
  private framed: number[] = []
  private clip = { ...SAFE }
  /** Where the map starts below the bar, and below the place's held tab when its top has gone under it. */
  get clipTop() { return this.clip.top }
  /** Where text held on screen may start: below the bar, or below the frame's titles. */
  private holdTop = SAFE.top
  /** The band the framed containers' tabs take at the screen's top left this frame: another tab held there steps below it. */
  private frameTabs = { right: 0, bottom: 0 }
  /**
   * Over the whole map: the strip the frames' tabs stand in while held at the top, the frames' lines
   * and tabs, then their names. Cards scroll under the strip, so a held tab never covers one.
   */
  private stripG = new Graphics()
  private heldG = new Graphics()
  private heldTexts = new Container()
  /** This frame's strip: across the outermost frame held at the top, from its top line to below the held tabs (bottom). */
  private strip: { x: number; y: number; w: number; bottom: number } | null = null
  private edgeG = new Graphics()
  private hotEdgeG = new Graphics()
  /** A relation past legibility, drawn above every other route (drawSubject). */
  private subjectG = new Graphics()
  private chipLayer = new Container()
  private views: (NodeView | undefined)[]
  private shown: number[] = []
  /** Lens values drawn this frame, in screen px, so edge labels keep off them. */
  private badges: number[][] = []
  private stamp: Int32Array
  private frameNo = 0
  private openMemo: Float32Array
  private openStamp: Int32Array
  private repMemo: Int32Array
  private repStamp: Int32Array
  /** Frame stamp for nodes tied to the focus: endpoints of its edges and their ancestors. */
  private related: Int32Array
  private endpoint: Int32Array
  /** For endpoints: 1 receives from the focus, 2 sends to it, 3 both. */
  private endKind: Uint8Array
  private colors: Int32Array
  /** What each element is, as an icon; people get rounder cards, and external systems outlined ones. */
  private glyphs: (Glyph | null)[]
  private icons = new Map<Glyph, Texture>()
  private pill!: Texture
  private pillRing!: Texture
  private chips: Chip[] = []
  private labels: Chip[] = []
  private tags: Chip[] = []
  private round!: Texture
  private ring!: Texture
  private soft!: Texture
  /** Squarer corners for structure, as on a drawing: a fill, a 2 px boundary and a 1 px outline. */
  private sq!: Texture
  private sqRing!: Texture
  private sqLine!: Texture
  private disc!: Texture
  private discRing!: Texture
  /** A store's silhouette, for a store too small to draw its layers. */
  private cyl!: Texture
  /** Animation clock in ms, from the app's (possibly manual) clock. */
  time = 0
  /** Secondary target, like an MMO's target-of-target: a neighbour of the selection being inspected. */
  target = -1
  /** Cards changed by a live model update glow for a while: green added, light blue changed. */
  flash = new Map<number, { color: number; t0: number }>()
  /** Active lens, or null for the structure view. */
  lens: Lens | null = null
  /** Coupling layout: each node's importance and its rank among its siblings, shown on its card. */
  ranking: { weight: Float64Array; rank: Int32Array; partners: Int32Array } | null = null
  /** A card's surface in words ("67 endpoints · 4 scheduled jobs"), set by the page once it knows the map's endpoints. */
  surface: ((i: number) => string) | null = null
  hover = -1
  /** This frame's breadcrumb: the containers that fill the view, outermost first. */
  private here: number[] = []
  /** Clicked element: its relations stay highlighted and everything unrelated dims. */
  selected = -1
  /**
   * The leaf the reader rests on (leaf.ts): the deepest place they are in, with nothing inside and no
   * file. It plays the selection's part on the map: its arrows drawn and its neighbours marked, the rest receding.
   */
  restLeaf = 0
  /** This frame's focus, whose arrows are drawn and ends marked: the selection, else the hovered card, else the leaf rested on. */
  private focus = 0
  /** The card whose play dims the rest this frame: the selection, else the leaf rested on while it is the focus; 0 for none. */
  private lead = 0
  /** HUD panels anchored to the bottom edge, as screen rects x, y, w, h. */
  hud: number[][] = []
  pointer: [number, number] | null = null
  /** File cards big enough to show their source this frame; the page draws the code over them. */
  codeSlots: CodeSlot[] = []

  constructor(private app: Application, private tree: Tree, private world: World, private cam: Camera) {
    const n = tree.size
    this.router = new EdgeRouter(tree, world)
    this.views = new Array(n)
    this.stamp = new Int32Array(n)
    this.openMemo = new Float32Array(n)
    this.openStamp = new Int32Array(n).fill(-1)
    this.repMemo = new Int32Array(n)
    this.repStamp = new Int32Array(n).fill(-1)
    this.related = new Int32Array(n).fill(-1)
    this.endpoint = new Int32Array(n).fill(-1)
    this.endKind = new Uint8Array(n)
    this.colors = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      const own = tree.els[i].color
      this.colors[i] = own in PALETTE ? PALETTE[own] : PALETTE.primary
    }
    this.glyphs = tree.els.map((e, i) => (i ? glyphOf(e) : null))
    this.forms = tree.els.map((e, i) => formOf(e, this.glyphs[i], tree.children[i].length > 0))
    this.inner = new Int32Array(n).fill(CANVAS)
    this.textBottom = new Float32Array(n)
    this.miniStamp = new Int32Array(n).fill(-1)
    this.reveal = new Float32Array(n)
    this.revealAt = new Float64Array(n).fill(-1e9)
    this.makeTextures()
    for (let d = 0; d <= tree.maxDepth; d++) {
      const c = new Container(), g = new Graphics()
      this.cardLayers.push(c); this.decor.push(g)
      this.stage.addChild(c, g)
    }
    this.stage.addChild(this.edgeG, this.hotEdgeG, this.overlay, this.subjectG, this.fxG, this.chipLayer)
    for (let d = 0; d <= tree.maxDepth; d++) { const c = new Container(); this.textLayers.push(c); this.stage.addChild(c) }
    this.stage.addChild(this.stripG, this.heldG, this.heldTexts)
  }

  static installFont() {
    BitmapFont.install({
      name: FONT,
      style: { fontFamily: 'Segoe UI, Inter, system-ui, sans-serif', fontSize: 48, fill: '#ffffff', fontWeight: '600' },
      chars: [['a', 'z'], ['A', 'Z'], ['0', '9'], ' .,:;!?-_/\\()[]{}&+#@\'"…·→←↑↓×|<>=*%$~`^◆●▲▼◀▶'],
      resolution: 1,
      padding: 6,
    })
    // No downloaded face: the system's programming font, Cascadia or Consolas on Windows.
    BitmapFont.install({
      name: MONO,
      style: { fontFamily: 'Cascadia Mono, Consolas, ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 48, fill: '#ffffff', fontWeight: '600' },
      chars: [['a', 'z'], ['A', 'Z'], ['0', '9'], ' .,:;!?-_/\\()[]{}&+#@\'"…·→←↑↓×|<>=*%$~`^'],
      resolution: 1,
      padding: 6,
    })
  }

  private makeTextures() {
    const r = this.app.renderer
    const frame = new Rectangle(0, 0, 64, 64)
    this.round = r.generateTexture({ target: new Graphics().roundRect(0, 0, 64, 64, 12).fill(0xffffff), frame, resolution: 2, antialias: true })
    this.ring = r.generateTexture({ target: new Graphics().roundRect(1, 1, 62, 62, 11).stroke({ width: 2, color: 0xffffff }), frame, resolution: 2, antialias: true })
    this.pill = r.generateTexture({ target: new Graphics().roundRect(0, 0, 64, 64, 28).fill(0xffffff), frame, resolution: 2, antialias: true })
    this.pillRing = r.generateTexture({ target: new Graphics().roundRect(1, 1, 62, 62, 27).stroke({ width: 2, color: 0xffffff }), frame, resolution: 2, antialias: true })
    this.sq = r.generateTexture({ target: new Graphics().roundRect(0, 0, 64, 64, 6).fill(0xffffff), frame, resolution: 2, antialias: true })
    this.sqRing = r.generateTexture({ target: new Graphics().roundRect(1, 1, 62, 62, 5).stroke({ width: 2, color: 0xffffff }), frame, resolution: 2, antialias: true })
    this.sqLine = r.generateTexture({ target: new Graphics().roundRect(0.5, 0.5, 63, 63, 6).stroke({ width: 1, color: 0xffffff }), frame, resolution: 2, antialias: true })
    this.disc = r.generateTexture({ target: new Graphics().circle(32, 32, 32).fill(0xffffff), frame, resolution: 2, antialias: true })
    this.discRing = r.generateTexture({ target: new Graphics().circle(32, 32, 30.5).stroke({ width: 3, color: 0xffffff }), frame, resolution: 2, antialias: true })
    this.cyl = r.generateTexture({ target: new Graphics().rect(4, 12, 56, 42).fill(0xffffff).ellipse(32, 12, 28, 10).fill(0xffffff).ellipse(32, 54, 28, 10).fill(0xffffff), frame, resolution: 2, antialias: true })
    for (const t of [this.pill, this.pillRing]) CORNER.set(t, 28)
    for (const t of [this.round, this.ring]) CORNER.set(t, 14)
    for (const name of GLYPHS) this.icons.set(name, r.generateTexture({ target: drawGlyph(name), frame, resolution: 2, antialias: true }))
    // Soft blob for shadows and glows: a rounded rect blurred inside a padded frame.
    const blob = new Container()
    const g = new Graphics().roundRect(16, 16, 64, 64, 14).fill(0xffffff)
    g.filters = [new BlurFilter({ strength: 8, quality: 4 })]
    blob.addChild(g)
    this.soft = r.generateTexture({ target: blob, frame: new Rectangle(0, 0, 96, 96), resolution: 1, antialias: true })
  }

  private nine(tex: Texture, layer: Container, edge = 14) {
    const s = new NineSliceSprite({ texture: tex, leftWidth: edge, topHeight: edge, rightWidth: edge, bottomHeight: edge })
    layer.addChild(s)
    return s
  }

  private text(s: string, layer: Container, wrap = 0, font = FONT) {
    const t = new BitmapText({
      text: s,
      style: { fontFamily: font, fontSize: FONT_PX, fill: 0xffffff, wordWrap: wrap > 0, wordWrapWidth: wrap || 100, lineHeight: FONT_PX * 1.25, align: 'left' },
    })
    // Created hidden: a label made for a card too small to show it must not appear at (0, 0).
    t.visible = false
    layer.addChild(t)
    return t
  }

  /** How far container i's children have opened (0..1), from the on-screen size of a child card. */
  open(i: number): number {
    if (i === 0) return 1
    if (this.openStamp[i] === this.frameNo) return this.openMemo[i]
    const v = this.tree.children[i].length ? smooth(OPEN_A, OPEN_B, CARD_W * openScale(this.world, i) * this.cam.z * this.holdOf(i)) : 0
    this.openMemo[i] = v
    this.openStamp[i] = this.frameNo
    return v
  }


  private screenRect(i: number): [number, number, number, number] {
    const r = this.world.rect, z = this.cam.z
    return [(r[i * 4] - this.cam.x) * z + this.cam.w / 2, (r[i * 4 + 1] - this.cam.y) * z + this.cam.h / 2, r[i * 4 + 2] * z, r[i * 4 + 3] * z]
  }

  private onScreen(i: number, margin = 0) {
    const [x, y, w, h] = this.screenRect(i)
    return x + w > -margin && y + h > -margin && x < this.cam.w + margin && y < this.cam.h + margin
  }

  /**
   * The node whose card an edge from i ends at: the deepest ancestor whose parent is well open
   * (any drawn ancestor, along the focus). An end that is off screen collapses to its largest
   * off-screen ancestor, so edges leave the screen toward something nameable.
   */
  rep(i: number): number {
    if (this.repStamp[i] === this.frameNo) return this.repMemo[i]
    const chain: number[] = []
    for (let a = i; a > 0; a = this.tree.parent[a]) chain.push(a)
    // Edges end at a card once its parent is well open, so a level that is only starting to open
    // keeps its rolled-up arrows. The card in focus, and the cards holding it, take their own
    // edges as soon as they are drawn: selecting or hovering a small card shows its links.
    // The level you are in (the breadcrumb's cards, which fill the view) shows its children's
    // edges as soon as they are drawn too: there, a crowded level is what you came to read.
    // So do the siblings of the focus and of every card holding it: what the details panel lists
    // as used by or using the focus is a drawn card, so it is never dimmed or left without an arrow.
    const focus = this.focus
    let cur = 0
    for (let k = chain.length - 1; k >= 0; k--) {
      const node = chain[k], parent = this.tree.parent[node]
      const o = this.open(parent)
      const onFocus = (focus > 0 && (parent === 0 || node === focus || this.tree.isAncestor(parent, focus))) || this.here.includes(parent)
      if (o <= 0 || (o < 0.5 && !onFocus)) break
      cur = node
      if (!this.onScreen(node)) break
    }
    this.repMemo[i] = cur
    this.repStamp[i] = this.frameNo
    return cur
  }

  /** Deepest drawn node under a screen point: a card on screen with its name is one you can click. */
  pick(sx: number, sy: number): number {
    // The held tabs' strip covers the cards under it: a point there is the place's own empty room.
    const s = this.strip
    if (s && sy >= s.y && sy < s.bottom && sx >= s.x && sx <= s.x + s.w) return this.framed[this.framed.length - 1]
    let cur = 0
    for (;;) {
      if (this.open(cur) <= 0) return cur
      let next = -1
      for (const c of this.tree.children[cur]) {
        const [x, y, w, h] = this.screenRect(c)
        if (sx >= x && sy >= y && sx <= x + w && sy <= y + h) { next = c; break }
      }
      if (next < 0) return cur
      cur = next
    }
  }

  /**
   * The card the pointer is about: a file or a closed card under it, or an open container only by
   * its header. The pointer always rests somewhere, so the background of an open container is
   * space between cards, not a reason to light up every edge crossing it.
   */
  hoverAt(sx: number, sy: number): number {
    const i = this.pick(sx, sy)
    if (i <= 0 || !this.tree.children[i].length || this.open(i) <= 0) return i
    const [, y, , h] = this.screenRect(i)
    return sy <= y + Math.max(HEADER * h, 28) ? i : -1
  }

  /** Titles from the root down to the deepest labelled node at the screen centre. */
  /**
   * Where the reader is: the chain of cards under the screen centre that fill most of the screen.
   * A small card that happens to sit under the centre is something you look at, not a place you
   * are in, so the chain stops above it.
   */
  breadcrumb(): number[] {
    if (this.wholeZ > 0 && this.cam.z <= this.wholeZ * 1.12) return []
    const chain: number[] = []
    for (let cur = this.pick(this.cam.w / 2, this.cam.h / 2); cur > 0; cur = this.tree.parent[cur]) chain.unshift(cur)
    // A leaf with nothing further to show is a place sooner: the wheel rests on it at LEAF_FILL of the frame.
    const k = chain.findIndex(i => { const [, , w, h] = this.screenRect(i), W = this.cam.w, H = this.cam.h; return restsAtLeaf(this.tree, i) ? !leafIsPlace(w, h, W, H) : w < W * 0.55 && h < H * 0.55 })
    return k < 0 ? chain : chain.slice(0, k)
  }

  /** Whether node n is the focus, inside it, or contains it. */
  private touches(focus: number, n: number) {
    return focus > 0 && (n === focus || this.tree.isAncestor(focus, n) || this.tree.isAncestor(n, focus))
  }

  frame(now = performance.now()): FrameStats {
    const t0 = performance.now()
    this.time = now
    this.frameNo++
    this.easeHold()
    const st: FrameStats = { nodes: 0, texts: 0, edges: 0, chips: 0, fresh: 0, inView: 0, cpuMs: 0 }
    this.hover = this.pointer ? this.hoverAt(this.pointer[0], this.pointer[1]) : -1
    this.here = this.breadcrumb()
    const tail = this.here[this.here.length - 1] ?? 0
    this.restLeaf = restsAtLeaf(this.tree, tail) ? tail : 0
    // Hovering the rested leaf, or the frames round it, keeps it the focus; hovering another card shows that card's.
    const r = this.restLeaf, hov = this.hover > 0 && this.hover !== r && !this.tree.isAncestor(this.hover, r) ? this.hover : -1
    this.focus = this.selected > 0 ? this.selected : hov > 0 ? hov : r || this.hover
    this.lead = this.selected > 0 ? this.selected : this.focus === r ? r : 0
    if (this.lead !== this.selPrev) { this.selPrev = this.lead; this.selT0 = now }
    this.quiet = still() ? 1 : smooth(0, QUIET_MS, now - this.selT0)
    const ek = this.edge ? `${this.edge.s}>${this.edge.t}` : ''
    if (ek !== this.edgePrev) { this.edgePrev = ek; if (this.edge) this.pulse(this.edge.s, this.edge.t) }
    this.frameWorkspace()
    for (const g of this.decor) g.clear()
    this.heldG.clear()
    this.stripG.clear()
    const focus = this.focus
    const inFocus = focus > 0 ? (i: number) => i === focus || this.tree.isAncestor(focus, i) : undefined
    const edges = aggregateEdges(this.tree, i => this.rep(i), inFocus)
    const mark = (n: number) => { for (let a = n; a > 0 && this.related[a] !== this.frameNo; a = this.tree.parent[a]) this.related[a] = this.frameNo }
    if (this.target > 0) mark(this.target)
    if (focus > 0) {
      mark(focus)
      for (const e of edges) {
        if (!e.out && !e.in) continue
        // The far end is whichever side does not hold the focus: it receives what leaves the focus
        // (1) and sends what enters it (2).
        const far = this.touches(focus, e.s) ? e.t : e.s
        const k = (e.out ? 1 : 0) | (e.in ? 2 : 0)
        if (this.endpoint[far] !== this.frameNo) { this.endpoint[far] = this.frameNo; this.endKind[far] = 0 }
        this.endKind[far] |= k
        mark(e.s); mark(e.t)
      }
    }
    this.fxG.clear()
    this.codeSlots = []
    const prev = this.shown
    this.shown = []
    this.badges = []
    const prevMinis = this.minis
    this.minis = []
    this.visit(0, 1, 1, st)
    for (const i of prev) if (this.stamp[i] !== this.frameNo) this.hide(i)
    for (const i of prevMinis) if (this.miniStamp[i] !== this.frameNo) { const v = this.views[i]; if (v?.mini) v.mini.visible = false; if (v?.miniShape) v.miniShape.visible = false }
    const s = this.strip
    if (s && s.bottom > s.y) {
      this.stripG.rect(s.x, s.y, s.w, s.bottom - s.y).fill({ color: this.inner[this.framed[this.framed.length - 1]] })
      // A card's line of text that starts under the strip goes with what it covers, not cut in half at its foot.
      for (const i of this.shown) {
        const v = this.views[i]
        if (!v || this.framed.includes(i)) continue
        for (const o of [v.title, v.title2, v.sub, v.desc, v.meta, v.icon]) if (o?.visible && o.y < s.bottom && o.y + o.height > s.y && o.x < s.x + s.w) o.visible = false
      }
    }
    // A relation framed whole past legibility is the view's subject: the rest of the map recedes under it.
    const subj = this.subjectNow(edges)
    const recede = subj?.past ? RECEDE : 1
    this.edgeG.alpha = this.hotEdgeG.alpha = this.overlay.alpha = recede
    this.drawEdges(edges, focus, st)
    if (recede < 1) for (const l of this.labels) { l.bg.alpha *= recede; l.text.alpha *= recede }
    this.drawOutlines()
    this.drawSubject(subj)
    st.cpuMs = performance.now() - t0
    return st
  }

  /** Sends one directional pulse along the arrow between cards s and t, as it is followed. */
  pulse(s: number, t: number) {
    this.pulseOn = still() ? null : { s, t, t0: this.time }
  }

  /**
   * At depth the last two containers you are in are drawn as thin labelled boundaries held inside
   * the screen, their titles in view; arrows leaving the workspace leave through that frame.
   */
  private frameWorkspace() {
    this.framed = this.here.filter(i => this.tree.children[i].length > 0).slice(-2)
    this.clip = { ...SAFE }
    this.holdTop = SAFE.top
    this.frameTabs = { right: 0, bottom: 0 }
    this.strip = null
    const k0 = this.framed.length === 2 ? 0 : 1
    this.framed.forEach((i, k) => {
      const lv = k + k0, [x, y, w, h] = this.screenRect(i), ins = FRAME_INSET[lv], top = SAFE.top + FRAME_TOP[lv]
      if (y < top && !this.strip) { const [fx, fy, fw] = this.frameRect(i, x, y, w, h); this.strip = { x: fx + 1, y: fy + 1, w: fw - 2, bottom: 0 } }
      // Only the place you are in moves where arrows leave; the outer frame is context.
      if (lv !== 1) return
      if (x < ins) this.clip.left = ins
      if (x + w > this.cam.w - ins) this.clip.right = ins
      if (y + h > this.cam.h - ins) this.clip.bottom = ins
      if (y < top) { this.clip.top = top; this.holdTop = top + PLACE_PX * 0.9 }
    })
  }

  /** The rect a framed container's boundary is drawn at: its own, held inside the screen. */
  private frameRect(i: number, x: number, y: number, w: number, h: number): [number, number, number, number, number] {
    const k = this.framed.indexOf(i)
    if (k < 0) return [x, y, w, h, -1]
    const lv = k + (this.framed.length === 2 ? 0 : 1), ins = FRAME_INSET[lv], top = SAFE.top + FRAME_TOP[lv]
    const x0 = Math.max(x, ins), y0 = Math.max(y, top), x1 = Math.min(x + w, this.cam.w - ins), y1 = Math.min(y + h, this.cam.h - ins)
    return [x0, y0, x1 - x0, y1 - y0, lv]
  }

  private hide(i: number) {
    const v = this.views[i]
    if (!v) return
    for (const o of [v.pip, v.shadow, v.fill, v.border, v.glow, v.header, v.headerSq, v.title, v.title2, v.sub, v.desc, v.dossier, v.metric, v.rank, v.meta, v.icon, v.stripe, v.disc, v.discRing]) if (o) o.visible = false
  }

  /** How open container i looks: its open share eased over REVEAL_TAU, so a fast zoom still sees the interior expand. */
  private shownOpen(i: number, t: number): number {
    const dt = this.time - this.revealAt[i]
    this.revealAt[i] = this.time
    // Not drawn a moment ago (or motion cut): it is where it is, with nothing stale to play.
    if (still() || dt > 250 || dt < 0) return (this.reveal[i] = t)
    return (this.reveal[i] += (t - this.reveal[i]) * (1 - Math.exp(-dt / REVEAL_TAU)))
  }

  /**
   * A closed container's children as faint regions at the places they will open to, shaped by what
   * they are: yesterday's thumbnail, today's workspace. Not cards: no names, nothing to click.
   */
  private drawMinis(i: number, alpha: number, fade: number) {
    const behind = this.inner[i]
    for (const c of this.tree.children[i]) {
      const [x, yc, w, hc] = this.screenRect(c)
      let y = yc, h = hc
      if (w < 2 || x + w < 0 || y + h < 0 || x > this.cam.w || y > this.cam.h) continue
      // Under the card's name and kind: the regions start below its text.
      const y0 = Math.max(y, this.textBottom[i] + 3)
      if (y + h - y0 < h * 0.6) continue
      h = y + h - y0; y = y0
      this.miniStamp[c] = this.frameNo
      this.minis.push(c)
      const v = (this.views[c] ??= {}), form = this.forms[c], layer = this.cardLayers[this.tree.depth[c]]
      const tint = mix(mix(this.colors[c], MUTED, 0.5), behind, 0.55)
      const a = alpha * fade
      if (form === 'person' || form === 'store') {
        const s = (v.miniShape ??= (() => { const sp = new Sprite(Texture.WHITE); layer.addChild(sp); return sp })())
        const tex = form === 'person' ? this.disc : this.cyl
        if (s.texture !== tex) s.texture = tex
        const side = Math.min(w, h) * (form === 'person' ? 0.7 : 0.9)
        s.visible = true
        s.position.set(x + (w - side) / 2, y + (h - side) / 2)
        s.width = s.height = side
        s.tint = tint
        s.alpha = a * 0.9
        continue
      }
      const m = (v.mini ??= this.nine(this.sqLine, layer, 8))
      const outline = form === 'component' || form === 'external'
      const tex = outline ? this.sqLine : this.sq
      if (m.texture !== tex) m.texture = tex
      m.visible = true
      m.position.set(x, y)
      m.width = w; m.height = h
      m.tint = outline ? mix(tint, ICE, 0.25) : tint
      m.alpha = a * (outline ? 0.8 : 0.7)
    }
  }

  private visit(i: number, alpha: number, labelAlpha: number, st: FrameStats) {
    const [x, y, w, h] = this.screenRect(i)
    if (w < 1.5 || x + w < 0 || y + h < 0 || x > this.cam.w || y > this.cam.h) return
    const kids = this.tree.children[i]
    const open = this.open(i)
    const t = i > 0 && kids.length ? this.shownOpen(i, open) : 1
    if (i > 0) {
      this.stamp[i] = this.frameNo
      this.shown.push(i)
      this.hide(i)
      const v = this.views[i]
      if (v?.mini) v.mini.visible = false
      if (v?.miniShape) v.miniShape.visible = false
      // A frame's name was raised over the map while held (drawOpen); framed no longer, it goes back to its depth.
      if (v?.title?.parent === this.heldTexts && !this.framed.includes(i)) for (const o of [v.title, v.meta, v.icon]) if (o) this.textLayers[this.tree.depth[i]].addChild(o)
      this.drawCard(i, x, y, w, h, alpha, labelAlpha, st)
    }
    if (!kids.length) return
    // Children appear as the container starts to open, faint at first; they brighten and gain
    // labels as it opens, so detail grows in place instead of popping. Before that the container
    // is a closed card with a readable name and its children's regions where they will stand. The
    // reveal runs as a wave outward from the zoom focus, eased in time so it reads as the interior
    // expanding however fast the wheel went.
    const childW = CARD_W * openScale(this.world, i) * this.cam.z
    if (childW < 1.5) return
    if (i > 0 && open <= 0) {
      if (w >= PIP) this.drawMinis(i, alpha * (this.dimmed(i) ? 1 - 0.68 * this.quiet : 1), smooth(MINI_A, MINI_B, childW) * 0.6)
      return
    }
    const diag = Math.hypot(this.cam.w, this.cam.h)
    for (const c of kids) {
      let r = t
      if (i > 0 && t > 0 && t < 1) {
        const [cx, cy, cw, ch] = this.screenRect(c)
        const d = Math.hypot(cx + cw / 2 - this.cam.focusX, cy + ch / 2 - this.cam.focusY) / diag
        r = Math.min(1, Math.max(0, t * 1.8 - d * 0.8))
      }
      // Names come first: a drawn child carries its name at full strength from the start (its box
      // fades in), so an opening container shows names or nothing, never ghosts or blank boxes.
      this.visit(c, alpha * (i === 0 ? 1 : 0.35 + 0.65 * r), 1, st)
    }
  }

  private drawCard(i: number, x: number, y: number, w: number, h: number, alpha: number, labelAlpha: number, st: FrameStats) {
    st.nodes++
    // A card covering most of the screen is around the reader, not something in view, even with
    // an edge of it showing; what is in view is anything smaller.
    const covered = (Math.min(x + w, this.cam.w) - Math.max(x, 0)) * (Math.min(y + h, this.cam.h) - Math.max(y, 0)) / (this.cam.w * this.cam.h)
    if (covered < 0.85) st.inView++
    const d = this.tree.depth[i]
    const v = (this.views[i] ??= {})
    const color = this.colors[i]
    const form = this.forms[i]
    const isContainer = this.tree.children[i].length > 0
    const hot = i === this.hover
    const sel = i === this.selected
    // With a selection, cards unrelated to it fade back (over QUIET_MS); their children decide for
    // themselves. What a selection holds (an endpoint's steps, a folder's files) is part of it.
    const dim = this.dimmed(i) ? 1 - 0.68 * this.quiet : 1
    const ends = this.endpoint[i] === this.frameNo && !sel
    const endColor = this.endKind[i] === 2 ? IN : OUT
    const fl = this.flash.get(i)
    const flashA = fl ? Math.max(0, 1 - (this.time - fl.t0) / FLASH_MS) : 0
    const cards = this.cardLayers[d]
    const g = this.decor[d]
    const behind = this.inner[this.tree.parent[i]]
    const heat = this.lens ? heatColor(this.lens.heat[i]) : -1
    // What marks a card in play, strongest first; otherwise its own quiet edge.
    const mark = sel ? 0xffffff : ends ? endColor : flashA > 0.05 ? fl!.color : hot ? ICE : -1

    if (w < PIP) {
      // Even as a speck a card keeps its silhouette: a dot is a person, a drum a store, a hollow square outside.
      const p = (v.pip ??= (() => { const s = new Sprite(Texture.WHITE); cards.addChild(s); return s })())
      const tex = form === 'person' ? this.disc : form === 'store' ? this.cyl : form === 'external' ? this.sqLine : this.sq
      if (p.texture !== tex) p.texture = tex
      p.visible = true
      const side = form === 'person' ? Math.min(w, h) : 0
      if (side) { p.position.set(x + (w - side) / 2, y + (h - side) / 2); p.width = p.height = side } else { p.position.set(x, y); p.width = w; p.height = h }
      p.tint = mark >= 0 ? mark : heat >= 0 ? mix(heat, BG, isContainer ? 0.35 : 0.15) : mix(mix(color, MUTED, 0.55), BG, isContainer ? 0.45 : 0.3)
      p.alpha = alpha * dim
      this.inner[i] = p.tint
      return
    }

    this.textBottom[i] = -Infinity
    const glyph = this.glyphs[i]
    const opened = isContainer && this.open(i) > 0
    const t = opened ? this.reveal[i] : 0
    if (!v.fill) {
      // Created together so shadow and glow sit under the fill.
      v.shadow = this.nine(this.soft, cards, 30)
      v.glow = this.nine(this.soft, cards, 30)
      v.fill = this.nine(this.sq, cards, 8)
      v.border = this.nine(this.sqRing, cards, 8)
    }
    const shadow = v.shadow!, fill = v.fill, border = v.border!
    const structure = form === 'app' || form === 'browser' || form === 'mobile'
    // The surface each form is made of: structure solid, a component a faint region, a file paper.
    const closedTint = heat >= 0 ? mix(heat, SURFACE, 0.75)
      : form === 'file' || form === 'type' ? mix(color, PAPER, hot || sel ? 0.9 : 0.94)
      : form === 'component' || form === 'person' || form === 'external' ? mix(color, SURFACE, hot || sel ? 0.82 : 0.9)
      : mix(color, SURFACE, hot || sel ? 0.76 : 0.87)
    const closedAlpha = heat >= 0 ? 1 : form === 'component' ? 0.6 : form === 'person' ? 0.45 : form === 'external' ? 0.3 : 1
    // Open, a container is its interior: a step lighter than the level around it, never a colour field.
    const interior = mix(color, mix(CANVAS, SURFACE, Math.min(0.8, 0.3 + 0.16 * (d - 1))), 0.94)
    const fillTint = opened ? mix(closedTint, interior, smooth(0, 1, t)) : closedTint
    this.inner[i] = opened ? interior : closedTint
    const fillTex = form === 'queue' && h >= 56 && !opened ? this.pill : form === 'mobile' && !opened ? this.round : this.sq
    const ring = opened || form === 'store' || form === 'external' ? null
      : form === 'queue' && fillTex === this.pill ? this.pillRing : structure || form === 'queue' ? this.sqRing : this.sqLine
    setNine(fill, fillTex)
    if (ring) setNine(border, ring)

    if (w > 60 && !opened && (structure || form === 'file' || form === 'queue' || form === 'store')) {
      const sp = Math.min(18, w * 0.06)
      shadow.visible = true
      shadow.position.set(x - sp, y - sp * 0.5)
      shadow.width = w + sp * 2; shadow.height = h + sp * 2
      shadow.tint = 0x000000
      shadow.alpha = alpha * dim * 0.45
    }
    const edgeTint = mark >= 0 ? mark : heat >= 0 ? mix(heat, ICE, 0.4) : mix(color, ICE, structure ? 0.62 : 0.5)
    // A card's edge reads at 3:1 against the container it sits in, and comes in faster than the
    // card it bounds as a level opens (it is what tells a card from the box it sits in).
    const edgeA = Math.min(1, alpha * 1.6) * (mark >= 0 || isContainer || structure ? 1 : form === 'external' ? 0.75 : 0.85) * dim
    if (form === 'store' && !opened) this.drawStore(g, x, y, w, h, fillTint, edgeTint, alpha * dim, edgeA)
    else {
      fill.visible = true
      fill.position.set(x, y)
      fill.width = w; fill.height = h
      fill.tint = fillTint
      fill.alpha = alpha * dim * (opened ? 1 : closedAlpha)
    }
    if (ring) {
      border.visible = true
      border.position.set(x, y)
      border.width = w; border.height = h
      border.tint = edgeTint
      border.alpha = edgeA
    }
    if (form === 'external' && !opened) this.drawOpenBoundary(g, x, y, w, h, edgeTint, edgeA)
    if (heat >= 0) {
      // On the text layer: above the card, left of where any text starts.
      const stripe = (v.stripe ??= (() => { const sp = new Sprite(Texture.WHITE); this.textLayers[d].addChild(sp); return sp })())
      const sw = Math.max(4, Math.min(14, w * 0.04)), sh = opened ? Math.max(HEADER * h, 28) : h
      stripe.visible = true
      stripe.position.set(x, y + Math.min(8, sh * 0.15))
      stripe.width = sw; stripe.height = sh - Math.min(16, sh * 0.3)
      stripe.tint = heat
      stripe.alpha = alpha * dim
    }

    // Only a live update glows, for a moment; selection and its ends are outlined (drawOutlines, borders).
    if (flashA > 0.02) {
      const glow = v.glow!
      const sp = Math.min(26, Math.max(10, w * 0.06))
      glow.visible = true
      glow.position.set(x - sp, y - sp)
      glow.width = w + sp * 2; glow.height = h + sp * 2
      glow.tint = fl!.color
      glow.alpha = alpha * 0.85 * flashA
    }

    const texts = this.textLayers[d]
    // A person is a round token: drawn before any text, so even a card too small for a name is one.
    const pad = 0.07 * w
    let disc = 0
    if (form === 'person') {
      disc = Math.min(h - 2 * pad, h * 0.46, w * 0.25)
      const dx = x + pad, dy = y + Math.max(pad * 0.8, (h - disc) * 0.22)
      const s = (v.disc ??= (() => { const sp = new Sprite(this.disc); texts.addChild(sp); return sp })())
      const r = (v.discRing ??= (() => { const sp = new Sprite(this.discRing); texts.addChild(sp); return sp })())
      for (const o of [s, r]) { o.visible = true; o.position.set(dx, dy); o.width = o.height = disc }
      s.tint = heat >= 0 ? mix(heat, SURFACE, 0.4) : mix(color, SURFACE, 0.45)
      r.tint = edgeTint
      s.alpha = alpha * dim
      r.alpha = edgeA
      if (glyph) this.icon(v, glyph, texts, dx + disc * 0.22, dy + disc * 0.2, disc * 0.56, ICE, alpha * dim)
    }

    // A name reads at full strength while its card fades in (alpha starts low as a container
    // opens): the box can arrive gently, the name must be legible from the start.
    const la = Math.max(alpha, 0.9 * labelAlpha * Math.min(1, alpha * 3)) * labelAlpha * (dim < 1 ? 0.55 + 0.45 * dim : 1) * (form === 'external' && mark < 0 ? 0.9 : 1)
    if (la < 0.02 || w < 44) return

    // Lens value badge in the bottom-right corner.
    if (this.lens && w > 90 && (this.lens.raw[i] > 0 || isContainer || !!this.tree.els[i].metadata?.path)) {
      const label = `${compact(this.lens.raw[i])} ${this.lens.raw[i] === 1 ? this.lens.unit.replace(/s$/, '') : this.lens.unit}`
      const badge = (v.metric ??= this.text(label, texts, 0, MONO))
      if (badge.text !== label) badge.text = label
      const bpx = Math.min(h * 0.1, 13)
      badge.scale.set(bpx / FONT_PX)
      // A value wider than its card would be cut ("37 relatio"); it waits until the card has room.
      if (bpx >= MIN_TEXT && badge.width <= w * 0.88) {
        badge.visible = true
        badge.tint = ICE
        // Inside the card and inside the screen: a card running off the edge keeps its value in view.
        let bx = Math.max(x + w * 0.06, Math.min(x + w - w * 0.06 - badge.width, this.cam.w - SAFE.right - badge.width))
        const by = Math.max(y + h * 0.3, Math.min(y + h - h * 0.08 - bpx * 1.25, this.cam.h - SAFE.bottom - bpx * 1.4))
        // Out from under the minimap and the panels, which sit over the map; if that leaves the card, it waits.
        for (const [hx, hy, hw, hh] of this.hud) if (hw && bx < hx + hw && hx < bx + badge.width && by < hy + hh && hy < by + bpx * 1.3) bx = hx - badge.width - 6
        if (bx < x + w * 0.04) badge.visible = false
        // A card larger than the screen on every side has no corner in view to carry its value.
        if (x < 0 && y < 0 && x + w > this.cam.w && y + h > this.cam.h) badge.visible = false
        badge.position.set(bx, by)
        if (badge.visible) this.badges.push([bx, by, badge.width, bpx * 1.3])
        badge.alpha = la
      }
    }

    if (opened) { this.drawOpen(i, v, form, glyph, x, y, w, h, la, edgeTint, edgeA * (0.55 + 0.45 * smooth(0, 1, t)), st); return }

    const inner = w - 2 * pad - (disc ? disc + pad * 0.6 : 0)
    const el = this.tree.els[i]
    const par = this.tree.els[this.tree.parent[i]]?.title ?? '', route = el.metadata?.route
    const rest = el.metadata?.method && route && par.startsWith('/') && route.startsWith(par + '/') ? route.slice(par.length) : ''
    const name = rest ? `${el.metadata!.method} …${rest}` : el.title
    const full = name.length > 60 ? name.slice(0, 59) + '…' : name
    const title = (v.title ??= this.text(full, texts))
    v.titleEm ??= em(title)
    // A person's token is its icon; everyone else's kind sits before its name.
    const lead = glyph && !disc ? ICON + ICON_GAP : 0
    const left = x + pad + (disc ? disc + pad * 0.6 : 0)
    const store = form === 'store' ? storeCap(w, h) * 2 : 0
    const level = Math.min(h * 0.15, LEVEL[form])

    // Too small for its whole name: a short landmark label at a size that is still read, then nothing.
    if (level < LEGIBLE) {
      let lp = Math.min(LEGIBLE, h * 0.3)
      if (lp < MIN_TEXT) return
      const land = landmark(full)
      if (v.landFull !== land) { title.text = land; v.landEm = em(title); v.landFull = land }
      // An end of the relation held open (hold) is what the view is about: its name comes down to
      // the smallest size still read before it is cut to a landmark, never to nothing.
      if (this.holdK > 1 && this.holdEnds.includes(i)) {
        // A hair under the size that fills the room exactly, so it is not lost to rounding.
        const whole = (0.999 * inner) / (v.titleEm + lead)
        lp = Math.min(lp, whole >= MIN_TEXT ? whole : Math.max(MIN_TEXT, (0.999 * inner) / (v.landEm! + lead)))
      }
      const room = inner - lead * lp
      const shown = v.titleEm * lp <= room ? full : v.landEm! * lp <= room ? land : ''
      if (!shown) return
      if (title.text !== shown) title.text = shown
      title.visible = true
      title.tint = ICE
      title.scale.set(lp / FONT_PX)
      const ty = y + store + Math.max(pad * 0.5, (h - store - lp * 1.25) * (disc ? 0.5 : 0.3))
      title.position.set(left + lead * lp, ty)
      title.alpha = la
      if (glyph && !disc) this.icon(v, glyph, texts, left, ty + lp * 0.1, lp * ICON, color, la)
      this.textBottom[i] = ty + lp * 1.3
      st.texts++
      return
    }

    // Laid out by coupling, a card's rank is its first fact: a station number in the corner, near
    // title size, that the title leaves room for.
    let rankRoom = 0, rankBadge: BitmapText | null = null
    const rpx = Math.min(h * 0.15, 22) * 0.78
    if (this.ranking && rpx >= 8) {
      const label = `#${this.ranking.rank[i]}`
      rankBadge = v.rank ??= this.text(label, texts, 0, MONO)
      if (rankBadge.text !== label) rankBadge.text = label
      rankBadge.scale.set(rpx / FONT_PX)
      if (rankBadge.width < inner * 0.3) rankRoom = rankBadge.width + rpx * 1.4
      else rankBadge = null
    }
    const tInner = inner - rankRoom
    const px = titlePx(level, tInner, v.titleEm + lead)
    // A request's step whose name its card cannot hold on one line (a long repository) shows its
    // code a title line lower, so the name has two. Decided by the card's shape alone (its width
    // against its height, both scaling with the zoom), so the code never jumps as the card grows.
    const lower = el.metadata?.path && el.metadata.role === 'step' && (v.titleEm + lead) * 0.15 * h * TITLE_SHRINK > inner ? LONG_TITLE : 0
    const box = () => codeBox(x, y, w, h, lower)
    // Whether the card shows its code at all (a lens, or a type on a small card, shows none): the one
    // rule for the preview, the title's room above it, and giving the title way to it.
    const shows = !!el.metadata?.path && w >= CODE_W && !(this.lens && w < this.cam.w * 0.5) && !(el.metadata?.role === 'type' && w < this.cam.w * 0.5)
    // Reading a file: it fills the screen and its top has scrolled under the top bar, and the
    // breadcrumb names it. A title held on screen there would sit on the code, so the card's text
    // scrolls away with its top.
    if (shows && (box().y < SAFE.top || (y < SAFE.top && w > this.cam.w * 0.6))) {
      this.codeSlots.push({ i, ...box(), alpha: la })
      return
    }
    // A component is a region labelled on its edge: its name sits on its top line, which breaks for it.
    const onEdge = form === 'component' && y - px * 0.7 >= this.holdTop
    // A name of several words that would be cut takes two lines, larger, when the card has room.
    let tpx = px, two: BitmapText | null = null
    // Sticky: when the card is bigger than the screen, its text block stays in view; the title then
    // has only the card's width right of where it is held.
    const bx = Math.max(left, Math.min(SAFE.left + 8, x + w - pad - inner * 0.5))
    const room = Math.min(tInner, x + w - pad - rankRoom - bx)
    const top0 = y + store + (onEdge ? 0 : pad * 0.8)
    if (!onEdge && (v.titleEm + lead) * px > room + 1 && h > level * 5) {
      const previewTop = shows ? box().y : Infinity
      const top = Math.min(level, (1.8 * (room - lead * level)) / v.titleEm, (previewTop - top0 - 2) / 2.55)
      // Where the title is held (sticky, under the bar) decides how much room the preview leaves it.
      const held = (want: number) => Math.max(top0, Math.min(this.holdTop + 8, y + h - pad - want * 6))
      // Held under the bar the title moves against the code with every pixel of a pan: then the room
      // is worked out again for each; at rest it is the same every frame.
      const key = `${Math.round(room)}|${Math.round(top * 4)}|${Math.round(px * 4)}|${Math.round(previewTop - y)}|${Math.round(Math.min(0, top0 - this.holdTop - 8))}`
      if (v.wrapKey !== key) {
        v.wrapKey = key
        v.wrap = null
        // The largest size that breaks it onto two lines, at the word gaps or at a CamelCase hump,
        // the one nearest the middle first: whole on two lines beats cut on one, down to a little
        // under the one-line size: three quarters of it, never below TITLE_MIN.
        const choices = breaks(full)
        search: for (let want = top; want >= Math.max(TITLE_MIN, px * 0.75); want *= 0.92) {
          // Rounded down to the 8 px step, so a line never runs past the room it was given.
          const wrap = Math.floor(((room - lead * want) * FONT_PX) / want / 8) * 8
          // Both lines end above the code, wherever the title is held.
          if (held(want) + want * 2.55 > previewTop - 2) continue
          for (const src of choices) {
            const t = (v.title2 ??= this.text(src, texts, wrap))
            if (t.text !== src) t.text = src
            if (t.style.wordWrapWidth !== wrap) t.style.wordWrapWidth = wrap
            // Two lines or it is no help, and no word wider than the card: past that, the one-line title, cut.
            if (t.height / (t.scale.y || 1) <= FONT_PX * 1.25 * 2 + 1 && t.width / (t.scale.x || 1) <= wrap + 1) { v.wrap = { src, wrap, px: want }; break search }
          }
        }
      }
      if (v.wrap) {
        two = v.title2!
        if (two.text !== v.wrap.src) two.text = v.wrap.src
        if (two.style.wordWrapWidth !== v.wrap.wrap) two.style.wordWrapWidth = v.wrap.wrap
        tpx = v.wrap.px
      }
    }
    const shownTitle = fitText(full, v.titleEm, room - lead * tpx, tpx)
    if (!two && title.text !== shownTitle) title.text = shownTitle
    const by = onEdge ? y - tpx * 0.66 : Math.max(top0, Math.min(this.holdTop + 8, y + h - pad - tpx * 6))
    // A title held under the bar that would now sit on the card's code scrolls away with the card's
    // top instead, as it does once the code reaches the bar: the code is what is read there.
    const codeAt = shows ? box().y : Infinity
    if (by + tpx * (two ? 2.55 : 1.3) > codeAt - 1) {
      this.codeSlots.push({ i, ...box(), alpha: la })
      return
    }
    const shown = two ?? title
    shown.visible = true
    shown.tint = ICE
    shown.scale.set(tpx / FONT_PX)
    shown.position.set(bx + lead * tpx, by)
    if (glyph && !disc) this.icon(v, glyph, texts, bx, by + (tpx * 1.25 - tpx * ICON) / 2, tpx * ICON, color, la)
    shown.alpha = la
    // A title held on screen never sits under a panel (the folded details header): it waits.
    if (this.hud.some(([hx, hy, hw, hh]) => hw && bx < hx + hw && hx < bx + lead * tpx + shown.width && by < hy + hh && hy < by + tpx * 1.3)) shown.visible = false
    // The plate that breaks a component's top line for its name, in the colour behind the card.
    if (onEdge && shown.visible) g.rect(bx - tpx * 0.3, y - 2, lead * tpx + shown.width + tpx * 0.6, 4).fill({ color: behind, alpha: 1 })
    // The structure's title block: a band of its own colour across the top, ruled off below.
    if (rankBadge) {
      rankBadge.visible = shown.visible
      const rx = Math.min(x + w - pad, bx + inner) - rankBadge.width - rpx * 0.45, ry = by + (tpx - rpx) * 0.6
      rankBadge.position.set(rx, ry)
      rankBadge.alpha = la
      this.rankMark(g, i, rankBadge, rx, ry, rpx, x, y, w, h, la)
      st.texts++
    }
    st.texts++
    let cy = onEdge ? y + tpx * 0.75 + pad * 0.3 : by + tpx * (two ? 2.55 : 1.3)
    // Round the leaf rested on, the siblings out of its play keep their names and let their words recede.
    const words = la * (this.restLeaf > 0 && this.lead === this.restLeaf && this.dimmed(i) ? 1 - 0.55 * this.quiet : 1)

    // A file says how big it is and in what, not just that it is code.
    const lines = Number(el.metadata?.lines), ext = el.metadata?.path?.match(/\.(\w+)$/)?.[1]
    const kids = this.tree.children[i]
    const role = el.metadata?.role
    const kind = role === 'type' ? `Type${lines > 0 ? ` · ${lines} line${lines === 1 ? '' : 's'}` : ''}` : el.metadata?.path && lines > 0 ? `${lines} line${lines === 1 ? '' : 's'}${ext ? ` · ${ext}` : ''}` : kids.length && !(el.metadata?.method && w < 240) ? `${kindName(el)} · ${kids.length} inside` : kindName(el)
    // Rank, how much crosses its boundary, and how many of its siblings it reaches: a hub many use
    // and a part that talks to everything both rank high, and the last number tells them apart.
    const rk = this.ranking, sibs = this.tree.children[this.tree.parent[i]]?.length - 1
    const place = rk ? rankLine(rankBadge ? null : rk.rank[i], rk.weight[i], rk.partners[i], sibs) : ''
    const subText = [place, kind, this.surface?.(i) ?? '', seenText(el, !!this.tree.traced), el.technology, ...el.tags.map(t => '#' + t)].filter(Boolean).join(' · ')
    const spx = Math.min(tpx * 0.62, META_PX)
    // On a small file card the size line would meet the code preview's top: the preview says it.
    const codeTop = shows ? box().y : Infinity
    if (spx >= MIN_TEXT && subText && cy + spx * 1.3 <= codeTop) {
      const sub = (v.sub ??= this.text(subText, texts))
      if (v.subFull !== subText || v.subEm == null) { sub.text = subText; v.subEm = em(sub); v.subFull = subText }
      const subEm = v.subEm
      // A long technology list is cut short rather than shrunk past reading; the panel has it all.
      // The room right of where the line is held (a card past the screen edge keeps it in view): never past the card.
      const subRoom = Math.min(inner, x + w - pad - bx)
      const s = Math.max(Math.min(spx, subRoom / subEm), Math.min(spx, SUB_MIN))
      const shown = fitText(subText, subEm, subRoom, s)
      if (sub.text !== shown) sub.text = shown
      sub.visible = true
      sub.scale.set(s / FONT_PX)
      sub.position.set(bx, cy)
      sub.alpha = words
      // An endpoint no test called says so in light red, as the panel does.
      sub.tint = this.tree.traced && el.metadata?.method && el.metadata.seen === '0' ? 0xfca5a5 : heat >= 0 ? ICE : MUTED
      st.texts++
      cy += s * 1.6
    }
    // The structure's title block: a band of its own colour across the top, holding its name and kind, ruled off below.
    if ((structure || form === 'queue') && by < y + h * 0.5) {
      const hb = Math.min(h * 0.6, cy - y + pad * 0.1)
      this.titleBlock(v, g, cards, form, x, y, w, hb, color, alpha * dim)
      cy = Math.max(cy, y + hb + pad * 0.3)
    }
    this.textBottom[i] = cy

    // Past its last level a file shows its own source, anchored to the card so zooming reads it.
    const code = shows ? box() : null
    if (code) this.codeSlots.push({ i, ...code, alpha: la })
    const bottom = code ? code.y - pad * 0.4 : y + h - pad * 0.6

    // Under a lens the card speaks in its value; a description would run under it. A closed
    // container's description gives way as its children's regions come in: the geometry says it.
    const fade = kids.length ? 1 - smooth(MINI_A * 0.6, MINI_A * 1.6, CARD_W * openScale(this.world, i) * this.cam.z) : 1
    // A person's description runs under its token, the card's full width.
    const dx = disc ? x + pad : bx, dInner = disc ? w - 2 * pad : inner
    if (disc) cy = Math.max(cy, y + Math.max(pad * 0.8, (h - disc) * 0.22) + disc + pad * 0.3)
    if (el.description && !this.lens && fade > 0.02) {
      const dpx = Math.min((FONT_PX * dInner) / DESC_WRAP, DESC_PX)
      if (dpx >= 9.5) {
        const desc = (v.desc ??= this.text(shortText(el.description, 150), texts, DESC_WRAP))
        // The leaf rested on reads across its card, not down a narrow column of it.
        const wrap = i === this.restLeaf ? restWrap(dInner, dpx) : DESC_WRAP
        if (desc.style.wordWrapWidth !== wrap) desc.style.wordWrapWidth = wrap
        // Measured at scale 1: the text keeps last frame's scale until it is set again below.
        const dh = (desc.height / (desc.scale.y || 1)) * (dpx / FONT_PX)
        if (dh <= bottom - cy) {
          desc.visible = true
          desc.tint = 0xd3e6ec
          desc.scale.set(dpx / FONT_PX)
          desc.position.set(dx, cy)
          desc.alpha = words * fade
          st.texts++
          cy += dh + dpx
        }
      }
    }

    // Dossier: the leaf rested on, or one most of the screen, says where it stands and what it talks
    // to (a file shows its code instead), at the description's size.
    if (!code && !kids.length && (i === this.restLeaf || w > 640) && cy < y + h - 80) {
      const dossier = (v.dossier ??= this.text(this.dossierText(i), texts, DESC_WRAP * 1.25))
      const dpx = Math.min((FONT_PX * inner) / (DESC_WRAP * 1.25), DESC_PX)
      const s = dpx / FONT_PX
      const wrap = i === this.restLeaf ? restWrap(inner, dpx) : DESC_WRAP * 1.25
      if (dossier.style.wordWrapWidth !== wrap) dossier.style.wordWrapWidth = wrap
      if (dpx >= 11 && dossier.text && cy + dpx + (dossier.height / (dossier.scale.y || 1)) * s < y + h - pad) {
        dossier.visible = true
        dossier.tint = 0xc2d8e1
        dossier.scale.set(s)
        dossier.position.set(bx, cy + dpx)
        dossier.alpha = words
        st.texts++
      }
    }
    if (form === 'file' || form === 'type') this.fold(g, x, y, w, h, fillTint, edgeTint, behind, edgeA)
  }

  /**
   * An open container is a thin boundary around its interior with its name in a tab at the corner:
   * an application's tab is its title block, a component's a label on its edge. The place you are
   * in, and the container around it, are held inside the screen as a frame with their names in view.
   */
  private drawOpen(i: number, v: NodeView, form: Form, glyph: Glyph | null, x: number, y: number, w: number, h: number, la: number, edgeTint: number, edgeA: number, st: FrameStats) {
    const [fx, fy, fw, fh, lv] = this.frameRect(i, x, y, w, h)
    // A frame's name stands over the map, with its tab and the strip (heldTexts); any other open part's at its depth.
    const texts = lv >= 0 ? this.heldTexts : this.textLayers[this.tree.depth[i]]
    for (const o of [v.title, v.meta, v.icon]) if (o && o.parent !== texts) texts.addChild(o)
    const structure = form === 'app' || form === 'browser' || form === 'mobile' || form === 'queue'
    const color = this.colors[i]
    const hh = HEADER * h
    const pad = Math.min(PAD * w, 24)
    const full = this.tree.els[i].title
    const title = (v.title ??= this.text(full, texts))
    v.titleEm ??= em(title)
    // The outer frame is context, its name small and in capitals; the place you are in speaks loudest.
    const outer = lv === 0
    const lead = glyph && !outer ? ICON + ICON_GAP : 0
    const level = Math.min(lv === 1 ? PLACE_PX : outer ? FRAME_PX : LEVEL[form], Math.max(hh * 0.6, lv >= 0 ? FRAME_PX : 0))
    const room = fw - 2 * pad
    const px = titlePx(level, room, v.titleEm + lead)
    const tabH = px * 1.5
    // Off the top of the screen and not held as a frame, the name has nowhere to stand.
    const underBar = lv < 0 && fy < SAFE.top - 6
    let titleRight = 0
    let tabX = 0, tabW = 0
    // Where the tab stands: on the boundary, unless that is where a frame's tab is held, then just below it.
    let ty = fy
    if (px >= 6 && !underBar) {
      const shown = fitText(full, v.titleEm, room - lead * px, px)
      if (title.text !== shown) title.text = shown
      title.visible = true
      title.tint = outer ? MUTED : ICE
      title.scale.set(px / FONT_PX)
      const tw = title.width + lead * px
      const tx = Math.max(fx + pad, Math.min(SAFE.left + 8, fx + fw - pad - tw))
      if (lv < 0 && fy < this.frameTabs.bottom && tx - px * 0.5 < this.frameTabs.right) ty = this.frameTabs.bottom + 4
      titleRight = tx + tw
      title.position.set(tx + lead * px, ty + (tabH - px * 1.25) / 2)
      title.alpha = la
      if (glyph && lead) this.icon(v, glyph, texts, tx, ty + (tabH - px * ICON) / 2, px * ICON, color, la)
      tabX = tx - px * 0.5
      tabW = tw + px
      st.texts++
    }
    const metaText = `${this.ranking ? `#${this.ranking.rank[i]} · ${this.ranking.weight[i]} RELATIONS · ${this.ranking.partners[i]} OF ${Math.max(0, (this.tree.children[this.tree.parent[i]]?.length ?? 1) - 1)} SIBLINGS · ` : ''}${kindName(this.tree.els[i]).toUpperCase()} · ${this.tree.children[i].length} INSIDE${this.surface?.(i) ? ` · ${this.surface(i).toUpperCase()}` : ''}`
    const meta = (v.meta ??= this.text(metaText, texts, 0, MONO))
    const mpx = Math.min(META_PX, Math.max(px * 0.55, 10))
    // Beside the title, inside the tab: its right end stays on the screen, and where the counts do
    // not fit, the kind alone does (the rank first, laid out by coupling).
    const metaRight = Math.min(fx + fw - pad, this.cam.w - SAFE.right)
    const kindOnly = `${this.ranking ? `#${this.ranking.rank[i]} · ` : ''}${kindName(this.tree.els[i]).toUpperCase()}`
    // The full line's width measured once per text, so choosing never re-lays it out every frame.
    if (v.metaFull !== metaText) { meta.text = metaText; v.metaEm = em(meta); v.metaFull = metaText }
    const gap = px * 0.7
    const shownMeta = titleRight + gap + v.metaEm! * mpx < metaRight ? metaText : kindOnly
    if (meta.text !== shownMeta) meta.text = shownMeta
    meta.scale.set(mpx / FONT_PX)
    if (!outer && titleRight && mpx >= MIN_TEXT && fw > 160 && titleRight + gap + meta.width < metaRight) {
      meta.visible = true
      meta.tint = MUTED
      meta.position.set(titleRight + gap, ty + (tabH - mpx * 1.25) / 2 + (px - mpx) * 0.18)
      meta.alpha = la
      tabW = meta.x + meta.width + px * 0.5 - tabX
      st.texts++
    }
    // The boundary, drawn as lines so the tab can sit in its corner: the frame's lines are quieter
    // than a container you look at, the outer frame quietest.
    const gr = lv >= 0 ? this.heldG : this.decor[this.tree.depth[i]]
    const lw = outer ? 1 : structure ? 1.5 : 1
    const a = edgeA * (outer ? 0.5 : lv === 1 ? 0.75 : structure ? 0.85 : 0.65)
    const r = Math.min(6, fw / 4, fh / 4)
    if (fw > 4 && fh > 4) {
      gr.roundRect(fx, fy, fw, fh, r).stroke({ width: lw, color: edgeTint, alpha: a, alignment: 1 })
      if (tabW > 0) {
        // The tab: an application's in its own colour, a component's in its interior's, so it reads as a label on the edge.
        const plate = structure ? mix(color, SURFACE, 0.7) : this.inner[i]
        gr.roundRect(tabX, ty, Math.min(tabW, fx + fw - tabX), tabH, Math.min(4, tabH / 3)).fill({ color: plate, alpha: Math.min(1, la * 1.2) })
        // Chips and labels keep off it, as off any text on the map.
        this.badges.push([tabX, ty, tabW, tabH])
        if (lv >= 0) this.frameTabs = { right: Math.max(this.frameTabs.right, tabX + tabW), bottom: Math.max(this.frameTabs.bottom, ty + tabH) }
        // Held at the top, the tab's strip reaches below it, and what is held on screen inside (names, where arrows leave) starts there.
        if (lv >= 0 && this.strip && y < fy) {
          const b = ty + tabH + 4
          this.strip.bottom = Math.max(this.strip.bottom, b)
          this.holdTop = Math.max(this.holdTop, b)
          // An arrow's chip is centred where the arrow leaves: half its height lower, it stands clear of the strip.
          this.clip.top = Math.max(this.clip.top, b + 12)
        }
        if (structure) gr.rect(tabX, ty + tabH - 1.5, Math.min(tabW, fx + fw - tabX), 1.5).fill({ color: mix(color, ICE, 0.35), alpha: la * 0.8 })
      }
    }
  }

  /** An application's title block: its colour in a band across the top, ruled off below; a browser wears its tabs' dots, a phone its notch. */
  private titleBlock(v: NodeView, g: Graphics, layer: Container, form: Form, x: number, y: number, w: number, hb: number, color: number, alpha: number) {
    if (hb < 6) return
    const header = (v.header ??= this.nine(this.sq, layer, 8))
    const sq = (v.headerSq ??= (() => { const s = new Sprite(Texture.WHITE); layer.addChild(s); return s })())
    header.visible = sq.visible = true
    header.position.set(x, y)
    header.width = w; header.height = hb
    sq.position.set(x, y + hb / 2)
    sq.width = w; sq.height = hb / 2
    header.tint = sq.tint = mix(color, SURFACE, 0.7)
    header.alpha = sq.alpha = alpha
    g.rect(x, y + hb - 1.5, w, 1.5).fill({ color: mix(color, ICE, 0.35), alpha: alpha * 0.9 })
    const r = Math.max(1.5, Math.min(3.5, hb * 0.06))
    if (form === 'browser') for (let k = 0; k < 3; k++) g.circle(x + w - r * 3 - k * r * 3.2, y + Math.min(hb / 2, r * 4), r).fill({ color: mix(color, ICE, 0.55), alpha: alpha * 0.9 })
    if (form === 'mobile') g.roundRect(x + w / 2 - r * 5, y + r * 1.5, r * 10, r * 1.6, r).fill({ color: mix(color, ICE, 0.55), alpha: alpha * 0.9 })
    if (form === 'queue') for (const qx of [x + w * 0.18, x + w * 0.82]) g.rect(qx, y + hb * 0.25, 1.5, hb * 0.5).fill({ color: mix(color, ICE, 0.55), alpha: alpha * 0.8 })
  }

  /** A store: a drum of stacked storage layers. */
  private drawStore(g: Graphics, x: number, y: number, w: number, h: number, fill: number, edge: number, alpha: number, edgeA: number) {
    const e = storeCap(w, h), lw = 1.5
    g.rect(x, y + e, w, h - 2 * e).fill({ color: fill, alpha })
    g.ellipse(x + w / 2, y + h - e, w / 2, e).fill({ color: fill, alpha })
    g.ellipse(x + w / 2, y + e, w / 2, e).fill({ color: mix(fill, ICE, 0.12), alpha })
    g.ellipse(x + w / 2, y + e, w / 2, e).stroke({ width: lw, color: edge, alpha: edgeA })
    g.moveTo(x, y + e).lineTo(x, y + h - e).moveTo(x + w, y + e).lineTo(x + w, y + h - e).stroke({ width: lw, color: edge, alpha: edgeA })
    // Its layers: the base and two seams above it, each a lower half ellipse.
    for (const k of [0, 1, 2]) {
      const cy = y + h - e - k * Math.max(e * 0.9, h * 0.08)
      halfEllipse(g, x + w / 2, cy, w / 2, e)
      g.stroke({ width: k ? 1 : lw, color: edge, alpha: edgeA * (k ? 0.55 : 1) })
    }
  }

  /** An external system's open boundary: corner brackets and a broken line between them. */
  private drawOpenBoundary(g: Graphics, x: number, y: number, w: number, h: number, edge: number, edgeA: number) {
    const L = Math.min(w, h) * 0.2
    g.moveTo(x, y + L).lineTo(x, y).lineTo(x + L, y)
      .moveTo(x + w - L, y).lineTo(x + w, y).lineTo(x + w, y + L)
      .moveTo(x + w, y + h - L).lineTo(x + w, y + h).lineTo(x + w - L, y + h)
      .moveTo(x + L, y + h).lineTo(x, y + h).lineTo(x, y + h - L)
      .stroke({ width: 2, color: edge, alpha: edgeA })
    const gap = 6
    for (const p of [[x + L + gap, y, x + w - L - gap, y], [x + w, y + L + gap, x + w, y + h - L - gap], [x + w - L - gap, y + h, x + L + gap, y + h], [x, y + h - L - gap, x, y + L + gap]]) {
      for (const s of dashes(p, 5, 6)) { g.moveTo(s[0], s[1]); for (let k = 2; k < s.length; k += 2) g.lineTo(s[k], s[k + 1]) }
    }
    g.stroke({ width: 1, color: edge, alpha: edgeA * 0.5 })
  }

  /** A sheet's folded corner: cut from the card in the colour behind it, the flap turned down. */
  private fold(g: Graphics, x: number, y: number, w: number, h: number, fill: number, edge: number, behind: number, edgeA: number) {
    const f = Math.min(18, w * 0.09, h * 0.16)
    if (f < 4) return
    g.poly([x + w - f - 1, y - 1, x + w + 1, y - 1, x + w + 1, y + f + 1]).fill({ color: behind, alpha: 1 })
    g.poly([x + w - f, y, x + w - f, y + f, x + w, y + f]).fill({ color: mix(fill, ICE, 0.22), alpha: Math.min(1, edgeA * 1.2) })
    g.moveTo(x + w - f, y).lineTo(x + w, y + f).stroke({ width: 1, color: edge, alpha: edgeA })
  }

  /**
   * A rank in the Coupling layout as a station number: the first is a filled ice disc and its card
   * gets a second outline, central rather than guilty (problems keep their own red).
   */
  private rankMark(g: Graphics, i: number, badge: BitmapText, rx: number, ry: number, rpx: number, x: number, y: number, w: number, h: number, la: number) {
    const first = this.ranking!.rank[i] === 1
    const bw = badge.width + rpx * 0.9, bh = rpx * 1.45
    const px0 = rx - rpx * 0.45, py0 = ry + rpx * 0.62 - bh / 2
    if (first) {
      g.roundRect(px0, py0, bw, bh, bh / 2).fill({ color: ICE, alpha: la })
      g.roundRect(x - 5, y - 5, w + 10, h + 10, 9).stroke({ width: 1, color: ICE, alpha: la * 0.55 })
    } else g.roundRect(px0, py0, bw, bh, bh / 2).stroke({ width: 1, color: MUTED, alpha: la * 0.8 })
    badge.tint = first ? CANVAS : ICE
  }

  private icon(v: NodeView, glyph: Glyph, layer: Container, x: number, y: number, size: number, color: number, alpha: number) {
    const s = (v.icon ??= (() => { const sp = new Sprite(this.icons.get(glyph)!); layer.addChild(sp); return sp })())
    s.visible = true
    s.position.set(x, y)
    s.width = s.height = size
    s.tint = color === ICE ? ICE : mix(color, ICE, 0.55)
    s.alpha = alpha * 0.9
  }

  /** Relations crossing element i's boundary: from it or anything inside it, to the outside and back. */
  relationsOf(i: number) {
    type Rel = { other: number; title: string; evidence?: EvidenceJson[]; seen: number }
    const out: Rel[] = [], inn: Rel[] = []
    const r = this.tree.rels
    const inside = (n: number) => n === i || this.tree.isAncestor(i, n)
    for (let k = 0; k < r.length; k += 2) {
      const title = this.tree.relTitles[k >> 1] || 'uses', evidence = this.tree.relEvidence[k >> 1], seen = this.tree.relSeen[k >> 1]
      const si = inside(r[k]), ti = inside(r[k + 1])
      if (si && !ti) out.push({ other: r[k + 1], title, evidence, seen })
      if (ti && !si) inn.push({ other: r[k], title, evidence, seen })
    }
    return { out, inn }
  }

  private dossierText(i: number): string {
    const { out, inn } = this.relationsOf(i)
    return leafDossier(this.tree, i, out, inn)
  }

  private drawEdges(edges: ShownEdge[], focus: number, st: FrameStats) {
    const g = this.edgeG, hg = this.hotEdgeG
    g.clear(); hg.clear()
    const W = this.cam.w, H = this.cam.h
    const chipTargets = new Map<number, { x: number; y: number; count: number; kind: Kind }>()
    const labelSpots: LabelSpot[] = []
    const paths: number[][][] = [[], [], [], [], [], [], [], []]
    // Strokes by kind and weight tier: [kind][tier] (see TIER_W).
    const strokes: number[][][][] = paths.map(() => TIER_W.map(() => []))
    const heads: number[][][] = paths.map(() => TIER_W.map(() => []))
    /** Runtime calls in focus, by weight tier: drawn as a violet rim under their direction's colour. */
    const rims: number[][][] = TIER_W.map(() => [])
    const sel = this.lead > 0

    const drawn: { e: ShownEdge; kind: Kind; pts: number[]; sOn: boolean; tOn: boolean }[] = []
    const muted = this.mutedLines()
    for (const e of edges) {
      const sOn = this.onScreen(e.s), tOn = this.onScreen(e.t)
      if (!sOn && !tOn) continue
      if ((muted.get(Math.min(e.s, e.t) * this.tree.size + Math.max(e.s, e.t)) ?? 0) >= e.count) continue
      const sr = this.screenRect(e.s), tr = this.screenRect(e.t)
      if (Math.max(sr[2], tr[2]) < 6) continue
      // Only relations crossing the focus boundary light up, decided per folded relation.
      const els = this.tree.els, par = this.tree.parent
      const onPath = (k: number) => els[k].metadata?.role === 'step' || (els[k].metadata?.role === 'response' && /^\d+ · /.test(els[k].title))
      const step = sel && par[e.s] === this.selected && par[e.t] === this.selected && onPath(e.s) && onPath(e.t)
      const aside = !step && sel && par[e.s] === this.selected && par[e.t] === this.selected && !!els[this.selected].metadata?.method
      const kind = e.out ? Kind.Out : e.in ? Kind.In : step ? Kind.Step : aside ? Kind.Aside : e.runtime ? Kind.Runtime : e.count >= 5 ? Kind.Thick : e.count >= 2 ? Kind.Mid : Kind.Thin
      const world = this.router.route(e.s, e.t)
      const pts = world ? this.toScreen(world) : straight(sr, tr)
      drawn.push({ e, kind, pts, sOn, tOn })
    }
    // Inside a file the screen is its code: chips naming off-screen ends would sit on it, so only
    // the focused card's chips stay.
    const crumb = this.breadcrumb(), here = crumb[crumb.length - 1] ?? 0
    const reading = here > 0 && !this.tree.children[here].length
    // Among many files a web of arrows says nothing: at rest they wait for a card in focus.
    const files = this.shown.filter(c => !this.tree.children[c].length && this.tree.els[c].metadata?.path && this.onScreen(c)).length
    // The lines that carry a problem's relations: 1 for one listed, 2 for the one open.
    const warned = this.warnedLines()
    const warnKey = (d: { e: ShownEdge }) => Math.min(d.e.s, d.e.t) * this.tree.size + Math.max(d.e.s, d.e.t)
    if (files > RESTING_FILES && focus <= 0) {
      // A picked line, and a problem's, stay drawn among them.
      const e = this.edge
      // Under the Changed lens, so do the arrows new since the upload before (changes.ts).
      const changed = this.lens?.name === 'changed'
      const keep = drawn.filter(d => (changed && d.e.fresh) || (e && ((d.e.s === e.s && d.e.t === e.t) || (d.e.s === e.t && d.e.t === e.s))) || warned.has(warnKey(d)))
      drawn.length = 0
      drawn.push(...keep)
    }
    this.lines = []
    // Problem halos by mark (listed, open) and by the width of the arrow they lie under.
    const halos = new Map<string, { level: number; width: number; pts: number[][] }>()
    /** Under the Changed lens, the arrows new since the upload before, drawn over in green. */
    const fresh: number[][] = []

    for (const { e, kind, pts, sOn, tOn } of drawn) {
      const hot = kind === Kind.Out || kind === Kind.In
      // Clip to the screen; an end that leaves it gets a chip naming where the edge goes.
      let clipped = pts
      if (!tOn || !sOn) {
        const c = clipToScreen(pts, W, H, sOn, this.clip)
        if (!c) continue
        clipped = c
        if (hot || (!sel && !reading)) {
          const off = sOn ? e.t : e.s
          const k = sOn ? clipped.length - 2 : 0
          const chip = chipTargets.get(off)
          if (chip) chip.count += e.count
          else chipTargets.set(off, { x: clipped[k], y: clipped[k + 1], count: e.count, kind })
        }
      }
      paths[kind].push(clipped)
      const w = warned.get(Math.min(e.s, e.t) * this.tree.size + Math.max(e.s, e.t))
      // A new arrow keeps its dash: a call no test made is still one, new or not.
      // It draws into place from its source while freshReveal grows (overlay.ts).
      if (e.fresh && this.lens?.name === 'changed') { const p = revealed(clipped, this.freshReveal); if (p.length >= 4) fresh.push(...(e.typesOnly || (e.runtime && e.traceable && !e.seen) ? dashes(p) : [p])) }
      this.lines.push({ s: e.s, t: e.t, count: hot ? e.focusCount : e.count, pts: clipped })
      // A line is as thick as what it carries: the weight shows without reading labels.
      const tier = weightTier(hot ? e.focusCount : e.count)
      if (w) {
        // Wider than the arrow by a clear margin, however heavy the arrow is.
        const width = TIER_W[tier] + (hot ? 0.5 : 1) + (w === 2 ? 10 : 6)
        const key = `${w}|${width}`
        const h = halos.get(key) ?? { level: w, width, pts: [] }
        h.pts.push(clipped)
        halos.set(key, h)
      }
      // Dashed: a type-only import (coupling at compile time, not use), or, on a map traced with the
      // project's own tests, a runtime call the trace could have seen and no test made. A call from
      // outside the traced apps (a browser, a person) is drawn plain: the trace says nothing of it.
      // A type-only import is dotted, so it never reads as an unseen call (dashed).
      // A highlighted arrow is drawn for what it carries across the focus, not the whole folded arrow.
      const typesOnly = hot ? e.focusTypesOnly : e.typesOnly
      const dashed = typesOnly || (hot ? e.focusRuntime && e.focusTraceable && !e.focusSeen : e.runtime && e.traceable && !e.seen)
      this.lines[this.lines.length - 1].dashed = dashed
      // Round caps grow with the stroke, so the gaps grow with it too: a heavy line keeps its pattern.
      const cap = TIER_W[tier] + 1
      const marks = typesOnly ? dashes(clipped, 0.5, cap + 4) : dashed ? dashes(clipped, 7, cap + 4) : [clipped]
      strokes[kind][tier].push(...marks)
      // In focus a line takes the colour of its direction; a call at runtime keeps its kind as a
      // violet rim under that colour, so a selection never erases what kind of arrow it is.
      // Only what the highlighted arrow carries counts: the relations crossing the focus.
      if (hot && e.focusRuntime) rims[tier].push(...marks)
      st.edges++
      const n = pts.length
      if (tOn) heads[kind][tier].push(pts[n - 4], pts[n - 3], pts[n - 2], pts[n - 1])
      if (sOn && e.both) heads[kind][tier].push(pts[2], pts[3], pts[0], pts[1])
      // Every edge with room says what it carries, on its own last stretch beside the card it
      // reaches: the middle of a route is often a trunk many edges share, where a count could
      // belong to any of them. When a narrow gutter leaves no room at its middle, a point nearer
      // either end may. Busier edges claim the space first (drawLabels).
      if (sOn && tOn) {
        const at = stretches(pts)
        const n = hot ? e.focusCount : e.count, rel = hot ? e.focusRel : e.rel
        // A single import's name ("User") is detail: it shows on the focused card's edges only.
        // Counts and the map's links (what a call or a store does) always say what they carry, and
        // how it travels first when every relation on the arrow says the same ("HTTP ×10").
        // A count sits by the arrowhead it belongs to (this stretch ends there); which pairs a line
        // carries is said on hover (linesAt).
        const via = n > 1 ? (hot ? e.focusVia : e.via) : this.tree.relVia[rel]
        const s = arrowLabel(n, via, this.tree.relTitles[rel], hot || !!this.tree.relEvidence[rel], [this.tree.els[e.s].title, this.tree.els[e.t].title])
        if (at.length && s) labelSpots.push({ at, s, kind, weight: n })
      }
    }

    // Rims first, under the focus's own strokes.
    TIER_W.forEach((tw, tier) => {
      const ps = rims[tier]
      for (const p of ps) {
        hg.moveTo(p[0], p[1])
        for (let k = 2; k < p.length; k += 2) hg.lineTo(p[k], p[k + 1])
      }
      if (ps.length) hg.stroke({ width: tw + 0.5 + 4, color: RUNTIME, alpha: 0.95, join: 'round', cap: 'round' })
    })
    // Busy screens get quieter lines; a selection pushes everything else into the background.
    // Many edges at rest fade to faint strokes (96 in a busy component); focus draws its own bright.
    // Hovering brightens the hovered card's own edges and leaves the rest as they were; only a
    // selection pushes everything else back.
    const rest = Math.max(0.14, Math.min(0.75, 0.85 - drawn.length / 130)), base = sel ? rest + (0.1 - rest) * this.quiet : rest
    // Thin lines draw first, so a heavy one sharing their gutter stays on top and reads as heavy.
    const style: [Graphics, number, number, number][] = [
      [g, 0, EDGE, base], [g, 0, EDGE, base], [g, 0, EDGE, base], [hg, 0.5, OUT, 0.95], [hg, 0.5, IN, 0.95], [g, 0.3, RUNTIME, Math.min(0.9, base + 0.3)], [hg, 1, STEP, 0.95], [hg, 0.5, EDGE, 0.75],
    ]
    // Problems first, so every arrow draws over its halo: faint for each listed, strong for the open one.
    for (const h of [...halos.values()].sort((x, y) => x.level - y.level)) {
      for (const p of h.pts) {
        g.moveTo(p[0], p[1])
        for (let j = 2; j < p.length; j += 2) g.lineTo(p[j], p[j + 1])
      }
      g.stroke({ width: h.width, color: WARN, alpha: h.level === 2 ? 0.6 : 0.24, join: 'round', cap: 'round' })
    }
    TIER_W.forEach((tw, tier) => style.forEach(([gg, extra, color, alpha], kind) => {
      const ps = strokes[kind][tier]
      for (const p of ps) {
        gg.moveTo(p[0], p[1])
        for (let k = 2; k < p.length; k += 2) gg.lineTo(p[k], p[k + 1])
      }
      const width = tw + extra, a = Math.min(1, alpha * (1 + tier * 0.15))
      if (ps.length) gg.stroke({ width, color, alpha: a, join: 'round', cap: 'round' })
      arrowHeads(gg, heads[kind][tier], color, Math.min(1, a + 0.15), 6 + width * 1.4)
    }))
    // A dot where a line leaves a shared trunk, so a branch reads as a join, not as an edge from
    // the card beside it. Quiet lines are dotted together, highlighted ones in their own colour.
    const dots: [Graphics, number[][], number, number, number][] = [
      [g, [...paths[Kind.Thin], ...paths[Kind.Mid], ...paths[Kind.Thick]], EDGE, Math.min(1, base * 1.6), 3], [g, paths[Kind.Runtime], RUNTIME, Math.min(1, base + 0.4), 3],
      [hg, paths[Kind.Out], OUT, 1, 3.6], [hg, paths[Kind.In], IN, 1, 3.6], [hg, paths[Kind.Step], STEP, 1, 3.6], [hg, paths[Kind.Aside], EDGE, 0.8, 3],
    ]
    for (const [gg, ps, color, alpha, r] of dots) {
      const j = junctions(ps)
      for (let k = 0; k < j.length; k += 2) gg.circle(j[k], j[k + 1], r)
      if (j.length) gg.fill({ color, alpha })
    }

    for (const p of fresh) {
      hg.moveTo(p[0], p[1])
      for (let k = 2; k < p.length; k += 2) hg.lineTo(p[k], p[k + 1])
    }
    if (fresh.length) hg.stroke({ width: 3, color: FRESH, alpha: 0.95, join: 'round', cap: 'round' })
    st.fresh = fresh.length

    st.chips = this.drawChips(chipTargets, W, H)
    this.drawLabels(labelSpots)
  }

  /**
   * One thin outline per card in play: white around the selection, the edge colour around the card
   * stepped to with ] or [, and a faint one around the card under the pointer.
   */
  private drawOutlines() {
    const g = this.fxG
    const line = (i: number, pad: number, width: number, color: number, alpha: number) => {
      const [x, y, w, h] = this.screenRect(i)
      if (w < 8 || x + w < -50 || y + h < -50 || x > this.cam.w + 50 || y > this.cam.h + 50) return
      g.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, 12 + pad).stroke({ width, color, alpha })
    }
    if (this.hover > 0 && this.hover !== this.selected) line(this.hover, 2, 1, MUTED, 0.6)
    if (this.target > 0 && this.target !== this.selected) line(this.target, 3, 2, this.endKind[this.target] === 2 ? IN : OUT, 0.95)
    if (this.selected > 0) line(this.selected, 3, 2, 0xffffff, 0.95)
    // The line picked for the panel: drawn over in white, as the selection is outlined.
    const e = this.edge
    const picked = e && this.lines.find(l => (l.s === e.s && l.t === e.t) || (l.s === e.t && l.t === e.s))
    if (picked) {
      const p = picked.pts
      g.moveTo(p[0], p[1])
      for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1])
      g.stroke({ width: 3.5, color: 0xffffff, alpha: 0.95, join: 'round', cap: 'round' })
    }
    // A row of the panel under the pointer or focus: every drawn line between its two sides, and the far card.
    const hot = this.hot
    if (hot) {
      const under = (root: number, n: number) => n === root || this.tree.isAncestor(root, n)
      const color = hot.dir === 'in' ? IN : OUT
      for (const l of this.lines) {
        if (!((under(hot.a, l.s) && under(hot.b, l.t)) || (under(hot.b, l.s) && under(hot.a, l.t)))) continue
        const p = l.pts
        g.moveTo(p[0], p[1])
        for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1])
        g.stroke({ width: 4, color: 0xffffff, alpha: 0.95, join: 'round', cap: 'round' })
      }
      line(this.rep(hot.b), 4, 2, color, 0.95)
    }
    // One pulse runs along a followed arrow, from where it starts to where it goes, then stops.
    const p = this.pulseOn
    if (!p) return
    const u = (this.time - p.t0) / PULSE_MS
    const l = this.lines.find(l => (l.s === p.s && l.t === p.t) || (l.s === p.t && l.t === p.s))
    if (u >= 1 || u < 0 || !l) { if (u >= 1) this.pulseOn = null; return }
    const pts = l.s === p.s ? l.pts : reversePts(l.pts)
    const ease = 1 - (1 - u) ** 3
    for (const [k, r, a] of [[0, 6, 0.95], [0.06, 4.5, 0.5], [0.12, 3, 0.25]]) {
      const at = along(pts, Math.max(0, ease - k))
      if (at) g.circle(at[0], at[1], r).fill({ color: 0xffffff, alpha: a * (1 - u * 0.6) })
    }
  }

  /** The two sides of a panel row being pointed at, and its direction from `a`: lit on the map. */
  hot: { a: number; b: number; dir: 'out' | 'in' } | null = null

  /** Removes everything this renderer drew, when a new model version replaces it. */
  destroy() {
    this.stage.destroy({ children: true })
  }

  /** Screen rect of a node, for overlays positioned by the controls. */
  screenRectOf(i: number) { return this.screenRect(i) }

  /** The lines drawn last frame, in screen px, with the cards they join and how much they carry. */
  private lines: { s: number; t: number; count: number; pts: number[]; dashed?: boolean }[] = []

  /** The lines passing within `r` px of a screen point: a shared trunk is several. */
  linesAt(x: number, y: number, r = 6): { s: number; t: number; count: number }[] {
    const dist = (p: number[]) => {
      let d = Infinity
      for (let k = 2; k < p.length; k += 2) {
        const x0 = p[k - 2], y0 = p[k - 1], dx = p[k] - x0, dy = p[k + 1] - y0, l2 = dx * dx + dy * dy
        const u = l2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)) : 0
        d = Math.min(d, Math.hypot(x0 + u * dx - x, y0 + u * dy - y))
      }
      return d
    }
    // Nearest first: on a shared trunk, the line the pointer is closest to leads.
    return this.lines.map(l => ({ l, d: dist(l.pts) })).filter(x => x.d <= r).sort((a, b) => a.d - b.d).map(x => x.l)
  }

  /**
   * Problems to mark on the map (problems.ts): the relations of every one listed, and of the one
   * open. A line carrying any of them gets a warning halo. Null marks none.
   */
  warn: { all: Set<number>; open: Set<number> } | null = null

  /** Shown lines carrying a warned relation, by their ends' key: 2 when the open problem's, else 1. */
  private warnedLines(): Map<number, number> {
    const out = new Map<number, number>()
    if (!this.warn) return out
    const n = this.tree.size, r = this.tree.rels
    for (const [set, level] of [[this.warn.all, 1], [this.warn.open, 2]] as const) {
      for (const k of set) {
        const a = this.rep(r[k * 2]), b = this.rep(r[k * 2 + 1])
        if (a === b) continue
        const key = Math.min(a, b) * n + Math.max(a, b)
        if ((out.get(key) ?? 0) < level) out.set(key, level)
      }
    }
    return out
  }

  // --- Investigations (overlay.ts draws into `overlay`): what a preview takes off the map.
  /** Drawn with the arrows, under the focus outlines: ghost routes, a cycle's two ways, highlighted siblings. */
  readonly overlay = new Graphics()
  /** Relations a preview takes away (a what-if, the structure before): a line carrying only these is not drawn. */
  mute: Set<number> | null = null
  /** How much of each arrow new since the upload before is drawn green, 0 to 1: they draw into place. */
  freshReveal = 1
  /** Per shown line, by its ends' key, how many muted relations it carries. */
  private mutedLines(): Map<number, number> {
    const out = new Map<number, number>()
    if (!this.mute) return out
    const n = this.tree.size, r = this.tree.rels
    for (const k of this.mute) {
      const a = this.rep(r[k * 2]), b = this.rep(r[k * 2 + 1])
      if (a === b) continue
      const key = Math.min(a, b) * n + Math.max(a, b)
      out.set(key, (out.get(key) ?? 0) + 1)
    }
    return out
  }

  /** The line picked for the details panel (clicked), by the two cards it joins. */
  edge: { s: number; t: number } | null = null

  /**
   * Cards framed together as the view's subject (a relation's two ends) on a screen too small to
   * show them all at the zoom their containers open at: the containers holding them open as if
   * the view were `k` times closer (camera.ts frameAll's hold), so each is drawn as itself, named,
   * with the route between, and nothing else on the map opens sooner. It lasts while the subject
   * does (the same arrow picked, the same card selected and stepped to) and eases back to nothing after.
   */
  set hold(h: { ends: number[]; k: number } | null) {
    this.held = h && h.k > 1 ? { ...h, edge: this.edgeKey(), selected: this.selected, target: this.target } : null
    if (this.held) this.holdEnds = this.held.ends
  }
  get hold(): { ends: number[]; k: number } | null { return this.held && { ends: this.held.ends, k: this.held.k } }
  private held: { ends: number[]; k: number; edge: string; selected: number; target: number } | null = null
  /** The hold as drawn: eased toward the hold's k, and back to 1 once it is let go. */
  private holdK = 1
  private holdEnds: number[] = []
  private holdAt = 0
  private edgeKey() { return this.edge ? `${this.edge.s}>${this.edge.t}` : '' }
  private easeHold() {
    const h = this.held
    if (h && (h.edge !== this.edgeKey() || h.selected !== this.selected || h.target !== this.target || h.ends.some(e => e >= this.tree.parent.length))) this.held = null
    const want = this.held?.k ?? 1, dt = this.time - this.holdAt
    this.holdAt = this.time
    // In log steps, so opening as if twice as close takes as long as half as close again.
    this.holdK = still() || dt > 250 || dt < 0 ? want : Math.exp(Math.log(this.holdK) + (Math.log(want) - Math.log(this.holdK)) * (1 - Math.exp(-dt / REVEAL_TAU)))
    if (Math.abs(this.holdK / want - 1) < 1e-3) this.holdK = want
    if (this.holdK === 1 && !this.held) this.holdEnds = []
  }
  /** Where card i's name is drawn this frame, as a screen rect x, y, w, h: null when it carries none. */
  nameRect(i: number): [number, number, number, number] | null {
    const v = this.views[i], t = v?.title2?.visible ? v.title2 : v?.title?.visible ? v.title : null
    return t && this.stamp[i] === this.frameNo ? [t.x, t.y, t.width, t.height] : null
  }
  /** How much sooner container i opens: the hold's, for one holding a held card; 1 for the rest. */
  private holdOf(i: number): number {
    if (this.holdK === 1) return 1
    for (const e of this.holdEnds) if (this.tree.isAncestor(i, e)) return this.holdK
    return 1
  }

  /** Every relation a line between cards s and t carries, both directions, as relation indices. */
  relationsBetween(s: number, t: number): number[] {
    const out: number[] = []
    for (let k = 0; k < this.tree.rels.length; k += 2) {
      const ra = this.rep(this.tree.rels[k]), rb = this.rep(this.tree.rels[k + 1])
      if ((ra === s && rb === t) || (ra === t && rb === s)) out.push(k >> 1)
    }
    return out
  }

  /** The element pairs a line between cards s and t carries, both directions, busiest first. */
  carried(s: number, t: number, max = 6): { from: number; to: number; count: number }[] {
    const m = new Map<string, { from: number; to: number; count: number }>()
    for (let k = 0; k < this.tree.rels.length; k += 2) {
      const a = this.tree.rels[k], b = this.tree.rels[k + 1], ra = this.rep(a), rb = this.rep(b)
      if (!((ra === s && rb === t) || (ra === t && rb === s))) continue
      const key = `${a}>${b}`
      const p = m.get(key) ?? { from: a, to: b, count: 0 }
      p.count++
      m.set(key, p)
    }
    return [...m.values()].sort((x, y) => y.count - x.count).slice(0, max)
  }

  /** Whether card i was drawn dimmed last frame (out of the play of the selection, or of the leaf rested on). */
  dimmed(i: number): boolean {
    const l = this.lead
    return l > 0 && this.related[i] !== this.frameNo && !this.tree.isAncestor(l, i)
  }

  /** Whether an arrow to or from the focus ended at card i last frame. */
  linked(i: number): boolean { return this.endpoint[i] === this.frameNo }

  private toScreen(world: number[]) {
    const out = new Array<number>(world.length)
    const z = this.cam.z, ox = this.cam.w / 2 - this.cam.x * z, oy = this.cam.h / 2 - this.cam.y * z
    for (let k = 0; k < world.length; k += 2) { out[k] = world[k] * z + ox; out[k + 1] = world[k + 1] * z + oy }
    return out
  }

  /** The zoom that frames the whole map; at or below it the place is the whole map (set by the page). */
  wholeZ = 0
  /** Where this frame's edge chips stand, so count labels keep off them. */
  private chipRects: number[][] = []

  private drawChips(targets: Map<number, { x: number; y: number; count: number; kind: Kind }>, W: number, H: number) {
    let k = 0
    const placed: number[][] = (this.chipRects = [])
    for (const [node, c] of targets) {
      if (k >= 24) break
      const label = `${this.tree.els[node].title}${c.count > 1 ? ` ×${c.count}` : ''} →`
      const chip = (this.chips[k] ??= this.makeChip())
      if (chip.text.text !== label) chip.text.text = label
      const px = 12
      chip.text.scale.set(px / FONT_PX)
      const cw = chip.text.width + 16, ch = px * 1.9
      let x = Math.min(Math.max(c.x - cw / 2, SAFE.left), W - cw - SAFE.right)
      let y = Math.min(Math.max(c.y - ch / 2, SAFE.top), H - ch - SAFE.bottom)
      // Keep chips off the HUD: lift them above the panels along the bottom (the minimap), and
      // step them past any along the side; then back inside the screen.
      // A few passes: lifting a chip above the help line can put it under the minimap.
      for (let pass = 0; pass < 4; pass++) {
        let moved = false
        for (const [hx, hy, hw, hh] of this.hud) {
          if (!hw || !(x < hx + hw && hx < x + cw && y + ch > hy && y < hy + hh)) continue
          if (hy > H / 2) y = hy - ch - 4
          else x = hx < W / 2 ? hx + hw + 4 : hx - cw - 4
          moved = true
        }
        if (!moved) break
      }
      x = Math.min(Math.max(x, SAFE.left), W - cw - SAFE.right)
      y = Math.min(Math.max(y, SAFE.top), H - ch - SAFE.bottom)
      // Never on a card's text: slide along the screen edge to the nearest clear spot, or wait.
      // A lens value counts as text: an open container's value sits in its corner, on no card's text.
      // A panel over the map (a legend, the minimap) counts too: clamped back onto the screen, a chip may
      // have landed under one; it slides on to a clear spot, or waits.
      const onText = (cx: number, cy: number) => this.hud.some(([hx, hy, hw, hh]) => hw && cx < hx + hw && hx < cx + cw && cy < hy + hh && hy < cy + ch) || this.badges.some(([bx, by, bw, bh]) => cx < bx + bw && bx < cx + cw && cy < by + bh && by < cy + ch) || this.shown.some(n => {
        if (this.tree.children[n].length && this.open(n) > 0) return false
        const [nx, ny, nw, nh] = this.screenRect(n)
        return nw > 44 && cx < nx + nw && nx < cx + cw && cy < ny + nh && ny < cy + ch
      })
      if (onText(x, y)) {
        const vertical = x <= SAFE.left + 1 || x >= W - cw - SAFE.right - 1
        const tries = [1, -1, 2, -2, 3, -3, 4, -4].map(k => (vertical ? [x, y + k * (ch + 6)] : [x + k * (cw + 6), y]))
        const free = tries.find(([tx, ty]) => tx >= SAFE.left && ty >= SAFE.top && tx + cw <= W - SAFE.right && ty + ch <= H - SAFE.bottom && !onText(tx, ty))
        if (!free) continue
        ;[x, y] = free
      }
      if (placed.some(([px2, py2, w2, h2]) => x < px2 + w2 && px2 < x + cw && y < py2 + h2 && py2 < y + ch)) continue
      placed.push([x, y, cw, ch])
      chip.bg.position.set(x, y)
      chip.bg.width = cw; chip.bg.height = ch
      chip.bg.tint = c.kind === Kind.Out ? mix(OUT, BG, 0.35) : c.kind === Kind.In ? 0x1893a7 : mix(this.colors[node], SURFACE, 0.55)
      chip.bg.alpha = 1
      chip.text.tint = c.kind === Kind.Out || c.kind === Kind.In ? CANVAS : ICE
      chip.text.position.set(x + 8, y + (ch - px * 1.25) / 2)
      chip.bg.visible = chip.text.visible = true
      k++
    }
    for (let j = k; j < this.chips.length; j++) this.chips[j].bg.visible = this.chips[j].text.visible = false
    return k
  }

  private drawLabels(spots: LabelSpot[]) {
    let k = 0
    const placed: number[][] = []
    const said: [string, number, number][] = []
    // Highlighted edges claim label space first, then the busiest.
    spots.sort((a, b) => b.kind - a.kind || b.weight - a.weight)
    for (const sp of spots) {
      if (k >= 60 || !sp.s) continue
      const lab = (this.labels[k] ??= this.makeChip())
      // Labels sit in gutters, so they stay short; the details panel has the full text.
      const label = shortText(sp.s, 34)
      if (lab.text.text !== label) lab.text.text = label
      const px = 11
      lab.text.scale.set(px / FONT_PX)
      const cw = lab.text.width + 12, ch = px * 1.8
      const fits = (x: number, y: number) =>
        // A label cut by the screen edge or under the HUD reads as noise ("2 re"): it waits for room.
        !(x < SAFE.left || y < SAFE.top || x + cw > this.cam.w - SAFE.right || y + ch > this.cam.h - SAFE.bottom) &&
        !this.hud.some(([hx, hy, hw, hh]) => hw && x < hx + hw && hx < x + cw && y < hy + hh && hy < y + ch) &&
        !this.badges.some(([bx, by, bw, bh]) => x < bx + bw && bx < x + cw && y < by + bh && by < y + ch) &&
        !this.chipRects.some(([bx, by, bw, bh]) => x < bx + bw + 4 && bx < x + cw + 4 && y < by + bh + 4 && by < y + ch + 4) &&
        // Labels live in the gutters: never on a card someone is reading (a closed card or a file).
        !this.shown.some(c => {
          if (this.tree.children[c].length && this.open(c) > 0) return false
          const [cx, cy, cw2, ch2] = this.screenRect(c)
          return x < cx + cw2 && cx < x + cw && y < cy + ch2 && cy < y + ch
        }) &&
        !placed.some(([px2, py2, w2, h2]) => x < px2 + w2 && px2 < x + cw && y < py2 + h2 && py2 < y + ch)
      const spot = sp.at.find(([mx, my]) => fits(mx - cw / 2, my - ch / 2))
      if (!spot) continue
      // The same words a step away from where they already stand ("User", "User" along one trunk)
      // repeat the label, not the information: one says it.
      if (repeatsNearby(said, label, spot[0], spot[1])) continue
      said.push([label, spot[0], spot[1]])
      const x = spot[0] - cw / 2, y = spot[1] - ch / 2
      placed.push([x, y, cw, ch])
      lab.bg.position.set(x, y)
      lab.bg.width = cw; lab.bg.height = ch
      lab.bg.tint = sp.kind === Kind.Out ? mix(OUT, BG, 0.75) : sp.kind === Kind.In ? mix(IN, BG, 0.75) : 0x0f2533
      lab.bg.alpha = 0.92
      lab.text.tint = sp.kind === Kind.Out ? OUT : sp.kind === Kind.In ? IN : sp.kind === Kind.Runtime ? RUNTIME : MUTED
      lab.text.position.set(x + 6, y + (ch - px * 1.25) / 2)
      lab.text.alpha = 1
      lab.bg.visible = lab.text.visible = true
      k++
    }
    for (let j = k; j < this.labels.length; j++) this.labels[j].bg.visible = this.labels[j].text.visible = false
  }

  /** The screen's free frames (main.ts freeFrames): where a relation's pinned names may stand. */
  free: Frame[] = []
  /** The relation drawn as the view's subject last frame, for checks: its ends, whether past legibility, its pinned names and its route on the screen. */
  subject: { ends: [number, number]; past: boolean; pins: (Pin & { name: string; px: number })[]; route: number[] } | null = null

  /**
   * The relation held as the view's subject (hold: two cards framed together however far apart),
   * and whether it is past legibility (subject.ts): an end not carrying its own name at a readable
   * size. Its direction is the drawn arrow's between the two.
   */
  private subjectNow(edges: ShownEdge[]) {
    const h = this.held
    if (!h || h.ends.length !== 2) return null
    const [a, b] = h.ends
    const px = (i: number) => {
      const v = this.views[i], t = v?.title2?.visible ? v.title2 : v?.title?.visible ? v.title : null
      return t && this.stamp[i] === this.frameNo && this.rep(i) === i && t.text === this.tree.els[i].title ? t.scale.y * FONT_PX : 0
    }
    const ra = this.rep(a), rb = this.rep(b)
    const e = edges.find(e => (e.s === ra && e.t === rb) || (e.s === rb && e.t === ra))
    return { a, b, ra, rb, from: e ? e.s : ra, both: !!e?.both, past: pastLegible([px(a), px(b)]) }
  }

  /**
   * A relation past legibility (subjectNow) stays readable: its route drawn above every other route
   * at full strength, every bend of it, with its arrowhead; each end marked where it stands, and its
   * name pinned beside it at a readable size inside the free frame (subject.ts placePins), at the
   * frame's edge toward an end beyond it. Short of that the map draws it as it does any arrow.
   */
  private drawSubject(subj: ReturnType<Renderer['subjectNow']>) {
    const g = this.subjectG
    g.clear()
    let k = 0
    this.subject = null
    if (subj?.past) {
      const { a, b, ra, rb, from, both } = subj
      const world = this.router.route(ra, rb)
      const sr = this.screenRect(ra), tr = this.screenRect(rb)
      let pts = world ? this.toScreen(world) : straight(sr, tr)
      if (from !== ra) pts = reversePts(pts)
      // An end too small to outline gets a ring: the route stops at the ring, its head pointing in along its last approach.
      const ring = (i: number) => { const r = this.screenRect(i); return r[2] < 14 || r[3] < 14 }
      if (ring(from === ra ? rb : ra)) pts = trimEnd(pts, RING + 2)
      if (ring(from)) pts = reversePts(trimEnd(reversePts(pts), RING + 2))
      // Toward the selection is incoming, away from it outgoing, as the panel's rows say.
      const color = (from === ra ? b : a) === this.selected ? IN : OUT
      const path = (w: number, c: number, al: number) => { g.moveTo(pts[0], pts[1]); for (let j = 2; j < pts.length; j += 2) g.lineTo(pts[j], pts[j + 1]); g.stroke({ width: w, color: c, alpha: al, join: 'round', cap: 'round' }) }
      // A dark casing first, so the route reads across the trunks it shares.
      path(9, BG, 0.9)
      path(4, color, 1)
      const n = pts.length
      arrowHeads(g, [pts[n - 4], pts[n - 3], pts[n - 2], pts[n - 1], ...(both ? [pts[2], pts[3], pts[0], pts[1]] : [])], color, 1, 16)
      // Each end where it stands: its outline, or a ring round a card too small to outline.
      const rects = [a, b].map(i => this.screenRect(this.rep(i)))
      rects.forEach(([x, y, w, h], j) => {
        const c = [a, b][j] === this.selected ? 0xffffff : color
        if (w >= 14 && h >= 14) g.roundRect(x - 3, y - 3, w + 6, h + 6, 6).stroke({ width: 2, color: c, alpha: 0.95 })
        else g.circle(x + w / 2, y + h / 2, RING).fill({ color: BG, alpha: 0.9 }).circle(x + w / 2, y + h / 2, RING).stroke({ width: 2.5, color: c, alpha: 1 })
      })
      // The names, at a readable size, measured, then placed clear of each other inside the free frame.
      const chips = [a, b].map(i => {
        const tag = (this.tags[k++] ??= this.makeChip()), name = this.tree.els[i].title
        if (tag.text.text !== name) tag.text.text = name
        tag.text.scale.set(PIN_PX / FONT_PX)
        return { tag, name, w: tag.text.width + 14, h: PIN_PX * 1.25 + 8 }
      })
      const frames = this.free.length ? this.free : [[SAFE.left, SAFE.top, this.cam.w - SAFE.right, this.cam.h - SAFE.bottom] as Frame]
      // A name keeps clear of its end's mark: the card, or the ring round one too small to outline.
      const marks = rects.map(([x, y, w, h]): [number, number, number, number] => (w >= 14 && h >= 14 ? [x, y, w, h] : [x + w / 2 - RING - 2, y + h / 2 - RING - 2, 2 * RING + 4, 2 * RING + 4]))
      const pins = placePins(marks, chips.map(c => [c.w, c.h]), frames, 6)
      pins.forEach((p, j) => {
        const { tag } = chips[j]
        // A thin leader from a name to the end it names, where they stand apart.
        const cx = Math.max(p.x, Math.min(p.x + p.w, p.ax)), cy = Math.max(p.y, Math.min(p.y + p.h, p.ay))
        if (Math.hypot(cx - p.ax, cy - p.ay) > 12) g.moveTo(cx, cy).lineTo(p.ax, p.ay).stroke({ width: 1.5, color: ICE, alpha: 0.7 })
        tag.bg.position.set(p.x, p.y)
        tag.bg.width = p.w; tag.bg.height = p.h
        tag.bg.tint = 0x0f2533
        tag.bg.alpha = 0.96
        tag.text.tint = ICE
        tag.text.position.set(p.x + 7, p.y + 4)
        tag.text.alpha = 1
        tag.bg.visible = tag.text.visible = true
      })
      this.subject = { ends: [a, b], past: true, pins: pins.map((p, j) => ({ ...p, name: chips[j].name, px: PIN_PX })), route: pts }
    } else if (subj) this.subject = { ends: [subj.a, subj.b], past: false, pins: [], route: [] }
    for (let j = k; j < this.tags.length; j++) this.tags[j].bg.visible = this.tags[j].text.visible = false
  }

  private makeChip(): Chip {
    const bg = new NineSliceSprite({ texture: this.round, leftWidth: 10, topHeight: 10, rightWidth: 10, bottomHeight: 10 })
    const text = new BitmapText({ text: '', style: { fontFamily: FONT, fontSize: FONT_PX, fill: 0xffffff } })
    this.chipLayer.addChild(bg, text)
    return { bg, text }
  }
}

/**
 * What the project's own tests showed of a card, on a traced map: an app's endpoints seen, an
 * endpoint's requests (or that none came), the calls into a file, a step whose code was called. Nothing on an untraced map.
 */
export function seenText(el: { metadata?: Record<string, string> }, traced: boolean): string {
  const s = el.metadata?.seen
  if (!traced || s == null) return ''
  if (s.includes('/')) return `${s} endpoints seen in tests`
  if (el.metadata?.method) return s === '0' ? 'untested' : `${count(+s)} request${s === '1' ? '' : 's'}`
  if (el.metadata?.role === 'step') return s === '0' ? '' : 'seen in tests'
  return s === '0' ? '' : `${count(+s)} call${s === '1' ? '' : 's'} in tests`
}

/**
 * The ways a title may break onto two lines: at its word gaps, and, for its longest word when that
 * is long (14 letters or more) and CamelCase ("KingdomReadRepository"), at each hump leaving four
 * letters or more on either side, the one nearest the middle first.
 * A break at a hump is a space the line break swallows.
 */
export function breaks(s: string): string[] {
  const words = s.split(' '), long = words.reduce((a, b) => (b.length > a.length ? b : a), '')
  const at = long.length >= 14 ? [...long.matchAll(/[\p{Ll}\p{N}](?=\p{Lu})/gu)].map(m => m.index! + m[0].length).filter(p => p >= 4 && long.length - p >= 4).sort((a, b) => Math.abs(a - long.length / 2) - Math.abs(b - long.length / 2)) : []
  const k = words.indexOf(long)
  const split = at.map(p => [...words.slice(0, k), long.slice(0, p), long.slice(p), ...words.slice(k + 1)].join(' '))
  return words.length > 1 ? [s, ...split] : split
}

/** Sets a nine-slice's texture, with corners to match, only when it changes. */
function setNine(s: NineSliceSprite, tex: Texture) {
  if (s.texture === tex) return
  s.texture = tex
  s.leftWidth = s.rightWidth = s.topHeight = s.bottomHeight = CORNER.get(tex) ?? 8
}
/** Where each card texture's nine-slice corners end: at its radius, in px of the 64 px texture. */
const CORNER = new WeakMap<Texture, number>()

/** The height of a store's top and base ellipses, on screen. */
export function storeCap(w: number, h: number): number {
  return Math.max(3, Math.min(h * 0.12, w * 0.1, 20))
}

/** The near half of an ellipse, as a path. */
function halfEllipse(g: Graphics, cx: number, cy: number, rx: number, ry: number) {
  const n = 18
  g.moveTo(cx - rx, cy)
  for (let k = 1; k <= n; k++) { const a = Math.PI - (k / n) * Math.PI; g.lineTo(cx + rx * Math.cos(a), cy + ry * Math.sin(a)) }
}

/**
 * A short label that still names a card too small for its title: its first word, or for a single
 * CamelCase word its first hump ("KingdomReadRepository" → "Kingdom").
 */
export function landmark(title: string): string {
  const first = title.trim().split(/\s+/)[0] ?? ''
  const hump = /^\p{Lu}?[\p{Ll}\p{N}]+(?=\p{Lu})/u.exec(first)?.[0]
  return hump && hump.length >= 3 ? hump : first
}

/** A trace count as people read it: 48872 → 48,872. */
export function count(n: number): string {
  return n.toLocaleString('en')
}

/** 1234 → 1.2k, for badges. */
function compact(n: number) {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n))
}

/** Width of a label per px of font size, independent of how it is scaled right now. */
function em(t: BitmapText) {
  return t.width / (t.scale.x || 1) / FONT_PX || 1
}

/** One line of text, whitespace runs collapsed, cut to `max` characters with an ellipsis. */
/**
 * Where lines branch: bends of one polyline that sit on another line, so that three or more
 * directions meet. Plain crossings have no bend there and are left out. Returns x, y pairs.
 */
export function junctions(paths: number[][], eps = 0.75): number[] {
  // Axis-aligned segments indexed by their fixed coordinate, so each bend checks only its row and column.
  const vert = new Map<number, number[]>(), horiz = new Map<number, number[]>()
  const add = (m: Map<number, number[]>, key: number, a: number, b: number) => { const k = Math.round(key); (m.get(k) ?? m.set(k, []).get(k)!).push(key, Math.min(a, b), Math.max(a, b)) }
  for (const p of paths) for (let k = 2; k < p.length; k += 2) {
    const x0 = p[k - 2], y0 = p[k - 1], x1 = p[k], y1 = p[k + 1]
    if (Math.abs(x0 - x1) < eps) add(vert, x0, y0, y1)
    else if (Math.abs(y0 - y1) < eps) add(horiz, y0, x0, x1)
  }
  const near = (m: Map<number, number[]>, key: number) => [...(m.get(Math.round(key) - 1) ?? []), ...(m.get(Math.round(key)) ?? []), ...(m.get(Math.round(key) + 1) ?? [])]
  const out: number[] = [], seen = new Set<string>()
  for (const p of paths) for (let k = 2; k < p.length - 2; k += 2) {
    const x = p[k], y = p[k + 1]
    const id = `${Math.round(x)},${Math.round(y)}`
    if (seen.has(id)) continue
    // Directions leaving the point: 1 up, 2 right, 4 down, 8 left.
    let mask = 0
    const v = near(vert, x)
    for (let s = 0; s < v.length; s += 3) {
      if (Math.abs(v[s] - x) >= eps || y < v[s + 1] - eps || y > v[s + 2] + eps) continue
      if (y > v[s + 1] + eps) mask |= 1
      if (y < v[s + 2] - eps) mask |= 4
    }
    const h = near(horiz, y)
    for (let s = 0; s < h.length; s += 3) {
      if (Math.abs(h[s] - y) >= eps || x < h[s + 1] - eps || x > h[s + 2] + eps) continue
      if (x > h[s + 1] + eps) mask |= 8
      if (x < h[s + 2] - eps) mask |= 2
    }
    if ((mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1) >= 3) { seen.add(id); out.push(x, y) }
  }
  return out
}

/** `s` cut with an ellipsis to fit `width` at font size `px`, given its full width per px. */
export function fitText(s: string, emFull: number, width: number, px: number): string {
  // A pixel of slack: a title sized to fill its room exactly must not be cut by rounding.
  if (emFull * px <= width + 1) return s
  return shortText(s, Math.max(2, Math.floor((s.length * width) / (emFull * px))))
}

export function shortText(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim()
  return flat.length > max ? flat.slice(0, max - 1).trimEnd() + '…' : flat
}

function straight(a: number[], b: number[]): number[] {
  const ax = a[0] + a[2] / 2, ay = a[1] + a[3] / 2, bx = b[0] + b[2] / 2, by = b[1] + b[3] / 2
  const p = borderPoint(a, bx, by), q = borderPoint(b, ax, ay)
  return [p[0], p[1], q[0], q[1]]
}

function borderPoint(r: number[], tx: number, ty: number): [number, number] {
  const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2
  const dx = tx - cx, dy = ty - cy
  if (!dx && !dy) return [cx, cy]
  const s = Math.min(Math.abs(r[2] / 2 / (dx || 1e-9)), Math.abs(r[3] / 2 / (dy || 1e-9)))
  return [cx + dx * s, cy + dy * s]
}

/** Midpoint of the longest segment and its length: labels sit in gutters, not on cards. */
/**
 * Where an edge's label goes: the middle of the last stretch long enough to hold it, counting back
 * from the card it reaches, or null when the edge has none.
 */
/** Stroke widths for edges by how many relations they carry: 1, 2-4, 5-19, 20-99, 100 and more. */
const TIER_W = [1.2, 2, 3, 4.4, 6]
export function weightTier(n: number): number {
  return n >= 100 ? 4 : n >= 20 ? 3 : n >= 5 ? 2 : n >= 2 ? 1 : 0
}

/** Screen px within which a label repeating one already placed is left out. */
const SAID_NEAR = 160
/** Whether these words already stand within SAID_NEAR of (x, y). */
export function repeatsNearby(said: [string, number, number][], label: string, x: number, y: number): boolean {
  return said.some(([s, sx, sy]) => s === label && Math.hypot(sx - x, sy - y) < SAID_NEAR)
}

/** An edge's label and the places it may go, best first. */
type LabelSpot = { at: [number, number][]; s: string; kind: Kind; weight: number }

/**
 * Places for a label on the last stretch of a route long enough to hold one (earlier stretches
 * are often trunks other edges share): its middle, then points toward its ends, where it may
 * cross a gutter wide enough.
 */
function stretches(pts: number[]): [number, number][] {
  for (let k = pts.length - 2; k >= 2; k -= 2) {
    const l = Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1])
    if (l >= 56) return ALONG.map(t => [pts[k - 2] + (pts[k] - pts[k - 2]) * t, pts[k - 1] + (pts[k + 1] - pts[k - 1]) * t])
  }
  return []
}
const ALONG = [0.5, 0.65, 0.35]

/** A polyline cut into dashes of `on` px with `off` px gaps, each dash its own short polyline. */
export function dashes(pts: number[], on = 7, off = 5): number[][] {
  const out: number[][] = []
  let left = on, drawing = true, cur: number[] = [pts[0], pts[1]]
  for (let k = 2; k < pts.length; k += 2) {
    let x = pts[k - 2], y = pts[k - 1]
    const dx = pts[k] - x, dy = pts[k + 1] - y
    let len = Math.hypot(dx, dy)
    const ux = len ? dx / len : 0, uy = len ? dy / len : 0
    while (len > 0) {
      const step = Math.min(left, len)
      x += ux * step; y += uy * step; len -= step; left -= step
      if (drawing) cur.push(x, y)
      if (left <= 0) {
        if (drawing && cur.length >= 4) out.push(cur)
        drawing = !drawing
        left = drawing ? on : off
        cur = [x, y]
      }
    }
  }
  if (drawing && cur.length >= 4) out.push(cur)
  return out
}

function arrowHeads(g: Graphics, segs: number[], color: number, alpha: number, L: number) {
  if (!segs.length) return
  for (let k = 0; k < segs.length; k += 4) {
    const [x0, y0, x1, y1] = [segs[k], segs[k + 1], segs[k + 2], segs[k + 3]]
    const a = Math.atan2(y1 - y0, x1 - x0), sp = 0.45
    g.poly([x1, y1, x1 - L * Math.cos(a - sp), y1 - L * Math.sin(a - sp), x1 - L * Math.cos(a + sp), y1 - L * Math.sin(a + sp)])
  }
  g.fill({ color, alpha })
}

/**
 * Cuts a polyline at the screen edge (inset), keeping the on-screen part. `fromStart` says the
 * start is on screen and the end leaves; otherwise the start is off screen.
 */
export function clipToScreen(pts: number[], W: number, H: number, fromStart: boolean, inset = { top: 10, left: 10, right: 10, bottom: 10 }): number[] | null {
  const L = inset.left, T = inset.top, R = W - inset.right, B = H - inset.bottom
  const inside = (x: number, y: number) => x >= L && y >= T && x <= R && y <= B
  const p = fromStart ? pts : reversePts(pts)
  const out: number[] = [p[0], p[1]]
  for (let k = 2; k < p.length; k += 2) {
    const x0 = p[k - 2], y0 = p[k - 1], x1 = p[k], y1 = p[k + 1]
    if (inside(x1, y1)) { out.push(x1, y1); continue }
    // Leaving the box on this segment: find the exit parameter.
    let u = 1
    if (x1 < L) u = Math.min(u, (L - x0) / (x1 - x0))
    if (x1 > R) u = Math.min(u, (R - x0) / (x1 - x0))
    if (y1 < T) u = Math.min(u, (T - y0) / (y1 - y0))
    if (y1 > B) u = Math.min(u, (B - y0) / (y1 - y0))
    u = Math.max(0, Math.min(1, u))
    out.push(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u)
    break
  }
  if (out.length < 4) return null
  return fromStart ? out : reversePts(out)
}

function reversePts(p: number[]) {
  const out: number[] = []
  for (let k = p.length - 2; k >= 0; k -= 2) out.push(p[k], p[k + 1])
  return out
}

/** The point a share `u` (0..1) of the way along a polyline, by length. */
export function along(pts: number[], u: number): [number, number] | null {
  let total = 0
  for (let k = 2; k < pts.length; k += 2) total += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1])
  if (!total) return pts.length >= 2 ? [pts[0], pts[1]] : null
  let left = Math.min(1, Math.max(0, u)) * total
  for (let k = 2; k < pts.length; k += 2) {
    const l = Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1])
    if (left <= l && l > 0) { const f = left / l; return [pts[k - 2] + (pts[k] - pts[k - 2]) * f, pts[k - 1] + (pts[k + 1] - pts[k - 1]) * f] }
    left -= l
  }
  return [pts[pts.length - 2], pts[pts.length - 1]]
}
