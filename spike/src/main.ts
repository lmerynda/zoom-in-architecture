import { Application } from 'pixi.js'
import { Camera, composed, frameAll, shareIn, type Frame } from './camera'
import { changeCount, renderChanges, sinceText } from './changes'
import { CodeView, READ_LH, lineHtml, splitLines, type Cite, type Offer } from './code'
import { langOf, tokenize } from './syntax'
import { installControls } from './controls/install'
import { endpointsUnder, relationsAcross, stepRole, renderApi, renderDetails, renderEdge, renderFeature, renderLines, renderOutline, surfaceLead, type PanelActions, type PanelRows, type Surface } from './details'
import { buildApi, callsIn, endpointOf, featureFacts, isPage, markedEntries, topCounts, type ApiFilter } from './endpoints'
import { BarFit, LensBar, ZoomBar, ago } from './hud'
import { CARD_W, importance, layoutJobs, openScale, placeWorld, rankKey, ranks, siblingPartners, type LocalLayout, type World } from './layout'
import { runLayout } from './layoutPool'
import { buildLenses, type LensName } from './lens'
import { Minimap, Neighbourhood } from './minimap'
import { Overview } from './overview'
import { renderModelTabs } from './models'
import { describeDiff, diffModels, reuseLayouts, stableOrder, startRects } from './live'
import { Tree, type ModelJson } from './model'
import { leafRest, restsAtLeaf } from './leaf'
import { placeUrl, Places, type PlaceWords } from './places'
import { findProblem, findProblems, problemFromWords, problemKey, problemMarks, problemNote, problemsAt, problemsSection, problemWords, strandCounts, type ProblemKey, type ProblemReport } from './problems'
import { Investigations } from './investigate'
import { Reader } from './reader'
import { CANVAS, count, OPEN_A, OPEN_B, Renderer, safeTop, setSafeTop } from './render'
import { synthetic } from './synthetic'
import { citeFromWords, citeWords, findStrand, WireView, type WireState } from './wire'
import { sameWire, type ProblemPlace, type RankPlace, type ReadPlace, type View } from './controls/logic'
import { coachLesson, demoWire, demoWords, startPart, wentOn, type Bearing, type Demo } from './coach'
import './endpoints.css'
import './wire.css'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const modelName = new URLSearchParams(location.search).get('model') ?? 'acme'
/** A second view of the same import, such as its requests; it reads code from the import's repo. */
const view = new URLSearchParams(location.search).get('view')
/** The Architecture view laid out by coupling instead of map order: a layout of the same model. */
const coupling = !view && new URLSearchParams(location.search).get('layout') === 'coupling'
const modelFile = view ? `${modelName}.${view}` : modelName
/** Where the inspector is a bottom sheet (index.html says the same): a phone, or any narrow screen held upright. */
const SHEET = '(max-width: 599px), (max-width: 1099px) and (orientation: portrait)'
const TYPES_KEY = 'zoom.showTypes'

/** After the breadcrumb, what an uploaded map was built from, so an old map does not pass for a current one. */
function provenance(p: ModelJson['published'], uploaded: boolean): HTMLElement[] {
  const s = document.createElement('span')
  s.className = 'provenance'
  // An upload from before uploads recorded their commit says so, rather than passing for a current one.
  if (!p) {
    if (!uploaded) return []
    s.textContent = 'age unknown'
    s.title = 'Uploaded before uploads recorded their commit; publishing it again shows when and from what it was built'
    return [s]
  }
  s.textContent = [p.commit ? `${p.commit.slice(0, 7)}${p.dirty ? '+' : ''}` : 'no commit', ago(p.at)].filter(Boolean).join(' · ')
  s.title = `Uploaded ${new Date(p.at).toLocaleString()} from ${p.commit ? `commit ${p.commit}${p.dirty ? ' plus uncommitted changes' : ''}` : 'a folder outside git'}`
  // The viewer never reads the project, so it cannot know of newer commits: past a fortnight an
  // upload is flagged as likely behind its code.
  if (Date.now() - Date.parse(p.at) > STALE_DAYS * 86400_000) {
    s.classList.add('stale')
    s.title += `. Over ${STALE_DAYS} days old: the code has likely moved on; publishing again brings the map up to date.`
  }
  return [s]
}
/** An upload older than this many days is flagged as likely behind its code. */
const STALE_DAYS = 14

async function loadModel(): Promise<ModelJson> {
  if (modelName === 'synthetic') return synthetic(Number(new URLSearchParams(location.search).get('n') ?? 1000))
  const res = await fetch(`${import.meta.env.BASE_URL}models/${modelFile}.json`)
  // A dev server answers an unknown file with its page: no JSON is no map, as a 404 is.
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new Error(`model ${modelFile}: ${res.ok ? 404 : res.status}`)
  const json = await res.json()
  return view === 'requests' ? named(json) : json
}

/** The Requests model by the map's own name: its title adds "· requests", which the view says already. */
const named = (m: ModelJson): ModelJson => (m.title ? { ...m, title: m.title.replace(/ · requests$/, '') } : m)

const ring = (n: number) => ({ a: new Float64Array(n), k: 0, full: false })
type Ring = ReturnType<typeof ring>
const push = (r: Ring, v: number) => { r.a[r.k] = v; r.k = (r.k + 1) % r.a.length; if (!r.k) r.full = true }
const values = (r: Ring) => Array.from(r.full ? r.a : r.a.slice(0, r.k))
const pct = (v: number[], p: number) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] }

const INTRO_SEEN = 'zoom.introSeen'
/** Set for the rest of the visit (the tab) once the reader went somewhere with the welcome up: it does not come back, on the other view either. */
const INTRO_RETIRED = 'zoom.introRetired'
/** The address words that name a destination (places.ts): a place, a selection, code, a lens, a followed arrow, a request, a problem. */
const DESTINATION = ['at', 'in', 'file', 'line', 'lens', 'change', 'wire', 'call', 'req', 'problem', 'whatif', 'rank']
/** Set while the page crosses to another view, so the new page focuses what it opens at. */
const CROSSED = 'zoom.crossed'
/** What the first visit can offer: a connection to follow (coach.ts), else a part to go into; the API; and putting it away. */
interface IntroWays {
  demo: { question: string; promise: string; follow: () => void } | null
  start: { title: string; go: () => void } | null
  seeApi: () => void
  /** Put away for good, by any of its buttons. */
  done: () => void
}
/**
 * The first visit as a demonstration, not a catalogue: what the map holds in one line, counted as a
 * reader names it, then one invitation: follow the connection best backed by code on both ends, or
 * on a map with none, go into its most connected part. Explore freely puts it away; See the API
 * lists every endpoint. It stays until one of them is pressed, and is drawn again when the
 * endpoints arrive, if it is still up. Features are in search, not here.
 */
function showIntro(tree: Tree, surface: Surface, ways: IntroWays, again = false) {
  let seen = false
  try { seen = localStorage.getItem(INTRO_SEEN) === '1' || sessionStorage.getItem(INTRO_RETIRED) === '1' } catch { /* storage blocked: show it this time */ }
  const box = $('welcome')
  if (seen || (again && box.hidden)) return
  const features = [...new Set(tree.els.flatMap(e => e.features ?? []))]
  const endpoints = surface.api?.endpoints.length ?? 0
  const p = document.createElement('p'), b = document.createElement('b')
  p.className = 'w-counts'
  b.textContent = tree.els[0].title
  const n = (k: number, w: string) => `${count(k)} ${w}${k === 1 ? '' : 's'}`
  const counts = [...topCounts(tree.children[0].map(i => tree.els[i].kind)), ...(endpoints ? [n(endpoints, 'endpoint')] : []), ...(features.length ? [n(features.length, 'feature')] : [])]
  p.append(b, ` is mapped here: ${counts.join(', ')}.`)
  const put = (run: () => void) => () => { ways.done(); run() }
  const q = document.createElement('h2'), promise = document.createElement('p'), go = document.createElement('button')
  q.className = 'w-question'; promise.className = 'w-promise'; go.className = 'follow'
  if (ways.demo) {
    q.textContent = ways.demo.question
    promise.textContent = ways.demo.promise
    go.textContent = 'Follow this link →'
    go.onclick = put(ways.demo.follow)
  } else if (ways.start) {
    q.textContent = 'Where to start?'
    promise.textContent = `${ways.start.title} is its most connected part. Go in, then zoom anywhere: parts open as they grow legible.`
    go.textContent = `Go into ${ways.start.title} →`
    go.onclick = put(ways.start.go)
  }
  const row = document.createElement('div')
  row.className = 'chips'
  // The same button across a redraw (the other view's model arriving adds its counts): a tap or a
  // focus on it never lands on a button that was just replaced.
  const ok = box.querySelector<HTMLButtonElement>('.ok') ?? document.createElement('button')
  ok.className = 'ok'
  ok.textContent = 'Explore freely'
  ok.onclick = put(() => {})
  row.append(ok)
  if (endpoints) {
    const api = document.createElement('button')
    api.className = 'api'
    api.textContent = `See the API · ${endpoints}`
    api.onclick = ways.seeApi
    row.append(api)
  }
  const tip = document.createElement('p')
  tip.className = 'w-tip'
  tip.textContent = matchMedia('(pointer: coarse)').matches ? 'Pinch for depth · tap an arrow to follow it · Help lists every gesture' : 'Scroll for depth · click an arrow to follow it · ? lists every control'
  const focused = document.activeElement === ok
  box.replaceChildren(p, ...(ways.demo || ways.start ? [q, promise, go] : []), row, tip)
  if (focused) ok.focus()
  box.hidden = false
}

/** Says, in the map's place, why there is no map to show: an unknown name or view, or a failed load. */
async function cannotOpen(e: unknown) {
  const box = $('failed')
  const h = document.createElement('h2'), p = document.createElement('p')
  const status = String(e).match(/: (\d{3})$/)?.[1]
  h.textContent = status === '404' ? (view ? `“${modelName}” has no ${view} view` : `No map named “${modelName}”`) : 'The map could not be opened'
  p.textContent = status === '404' ? 'Open one of these instead:' : String(e)
  const list = document.createElement('div')
  list.className = 'maps'
  try {
    const index: { name: string; title: string }[] = await (await fetch(`${import.meta.env.BASE_URL}models/index.json`)).json()
    if (view && index.some(m => m.name === modelName)) { const a = document.createElement('a'); a.href = `?model=${encodeURIComponent(modelName)}`; a.textContent = `${modelName}: Architecture`; list.append(a) }
    for (const m of index) { const a = document.createElement('a'); a.href = `?model=${encodeURIComponent(m.name)}`; a.textContent = m.title; list.append(a) }
  } catch { /* no index: the message stands alone */ }
  box.replaceChildren(h, p, list)
  box.hidden = false
}

/** The most recently uploaded map, for a visit that names none; null when only samples exist. */
async function latestUpload(): Promise<string | null> {
  try {
    const index: { name: string; source: string; at?: string }[] = await (await fetch(`${import.meta.env.BASE_URL}models/index.json`, { cache: 'no-store' })).json()
    const uploads = index.filter(e => e.source === 'import').sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
    return uploads[0]?.name ?? null
  } catch { return null }
}

async function main() {
  // A visit that names no map opens the latest upload, a real project, rather than a sample.
  if (!new URLSearchParams(location.search).has('model')) {
    const latest = await latestUpload()
    if (latest) { location.replace(`?model=${encodeURIComponent(latest)}`); return }
  }
  const t0 = performance.now()
  // Whether the open model is a project's upload (not a sample), for its provenance in the breadcrumb.
  let uploaded = false, crumbsStale = false
  void renderModelTabs($('models'), $('views'), $('layout'), modelName, new URLSearchParams(location.search).get('n'), view, coupling)
    .then(entry => { uploaded = entry?.source === 'import'; crumbsStale = true })
  const model = await loadModel()
  // The current model version; live updates replace all four.
  // Type-only imports are drawn only when asked (the arrow legend's toggle), remembered per viewer.
  let showTypes = false
  try { showTypes = localStorage.getItem(TYPES_KEY) === '1' } catch { /* storage blocked */ }
  /** The model as last loaded, so the toggle can lay it out again with or without type-only imports. */
  let raw = model
  let tree = new Tree(model, { types: showTypes })
  /** The map's own name, the same in every view (loadModel and live updates drop " · requests"). */
  const mapTitle = () => tree.els[0].title
  /** How the map is shown, for the tab and the page's heading. */
  const shownAs = view === 'requests' ? 'Requests' : coupling ? 'Architecture, laid out by coupling' : 'Architecture'
  let published = model.published
  // Problems in the map's structure (problems.ts); a request's steps are not parts, so the Requests view has none.
  const problemsOf = (t: Tree): ProblemReport | null => (view === 'requests' ? null : findProblems(t))
  let problems = problemsOf(tree)
  /** The problem whose arrow was opened last (] and [ go on from it), and whether the outline's Problems list is open. */
  let problemAt = -1, problemsOpen = false
  // A phone held upright lays the whole map out tall, to fill its screen rather than a strip of it.
  /**
   * The whole map is laid out for the room it is shown in: the stage below the top bar, left of a
   * wide screen's details column, above the arrow legend or a narrow screen's folded sheet. A wide
   * screen fills its stage rather than its middle, and a phone, upright or on its side, its width.
   */
  const stageAspect = () => {
    const stage = $('stage').getBoundingClientRect(), top = $('top').getBoundingClientRect().bottom + 8
    const bottom = stage.bottom - (innerWidth < 1100 ? 58 : 28)
    return Math.min(4, Math.max(0.45, stage.width / Math.max(1, bottom - top)))
  }
  let rootAspect = stageAspect()
  let jobs = layoutJobs(tree, coupling, rootAspect)
  const tLayout = performance.now()
  let local = await runLayout(jobs)
  const layoutMs = performance.now() - tLayout
  let world: World = placeWorld(tree, local)

  const app = new Application()
  await app.init({ resizeTo: $('stage'), background: CANVAS, antialias: true, autoDensity: true, resolution: devicePixelRatio, preference: 'webgl' })
  $('stage').appendChild(app.canvas)
  // The map takes keyboard focus like any control, so its keys act only when it has it.
  app.canvas.tabIndex = 0
  app.canvas.setAttribute('aria-label', 'Map: arrow keys move, + and − zoom, ? lists the controls')
  app.canvas.setAttribute('role', 'application')
  $('stage').setAttribute('role', 'main')
  Renderer.installFont()
  const cam = new Camera()
  let renderer = new Renderer(app, tree, world, cam)
  // Laid out by coupling, each card shows its rank among its siblings and how connected it is.
  const rankFor = (t: Tree) => { if (!coupling) return null; const w = importance(t); return { weight: w, rank: ranks(t, rankKey(t)), partners: siblingPartners(t) } }
  renderer.ranking = rankFor(tree)
  app.stage.addChild(renderer.stage)
  const minimapEl = $<HTMLCanvasElement>('minimap'), emptyHint = $('empty')
  const minimap = new Minimap(minimapEl, tree, world), neighbourhood = new Neighbourhood(tree, world)
  $('fitall').onclick = () => controls.go(0)
  const code = new CodeView($('code'), modelName, tree)
  // The caption and the gutter's glyphs take the pointer; a wheel over them still zooms the map.
  $('code').addEventListener('wheel', e => { e.preventDefault(); app.canvas.dispatchEvent(new WheelEvent('wheel', e)) }, { passive: false })
  // Reduced motion: no flights, the view cuts to where it goes.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const motion = () => { cam.maxFlightMs = reduced.matches ? 0 : 700 }
  motion()
  reduced.addEventListener('change', motion)

  // The clock: real time normally; a recorder can switch to manual and step frames exactly.
  let manual = false, simNow = performance.now()
  const now = () => (manual ? simNow : performance.now())

  /**
   * The screen's free frames, as [left, top, right, bottom]: below the bar, left of the inspector
   * column (and a pinned one beside it), above a phone's sheet, and above or beside the minimap
   * while it shows. A folded sheet frames as the head it is; one raised to full, as half, since a
   * strip that thin frames nothing. The minimap waits while the whole map is in view: framing the
   * whole map leaves it out, framing a part keeps clear of it, whatever it shows this moment.
   */
  /** The welcome stands at the foot on a narrow screen (CSS), so the map is framed above it; wide, it stands beside its connection. */
  const narrowIntro = () => innerWidth < 1100
  /**
   * Keeps a wide screen's invitation beside the connection it offers: just past the middle of the
   * arrow's longest stretch, inside the stage and clear of the bar and panel.
   */
  const placeIntro = () => {
    const box = $('welcome')
    if (box.hidden || !demo || narrowIntro()) { box.style.left = box.style.top = box.style.bottom = ''; return }
    const route = renderer.router.route(renderer.rep(demo.s), renderer.rep(demo.t))
    if (!route || route.length < 4) return
    let best = 0, mx = route[0], my = route[1]
    for (let j = 2; j < route.length; j += 2) { const d = Math.hypot(route[j] - route[j - 2], route[j + 1] - route[j - 1]); if (d > best) { best = d; mx = (route[j] + route[j - 2]) / 2; my = (route[j + 1] + route[j - 1]) / 2 } }
    const [sx, sy] = cam.toScreen(mx, my), [l, t, r, b] = freeFrames()[0], w = box.offsetWidth, h = box.offsetHeight
    // Beside the arrow where it covers least of the two cards it is about: right, left, below, above.
    const cards = [renderer.screenRectOf(renderer.rep(demo.s)), renderer.screenRectOf(renderer.rep(demo.t))]
    const clamp = (x: number, y: number) => [Math.max(l + 8, Math.min(r - w - 8, x)), Math.max(t + 8, Math.min(b - h - 8, y))]
    const over = ([x, y]: number[]) => cards.reduce((a, c) => a + Math.max(0, Math.min(x + w, c[0] + c[2]) - Math.max(x, c[0])) * Math.max(0, Math.min(y + h, c[1] + c[3]) - Math.max(y, c[1])), 0)
    const at = [clamp(sx + 24, sy - h / 2), clamp(sx - 24 - w, sy - h / 2), clamp(sx - w / 2, sy + 24), clamp(sx - w / 2, sy - 24 - h)].reduce((a, c) => (over(c) < over(a) - 1 ? c : a))
    box.style.left = `${at[0]}px`
    box.style.top = `${at[1]}px`
    box.style.bottom = 'auto'
  }
  const freeFrames = (whole = $('minimap').classList.contains('whole')) => {
    const W = cam.w, H = cam.h
    const box = (id: string) => { const e = document.getElementById(id); return e && !e.hidden && e.getClientRects().length ? e.getBoundingClientRect() : null }
    const top = box('top'), panel = box('details'), pin = box('pinned'), mini = box('minimap'), hello = box('welcome')
    const t = Math.max(top?.bottom ?? 0, box('journey')?.bottom ?? 0) + 8
    const d = $('details'), sheetMode = matchMedia(SHEET).matches
    const sheet = panel && sheetMode ? { top: d.classList.contains('collapsed') ? H - (d.querySelector<HTMLElement>(':scope > .d-grip')?.offsetHeight ?? 56) : d.classList.contains('full') ? H / 2 : panel.top } : null
    const columns = [panel, pin].filter((p): p is DOMRect => !!p && !sheetMode && p.left < W)
    const right = columns.length ? Math.min(...columns.map(p => p.left)) - 12 : W
    const bottom = Math.min(sheet ? sheet.top - 12 : H - 28, hello && narrowIntro() && hello.top > H / 2 ? hello.top - 12 : Infinity)
    const over = mini && mini.left < W && !whole ? mini : null
    const frames: [number, number, number, number][] = [[0, t, right, over ? over.top - 8 : bottom]]
    if (over) frames.push([0, t, Math.min(right, over.left - 8), bottom])
    // The lens legend stands over the map at the top right: a frame it reaches into steps below it or
    // left of it, whichever leaves more room (a phone: below; a wide window: left).
    const lg = document.querySelector<HTMLElement>('.lens-legend'), g = lg && !lg.hidden && lg.getClientRects().length ? lg.getBoundingClientRect() : null
    return g ? frames.map(([l, tt, r, b]): [number, number, number, number] => {
      if (g.left >= r || g.right <= l || g.top >= b || g.bottom <= tt) return [l, tt, r, b]
      const under: [number, number, number, number] = [l, Math.max(tt, g.bottom + 8), r, b], beside: [number, number, number, number] = [l, tt, Math.min(r, g.left - 8), b]
      const area = (f: number[]) => Math.max(0, f[2] - f[0]) * Math.max(0, f[3] - f[1])
      return area(under) >= area(beside) ? under : beside
    }) : frames
  }
  // `m`: a live update moving `w0` into place. A container that was open before it has a scale of
  // its own all the way; one opening from nothing (a card becoming a container) has a near-zero one
  // halfway, so it takes the scale it ends with, in proportion to its size now.
  const frameFor = (i: number, w0: World = world, m: typeof morph = null) => {
    const r = w0.rect, W = cam.w, H = cam.h
    const scaleOf = (k: number) => (!m || m.wasOpen[k] ? openScale(w0, k) : openScale(m.to, k) * (r[k * 4 + 2] / m.to.rect[k * 4 + 2]))
    const frames = freeFrames(i === 0)
    // The whole landscape takes about four fifths of its frame, a margin round it saying it is all there is.
    const fill = i === 0 ? 0.82 : tree.children[i].length ? 0.9 : 0.4
    // The whole map frames what is drawn on it, its cards, not the empty room its layout left round them.
    let x0 = r[i * 4], y0 = r[i * 4 + 1], w = r[i * 4 + 2], h = r[i * 4 + 3]
    if (i === 0 && tree.children[0].length) {
      const k = tree.children[0], x1 = Math.max(...k.map(c => r[c * 4] + r[c * 4 + 2])), y1 = Math.max(...k.map(c => r[c * 4 + 1] + r[c * 4 + 3]))
      x0 = Math.min(...k.map(c => r[c * 4])); y0 = Math.min(...k.map(c => r[c * 4 + 1])); w = x1 - x0; h = y1 - y0
    }
    // A crowded level framed with a margin can come out too small to open: it uses the margin, up
    // to filling its frame, so its children are drawn with their names.
    const opens = i > 0 && tree.children[i].length ? (OPEN_A + 12) / (CARD_W * scaleOf(i)) : 0
    let best = { z: 0, x: 0, y: 0 }
    // A container too crowded to open even filling the screen (a phone, a level of many cards) is
    // framed at the zoom where its cards are open and named, from its top-left corner: a pan away
    // from the rest, rather than a closed card that no tap opens.
    const full = opens ? (OPEN_B + 6) / (CARD_W * scaleOf(i)) : 0
    {
      const [l, tt, rr, bb] = frames[0], fw = Math.max(40, rr - l), fh = Math.max(40, bb - tt)
      if (full && opens > Math.min(fw / w, fh / h)) {
        // The cards, not the container's padding: centred on an axis where they fit, from their
        // first row and column where they do not. The container's own header stays in view above.
        const kids = tree.children[i]
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (const k of kids) { x0 = Math.min(x0, r[k * 4]); y0 = Math.min(y0, r[k * 4 + 1]); x1 = Math.max(x1, r[k * 4] + r[k * 4 + 2]); y1 = Math.max(y1, r[k * 4 + 1] + r[k * 4 + 3]) }
        // From the container's own top: its whole header, title and kind, below the bar (half of it went under).
        y0 = Math.min(y0, r[i * 4 + 1])
        const z = full, cw = x1 - x0, ch = y1 - y0, m = 12 / z
        const x = cw * z + 24 <= fw ? x0 + cw / 2 - ((l + rr) / 2 - W / 2) / z : x0 - m - (l - W / 2) / z
        const y = ch * z + 8 <= fh ? y0 + ch / 2 - ((tt + bb) / 2 - H / 2) / z : y0 - (tt + 4 - H / 2) / z
        return { z, x, y }
      }
    }
    for (const [l, tt, rr, bb] of frames) {
      const fw = Math.max(40, rr - l), fh = Math.max(40, bb - tt)
      const whole = Math.min(fw / w, fh / h)
      const z = Math.min(whole, Math.max(fill * whole, opens))
      if (z <= best.z) continue
      // The target's centre goes to the frame's centre.
      best = { z, x: x0 + w / 2 - ((l + rr) / 2 - W / 2) / z, y: y0 + h / 2 - ((tt + bb) / 2 - H / 2) / z }
    }
    return best
  }
  /**
   * A live update moving into place (swapModel, stepMorph). With nothing framed, the camera moves
   * from cam0 to cam1 with what it shows, until the reader moves it (handsOff).
   */
  // e: its eased progress. wasOpen: per card, whether it was a container already before the update (frameFor).
  // gap: how far the camera stood from its framing as the move began (the new version may frame it
  // otherwise: a container emptied fits where it did not), closed by the end; for that framing only.
  let morph: { t0: number; dur: number; e: number; from: { rect: Float64Array; content: Float64Array }; to: World; wasOpen: Uint8Array; cam0: [number, number, number]; cam1: [number, number, number]; handsOff: boolean; gap: { of: Intent; d: [number, number, number] } | null } | null = null
  /**
   * What the reader asked to see: a card (by id, since a live update may number the cards anew),
   * the whole map, several cards framed together (a problem's two ends, an arrow, a comparison:
   * frameCards), or nothing framed: a camera they moved by hand, or one a jump left somewhere no
   * framing names (Back, a feature). The camera follows a framing wherever it is worked out again:
   * a resize, the bar settling, the map laid out again, a live update moving into place (each step
   * of it, a repeated update included), and a flight to it under way. It ends only when the reader
   * moves the camera themselves (Camera.onHand) or asks for something else. Cards the map already
   * showed when they were asked for (showCards) are framed where they stood: `still` names the free
   * frame and layout that was in (frameKey), and the camera stays until those change. A leaf the
   * map ends at, asked for as the place to be in (`rest`: a link's `in`), is framed as the wheel rests
   * on it (leaf.ts), a place the breadcrumb names, not a card looked at from its parent.
   */
  type Intent = { kind: 'card'; id: string } | { kind: 'rest'; id: string } | { kind: 'whole' } | { kind: 'cards'; ids: string[]; still: string | null } | { kind: 'free' }
  let intent: Intent = { kind: 'free' }
  /** The card the reader asked to see, in the current tree: 0 for the whole map, -1 for none. */
  const intended = () => (intent.kind === 'whole' ? 0 : intent.kind === 'card' || intent.kind === 'rest' ? tree.byId.get(intent.id) ?? -1 : -1)
  cam.onHand = () => { intent = { kind: 'free' }; if (morph) morph.handsOff = true }
  /** A camera to fly to or set: its centre and zoom, and for cards framed together the hold that keeps them drawn there. */
  type Framing = { x: number; y: number; z: number; hold?: { ends: number[]; k: number } }
  /**
   * The camera that frames several cards together in the largest free frame below the place's held
   * tab, no closer than any one of them alone: all of them, and the route between two, whole inside
   * it, however far apart they stand. Where that is further out than their containers open (a phone,
   * 200%, cards at opposite corners), the framing holds those containers open (render.ts hold), so
   * each card is still drawn as itself and named, rather than favouring one and losing the other.
   */
  const cardBox = (n: number) => { const r = world.rect; return [r[n * 4], r[n * 4 + 1], r[n * 4] + r[n * 4 + 2], r[n * 4 + 1] + r[n * 4 + 3]] }
  /** The zoom from which cards are drawn as themselves, their arrows ending at them: each one's parent half open (render.ts rep()). */
  const drawnFrom = (nodes: number[]) => {
    let least = 0
    for (const n of nodes) for (let c = tree.parent[n]; c > 0; c = tree.parent[c]) least = Math.max(least, ((OPEN_A + OPEN_B) / 2 + 6) / (CARD_W * openScale(world, c)))
    return least
  }
  /** The route drawn between two cards, every bend of it: none for one card or several. */
  const routeOf = (nodes: number[]) => (nodes.length === 2 ? renderer.router.route(nodes[0], nodes[1]) ?? [] : [])
  const frameCards = (nodes: number[]) => {
    const r = world.rect, box = cardBox
    const most = Math.min(...nodes.map(n => frameFor(n).z))
    const least = drawnFrom(nodes)
    const route = routeOf(nodes)
    // The part they share keeps its top-left corner, where its name is, in view: past it, its name
    // would be held over the top of the frame, on the cards themselves.
    const home = nodes.reduce((a, n) => tree.lca(a, n))
    const at = home > 0 && !nodes.includes(home) ? [r[home * 4], r[home * 4 + 1]] : []
    // Clear of the minimap, which shows once the view lands. Worked out from the map and the panels
    // alone, so a resize and back frames them as before.
    const f = freeFrames(false).map(fr => frameAll(nodes.map(box), [...route, ...at], fr, cam.w, cam.h, most, least)).reduce((a, c) => (c.z > a.z ? c : a))
    return { x: f.x, y: f.y, z: f.z, hold: { ends: nodes, k: f.hold } }
  }
  /**
   * Flies to cards framed together, each drawn as itself (frameCards), once the panel has settled
   * (a phone's sheet opens with an arrow), so the frame keeps clear of it.
   */
  const flyToCards = (nodes: number[]) => {
    const asked: Intent = { kind: 'cards', ids: nodes.map(n => tree.els[n].id), still: null }
    intent = asked
    queueMicrotask(() => { const f = intent === asked && framed(); if (f) flyFrame(f) })
  }
  /** Flies to a framing (centre and zoom, and cards framed together's hold), as the page steering the camera. */
  const flyFrame = (f: Framing) => {
    renderer.hold = f.hold ?? null
    const vw = cam.w / f.z, vh = cam.h / f.z
    cam.steer(() => cam.flyTo(f.x - vw / 2, f.y - vh / 2, vw, vh, now(), 1))
  }
  /** Flies to card i (0: the whole map), which becomes what the reader asked to see. */
  const fit = (i = 0) => {
    const f = frameNow(i)
    if (i === 0) renderer.wholeZ = f.z
    flyFrame(f)
    intent = i > 0 ? { kind: 'card', id: tree.els[i].id } : { kind: 'whole' }
  }
  /**
   * Frames card i at once, no flight (on load), and it becomes what the reader asked to see; `place`:
   * as the place to be in, so a leaf the map ends at rests framed as the wheel left it.
   */
  const setFrame = (i: number, place = false) => {
    intent = i > 0 ? { kind: place && restsAtLeaf(tree, i) ? 'rest' : 'card', id: tree.els[i].id } : { kind: 'whole' }
    reframe()
  }
  const setWhole = () => setFrame(0)
  /**
   * The framing of card i now. During a live update's move, framings are worked out only for the
   * layouts it runs between (halfway, a container's framing would switch from crowded to roomy in
   * one frame, or open from nothing): how each frames the card, relative to the card (offset and
   * on-screen size in card widths), is blended by the move's progress and laid on the card where it is.
   */
  const frameNow = (i: number) => {
    const m = morph
    if (!m) return frameFor(i)
    const rel = (f: { x: number; y: number; z: number }, r: Float64Array) => { const w = r[i * 4 + 2]; return [(f.x - r[i * 4] - w / 2) / w, (f.y - r[i * 4 + 1] - r[i * 4 + 3] / 2) / w, f.z * w] }
    const end = frameFor(i, m.to), b = rel(end, m.to.rect)
    // A card that grows from nothing (added) is framed throughout as it ends. Sizes are compared with
    // zero itself: deep in a map a card a screen wide is 1e-10 world units across.
    const a = m.from.rect[i * 4 + 2] > 0 ? rel(frameFor(i, { ...m.to, ...m.from }, m), m.from.rect) : b
    const r = world.rect, w = r[i * 4 + 2], e = m.e
    if (!(w > 0)) return end
    const ox = a[0] + (b[0] - a[0]) * e, oy = a[1] + (b[1] - a[1]) * e, s = Math.exp(Math.log(a[2]) + (Math.log(b[2]) - Math.log(a[2])) * e)
    return { x: r[i * 4] + w / 2 + ox * w, y: r[i * 4 + 1] + r[i * 4 + 3] / 2 + oy * w, z: s / w }
  }
  /**
   * The framing of what the reader asked to see, for the map and the screen as they are now: null
   * when nothing is framed (the camera is the reader's) or every card asked for is gone.
   */
  const framed = (): Framing | null => {
    // Clear of the minimap, as the wheel rests it: it shows once the view lands, never counted as the whole map.
    if (intent.kind === 'rest') { const i = intended(); return i > 0 ? leafRest(world.rect.subarray(i * 4, i * 4 + 4), freeFrames(false)[0], cam.w, cam.h) : null }
    if (intent.kind !== 'cards') { const i = intended(); return i < 0 ? null : frameNow(i) }
    const nodes = intent.ids.map(id => tree.byId.get(id) ?? -1).filter(n => n > 0)
    if (!nodes.length) return null
    // Cards the map showed where they stood when asked for: they stay there while the free frame
    // and the layout do; once either changes (a resize, a panel, the map laid out again), there too
    // if the camera as it now is still shows them whole (composed), else framed as any cards are.
    if (intent.still != null) {
      const key = frameKey()
      if (key !== intent.still) intent.still = drawnFrom(nodes) <= cam.z && composed(nodes.map(cardBox), routeOf(nodes), freeFrames(false), cam) ? key : null
      if (intent.still != null) return { x: cam.x, y: cam.y, z: cam.z }
    }
    return frameCards(nodes)
  }
  /** What a framing is worked out from besides the map: the screen, the free frames, the layout's shape. */
  const frameKey = () => JSON.stringify([cam.w, cam.h, freeFrames(false), rootAspect])
  /**
   * Whether the map shows cards together as they are now drawn: each drawn as itself, nine tenths in
   * view with its name, below the bars and the place's held tab and clear of the panels, and between
   * two, the route's every bend and the middle of every stretch, where its label goes (composed).
   * The minimap, a corner over the map, counts as covering only what it covers.
   */
  const cardsShown = (nodes: number[]) => {
    const frames = freeFrames(true).map(([l, top, r, b]): Frame => [l, Math.max(top, renderer.clipTop), r, b])
    const seen = (r: [number, number, number, number] | null, k: number) => !!r && Math.max(...frames.map(f => shareIn(r, f))) >= k
    return nodes.every(i => renderer.rep(i) === i && seen(renderer.nameRect(i), 0.99)) && composed(nodes.map(cardBox), routeOf(nodes), frames, cam)
  }
  /**
   * Shows cards together, the contract every way into a relation keeps (a folded wire, a key
   * stepping to what the selection uses): the camera stays when the map already shows them
   * (cardsShown), else flies to them framed together (flyToCards). Either way they are what the
   * reader asked to see from then on, framed again as the screen or the panels change.
   */
  const showCards = (nodes: number[]) => {
    if (!cardsShown(nodes)) return flyToCards(nodes)
    intent = { kind: 'cards', ids: nodes.map(n => tree.els[n].id), still: frameKey() }
    renderer.hold = null
  }
  /**
   * Works the camera out again from what the reader asked to see, for the map and the screen as
   * they are now: set there, or a flight under way sent there. False when nothing is framed (the
   * camera is the reader's) or what was asked for is gone.
   */
  const reframe = () => {
    const f = framed()
    if (!f) return false
    renderer.hold = f.hold ?? null
    const i = intended()
    if (i === 0) renderer.wholeZ = f.z
    cam.steer(() => {
      if (cam.aim(f.x, f.y, f.z)) return
      // During a move, the gap it began with, closing as it goes: no jump when the new version frames the card otherwise.
      const g = morph?.gap?.of === intent ? morph.gap.d : null, k = g ? 1 - morph!.e : 0
      // A container open before the move stays open through it, at its opening scale now (render.ts draws its cards from there).
      const open = i > 0 && morph && morph.wasOpen[i] && tree.children[i].length ? (OPEN_A + 12) / (CARD_W * openScale(world, i)) : 0
      cam.set(f.x + (g ? g[0] * k : 0), f.y + (g ? g[1] * k : 0), Math.max(open, f.z * (g ? Math.exp(g[2] * k) : 1)))
    })
    return true
  }
  /**
   * The panels over the map changed (a phone's sheet opened, the code reader closed): the card the
   * reader asked to see is framed again for them, a flight or a live update's move to it sent there,
   * else flown to if that framing is elsewhere.
   */
  const refit = () => {
    const f = framed()
    if (!f) return
    if (cam.flying || morph) { reframe(); return }
    if (Math.hypot(f.x - cam.x, f.y - cam.y) * cam.z > 1 || Math.abs(f.z / cam.z - 1) > 1e-3) {
      if (intended() === 0) renderer.wholeZ = f.z
      flyFrame(f)
    }
  }
  const resize = () => {
    const z0 = cam.z
    cam.resize(app.screen.width, app.screen.height)
    // A live update moving a free camera scales its path with the window, as the camera did.
    // The gap a framing's move began with was to the old screen's framing: on this one it is framed as it is.
    if (morph) { const k = cam.z / z0; morph.cam0[2] *= k; morph.cam1[2] *= k; morph.gap = null }
    measureHud()
    // The whole map's zoom on this screen, which says when you are at the whole map (breadcrumb).
    renderer.wholeZ = frameFor(0).z
    reframe()
    reshape()
  }
  /** Lays the whole map out again once the stage's shape has changed by more than a seventh and settled. */
  let reshaping: ReturnType<typeof setTimeout> | undefined, relaying = false
  /** Live updates being laid out: a relayout waits for them, and they for nothing. */
  let swapping = 0
  const reshape = () => {
    clearTimeout(reshaping)
    reshaping = setTimeout(() => void relayout(), 300)
  }
  /**
   * A new shape for the stage lays out only the whole map's own level again, in place: the model,
   * the selection and the panel (an arrow being inspected) stay. The reader stays where they were:
   * on what they asked to see (a card, the whole map), framed again; else on the selection, or
   * the card at the screen's centre.
   */
  const relayout = async () => {
    const next = stageAspect()
    if (Math.abs(Math.log(next / rootAspect)) < Math.log(1.15)) return
    // A live update or another relayout in flight: try again once it is done.
    if (morph || relaying || swapping) return reshape()
    relaying = true
    const before = tree
    rootAspect = next
    try {
      const nextJobs = layoutJobs(tree, coupling, rootAspect)
      const { reused, rerun } = reuseLayouts(tree, jobs, local, tree, nextJobs)
      const fresh = rerun.length ? await runLayout(rerun) : new Map<number, LocalLayout>()
      // A live update replaced the model meanwhile: it was laid out for this shape already.
      if (tree !== before) return
      jobs = nextJobs
      local = new Map([...reused, ...fresh])
      // The card the camera is about: where a flight under way is going (a card picked, a crumb,
      // Enter), else the selection, else the card at the screen's centre.
      const r = world.rect, dest = cam.destination
      const deepestAt = (wx: number, wy: number) => {
        for (let cur = 0; ;) {
          const next = tree.children[cur].find(k => wx >= r[k * 4] && wy >= r[k * 4 + 1] && wx <= r[k * 4] + r[k * 4 + 2] && wy <= r[k * 4 + 1] + r[k * 4 + 3])
          if (next == null) return cur
          cur = next
        }
      }
      const anchor = dest ? deepestAt(dest[0], dest[1]) : renderer.selected > 0 ? renderer.selected : renderer.pick(cam.w / 2, cam.h / 2)
      const a = anchor * 4, [ax, ay, aw] = [r[a], r[a + 1], r[a + 2]]
      const placed = placeWorld(tree, local)
      world.rect.set(placed.rect)
      world.content.set(placed.content)
      world.local = local
      renderer.router.reset()
      // What the reader asked to see is framed again in the new layout, or a flight to it sent
      // there; a camera that is theirs moves with that card, a flight or a wheel zoom under way included.
      if (!reframe() && anchor > 0) cam.remap(ax, ay, r[a], r[a + 1], r[a + 2] / aw)
      renderer.wholeZ = frameFor(0).z
    } finally { relaying = false }
  }
  // Where the panels over the map are, so chips and labels keep off them: measured again on a timer,
  // since the details panel opens and closes and layout settles after the first frame.
  const measureHud = () => {
    // Both legends: the arrows' at the foot, the lens's under the bar.
    renderer.hud = ['stats', 'minimap', 'help', 'details', 'pinned', 'arrows', 'lens-legend', 'zoombar', 'thumb-back'].map(id => { const e = document.getElementById(id) ?? document.querySelector(`.${id}`); const r = e && !e.hidden ? e.getBoundingClientRect() : null; return r ? [r.x, r.y, r.width, r.height] : [0, 0, 0, 0] })
    // Where a relation's pinned names may stand (render.ts drawSubject): clear of the bar, the panels and the minimap.
    renderer.free = freeFrames()
  }
  cam.resize(app.screen.width, app.screen.height)
  setWhole()
  // Pixi applies a window resize a frame later; reading the screen before that keeps the old
  // size, and everything outside it is culled as off-screen.
  app.renderer.on('resize', resize)
  // The bar wraps on a phone: what sits under it (the reader, the lens legend) follows its height.
  // Investigations (investigate.ts): the journey bar under the top bar, and what they draw on the map.
  const inv = new Investigations({
    tree: () => tree, renderer: () => renderer, cam, now, view, modelName, reducedMotion: () => reduced.matches,
    problems: () => problems, problemAt: () => problemAt, problemShown: () => problemShown(), openProblem: k => openProblem(k),
    closeProblem: () => { if (problemShown()) pickEdge(null) },
    remark: () => { marked = ''; markProblems() },
    lens: () => renderer.lens?.name ?? null, setLens: n => setLens(n),
    select: i => controls.goSelect(i), inspect: (a, b) => actions.inspect(a, b),
    openArrow: (a, b) => {
      controls.leave()
      actions.inspect(a, b)
      // Named by the cards themselves, as an open problem's: the frame flown to shows them, whatever stood for them before.
      renderer.edge = { s: a, t: b }
      flyToCards([a, b])
    },
    frame: nodes => { controls.leave(); flyToCards(nodes) },
    requests: () => (view === 'requests' ? raw : other), cardOf: (p, near) => cardOf(p, near),
    // The stop and the request it is on: a stop outside the endpoint (the caller) says the request too.
    requestsHref: (at, req, from) => placeUrl(`?model=${encodeURIComponent(modelName)}&view=requests`, { at, req: at === req ? null : req, from: from === at ? null : from }),
    toast: (s, hint) => controls.toast.show(s, hint), announce: s => { $('announce').textContent = s },
  })
  new ResizeObserver(() => {
    const h = $('top').getBoundingClientRect().height, jh = inv.bar.height
    document.documentElement.style.setProperty('--bar', `${h}px`)
    document.documentElement.style.setProperty('--journey', `${jh}px`)
    // Sticky titles and chips keep below the journey bar too.
    setSafeTop(jh ? h + jh + 8 : h)
    // A bar that wraps to another row, or unwraps once the views are listed, changes the stage:
    // what was framed (the whole map, or the card a link opened at) is framed again for it while you have not moved.
    if (morph) morph.gap = null
    reframe()
    reshape()
  }).observe($('top'))
  // The journey bar appearing, wrapping or going changes the room under the bar the same way. Only
  // its height counts: its width follows the page (closing the reader), and reframing then would
  // nudge a camera that was just set back exactly.
  let journeyH = -1
  new ResizeObserver(() => {
    const h = $('top').getBoundingClientRect().height, jh = inv.bar.height
    if (jh === journeyH) return
    journeyH = jh
    document.documentElement.style.setProperty('--journey', `${jh}px`)
    setSafeTop(jh ? h + jh + 8 : h)
    reframe()
    // A followed wire starts under the bar: the bar arriving after it opened (a link) moves its top.
    wire.place()
  }).observe(inv.bar.el)

  // Whether the last input was a key (focus rings show) or a pointer (they need not).
  addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === ' ') document.body.classList.add('kbd') }, true)
  addEventListener('pointerdown', () => document.body.classList.remove('kbd'), true)

  // Selection: click a card to focus its relations; the panel lists them, each a jump.
  const details = $('details')
  /**
   * On a phone the panel is a bottom sheet with three heights: folded to its head, half the
   * screen, and full. The head stays on top as it scrolls: what it holds (while folded), the way in
   * (Read code, Enter: the panel's own primary button, never scrolled away), raise and lower, and
   * Close. Dragging the head moves the sheet, settling on the nearest height. A selection opens it;
   * the outline keeps the height it had. Folded, everything below the head is hidden from pointer,
   * Tab and screen reader alike, so a tap on the head never lands on a row that slid under it.
   */
  type SheetPos = 'collapsed' | 'half' | 'full'
  const SHEET_POS: SheetPos[] = ['collapsed', 'half', 'full']
  /** How the sheet stood when a followed wire folded it (followWire), to give back when the wire folds up; null when the wire did not fold it. */
  let sheetBeforeWire: SheetPos | null = null
  let focusInPanel = false
  details.addEventListener('focusin', () => { focusInPanel = true })
  details.addEventListener('focusout', ev => { if (!details.contains(ev.relatedTarget as Node | null)) focusInPanel = false })
  const sheetPos = (): SheetPos => (details.classList.contains('collapsed') ? 'collapsed' : details.classList.contains('full') ? 'full' : 'half')
  const setSheetPos = (pos: SheetPos) => {
    // A sheet that changes height changes the map's room: what was framed is framed again in it.
    if (pos !== sheetPos() && matchMedia(SHEET).matches) requestAnimationFrame(refit)
    details.classList.toggle('collapsed', pos === 'collapsed')
    details.classList.toggle('full', pos === 'full')
    details.style.maxHeight = ''
    const g = details.querySelector<HTMLElement>(':scope > .d-grip')
    if (g) {
      g.querySelector('.d-grip-title')!.setAttribute('aria-expanded', String(pos !== 'collapsed'))
      g.querySelector<HTMLButtonElement>('.d-grip-up')!.disabled = pos === 'full'
      g.querySelector<HTMLButtonElement>('.d-grip-down')!.disabled = pos === 'collapsed'
    }
    measureHud()
  }
  /** Open (half, or full if it was full) or folded. */
  const setSheet = (open: boolean) => setSheetPos(open ? (sheetPos() === 'full' ? 'full' : 'half') : 'collapsed')
  const step = (d: 1 | -1) => setSheetPos(SHEET_POS[Math.max(0, Math.min(2, SHEET_POS.indexOf(sheetPos()) + d))])
  /** What the panel held at its last redraw, so the outline keeps its height across redraws. */
  let heldKind = ''
  const addGrip = () => {
    if (details.hidden || details.firstElementChild?.classList.contains('d-grip')) return
    const kind = details.querySelector('.d-kind')?.textContent ?? '', title = details.querySelector('h2')?.textContent ?? ''
    const button = (cls: string, text: string, label: string) => { const b = document.createElement('button'); b.className = cls; b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label); b.title = label; return b }
    const g = document.createElement('div')
    g.className = 'd-grip'
    const name = button('d-grip-title', '', `${title}: show or fold the panel`)
    name.append(Object.assign(document.createElement('b'), { textContent: title }), Object.assign(document.createElement('span'), { textContent: kind }))
    name.setAttribute('aria-controls', 'details')
    name.onclick = () => setSheet(sheetPos() === 'collapsed')
    g.append(name)
    const primary = details.querySelector<HTMLButtonElement>('.d-actions button.primary')
    if (primary) {
      const act = button('d-grip-act', primary.textContent ?? '', primary.textContent ?? '')
      act.onclick = () => primary.click()
      g.append(act)
    }
    const up = button('d-grip-up', '▴', 'Raise the panel'), down = button('d-grip-down', '▾', 'Lower the panel'), close = button('d-grip-close', '✕', 'Close the panel')
    up.onclick = () => step(1)
    down.onclick = () => step(-1)
    close.onclick = () => closePanel()
    g.append(up, down, close)
    // A press on the head itself (not on one of its buttons) shows or folds it, as its name does.
    g.addEventListener('click', e => { if (e.target === g) setSheet(sheetPos() === 'collapsed') })
    dragSheet(g)
    const wasFocused = focusInPanel && !details.contains(document.activeElement)
    const isOutline = details.classList.contains('outline')
    details.prepend(g)
    // The outline keeps its height across redraws, and comes back folded when a selection is put
    // down, so the map is clear for the next pick; opened from the bar it opens at half. A followed
    // wire has the screen: the arrow it was opened from stays folded to its head.
    setSheetPos(wire.isOpen ? 'collapsed' : isOutline && heldKind === 'outline' ? sheetPos() : isOutline && heldKind === 'other' ? 'collapsed' : sheetPos() === 'full' ? 'full' : 'half')
    heldKind = isOutline ? 'outline' : 'other'
    // A redraw of a folded sheet would drop focus to the page: it goes to the new head.
    if (wasFocused && details.classList.contains('collapsed')) name.focus({ preventScroll: true })
  }
  /** Dragging the head moves the sheet with the finger; let go, it settles on the nearest height. */
  const dragSheet = (g: HTMLElement) => {
    let from: { y: number; h: number; id: number } | null = null
    // A drag that starts on the name is a drag: the press that ends it does not also fold the sheet.
    let dragged = false
    g.addEventListener('click', e => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault() } }, true)
    g.addEventListener('pointerdown', e => {
      dragged = false
      if ((e.target as Element).closest('button:not(.d-grip-title)')) return
      from = { y: e.clientY, h: details.getBoundingClientRect().height, id: e.pointerId }
      g.setPointerCapture(e.pointerId)
    })
    g.addEventListener('pointermove', e => {
      if (!from || e.pointerId !== from.id || Math.abs(e.clientY - from.y) < 6) return
      details.classList.remove('collapsed', 'full')
      details.style.maxHeight = `${Math.max(56, Math.min(innerHeight - ($('top').offsetHeight + 8), from.h + from.y - e.clientY))}px`
    })
    const end = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const moved = Math.abs(e.clientY - from.y)
      from = null
      if (moved < 6) { details.style.maxHeight = ''; return }
      dragged = true
      const h = details.getBoundingClientRect().height, full = innerHeight - $('top').offsetHeight - 8
      const near = ([[56, 'collapsed'], [innerHeight * 0.5, 'half'], [full, 'full']] as [number, SheetPos][]).sort((a, b) => Math.abs(a[0] - h) - Math.abs(b[0] - h))[0][1]
      setSheetPos(near)
      requestAnimationFrame(refit)
    }
    g.addEventListener('pointerup', end)
    g.addEventListener('pointercancel', end)
  }
  new MutationObserver(addGrip).observe(details, { childList: true })
  // Focus taken elsewhere (search, the map) cancels a problem row's pending return of focus.
  addEventListener('focusin', e => { if (!details.contains(e.target as Node)) problemFocus = null })
  // So does the reader's own Tab or press on the way there.
  addEventListener('keydown', e => { if (e.key === 'Tab') problemFocus = null }, true)
  addEventListener('pointerdown', () => { problemFocus = null }, true)
  let controls: ReturnType<typeof installControls>
  /**
   * How far the wheel may zoom in at a screen point: a file until its code reads at full size across
   * the view (or, with no code to show, to a screen and a half); a leaf with no file until it rests framed
   * among its siblings (leaf.ts); empty space in a card until that card is a screen and a half wide, so a
   * wheel on a gutter never dives into nothing. Pointing at a card inside goes on.
   */
  const zoomLimit = (sx: number, sy: number) => {
    const i = renderer.pick(sx, sy)
    const rest = (k: number) => leafRest(world.rect.subarray(k * 4, k * 4 + 4), freeFrames()[0], cam.w, cam.h).z
    if (restsAtLeaf(tree, i)) return rest(i)
    if (i > 0 && !tree.children[i].length) {
      const room = code.room(i)
      if (room) return cam.z * room
    }
    // Empty space in a container: on until its smallest card is most of a screen wide (a leaf that
    // ends the map, until it would rest), so the wheel never strands you in a gap, yet always reaches
    // readable names.
    const c = Math.max(0, i), kids = tree.children[c]
    const reach = kids.length ? Math.max(...kids.map(k => (restsAtLeaf(tree, k) ? rest(k) : (cam.w * 0.6) / world.rect[k * 4 + 2]))) : (cam.w * 0.6) / world.rect[c * 4 + 2]
    return Math.max((cam.w * 1.5) / world.rect[c * 4 + 2], reach)
  }
  /** How far the wheel may zoom out: a little past the whole landscape. */
  const zoomFloor = () => 0.5 * Math.min((cam.w * 0.92) / world.rect[2], (cam.h * 0.92) / world.rect[3])
  /**
   * The card showing a file, nearest element `near`: in the Requests view one file is a step of
   * many endpoints, and a line cited in this endpoint opens in this endpoint's card.
   */
  const cardOf = (path: string, near: number) => {
    let best = -1, depth = -1
    for (let i = 1; i < tree.size; i++) {
      if (tree.els[i].metadata?.path !== path) continue
      const d = near > 0 ? tree.depth[tree.lca(i, near)] : 0
      if (d > depth) { best = i; depth = d }
    }
    return best
  }
  /** Where a card's own code starts: the part of the file it stands for, else its first line. */
  const startOf = (i: number) => Number(tree.els[i].metadata?.span?.split('-')[0]) || 1
  const reader = new Reader()
  /** Where a file read in place was opened from: the camera to return to, and its card. */
  let readFrom: { i: number; cam: [number, number, number] } | null = null
  /** What opened the reader (a Read file, Read code, a row): putting it down returns focus there. */
  let readOpener: HTMLElement | null = null
  /**
   * The history entry that is the reader's, -1 when there is none (it came with a jump, or a link
   * opened the visit). The reader is a place: Back closes it, and putting it down (Back to
   * map, Esc) goes back off that entry the same way, so Back after it does not open it again.
   */
  let readEntry = -1
  // Closed, the panels it hid come back (a phone's sheet): what the reader asked to see is framed for
  // them. Read in place, the map returns exactly where it was, the line last read where the reader left it.
  reader.onClose = (at, how, path) => {
    document.body.classList.remove('reading'); $('stage').inert = false
    const from = how === 'away' ? null : readFrom, opener = readOpener, entry = readEntry
    readFrom = null; readOpener = null; readEntry = -1
    code.press(0)
    if (how === 'dismiss' && entry >= 0 && places.k === entry) places.back()
    // Put down where opening it added no place (it came with a jump or a link): the address stops naming the file.
    else if (how === 'dismiss') places.update(controls.view())
    // Back where it was opened (left for another place, focus goes there): a followed wire's Read file
    // for the file read, by Back and Forward too; else the control that opened it; else the map.
    if (how !== 'away') {
      const panes = wire.isOpen ? [...wire.root.querySelectorAll<HTMLElement>('.w-pane')] : []
      const cited = panes.find(p => p.querySelector('.w-where')?.textContent?.startsWith(`${path}:`))?.querySelector<HTMLElement>('.w-read:not([hidden])')
      const back = cited ?? (opener?.isConnected && opener.checkVisibility() ? opener : null) ?? (wire.isOpen ? wire.root.querySelector<HTMLElement>('.w-read:not([hidden])') : app.canvas)
      back?.focus({ preventScroll: true })
    }
    if (wire.isOpen) return
    requestAnimationFrame(() => {
      refit()
      if (!from) return
      cam.stop()
      cam.set(...from.cam)
      // The line last read where the reader left it, or just above a sheet the panel now opens over it.
      const sheet = !details.hidden && innerWidth < 1100 ? details.getBoundingClientRect().top : innerHeight
      if (at) code.pin(from.i, at.line, Math.min(at.y, sheet - READ_LH * 3) - app.canvas.getBoundingClientRect().top)
    })
  }
  /**
   * The reader has opened: by the reader's own hand (not a link, nor the browser's Back or Forward)
   * it is a new place, unless it came with a jump that made one already. `before`: the view it opened over.
   */
  const readerOpened = (before: View, opener: Element | null, restoring: boolean, jumped: boolean) => {
    document.body.classList.add('reading')
    // Opened by Back or Forward (or a link), the current entry is the reader's own: putting it down leaves it all the same.
    if (restoring) { readEntry = places.k > 0 ? places.k : -1; return }
    readOpener = opener instanceof HTMLElement && opener !== document.body && !opener.closest('.reader') ? opener : readOpener
    if (jumped) { readEntry = -1; return }
    const k = places.k
    places.record(before, controls.view())
    readEntry = places.k > k ? places.k : -1
  }
  /**
   * Reads card i's file at a line: the card is selected and framed among its neighbours, and its
   * code opens over the map in one scrolling column. Double-click, Enter, Read code and a cited
   * line all come here. Offered on the map (`here`: the caption names it), it is read in place: the
   * camera stays, the reader grows out of the reading column, and closing returns to that camera.
   * `restoring`: a link or the browser's Back or Forward opens it, and the place is already theirs.
   */
  const openCode = async (i: number, line: number, here: Offer | null, overWire = false, restoring = false) => {
    const path = tree.els[i]?.metadata?.path
    if (i <= 0 || !path) return
    const before = controls.view(), opener = document.activeElement
    let jumped = false
    code.press(0)
    if (here) {
      readFrom = { i, cam: [cam.x, cam.y, cam.z] }
      cam.stop()
      // Where the panel is a sheet over the map, selecting would cover the code being read.
      if (renderer.selected !== i && innerWidth >= 1100) select(i)
    // From a followed wire the reader opens over it and the map stays as it was, so closing returns to the wire.
    } else if (renderer.selected !== i && !overWire && !restoring) { controls.goSelect(i); jumped = true }
    // Fetching and preparing a big file takes a moment; say so at once.
    // The map under the reader takes no focus or keys while the code covers it.
    $('stage').inert = true
    const slow = setTimeout(() => controls.toast.show(`Opening ${path.split('/').pop()}:${line}`), 400)
    const src = await code.prepared(i)
    clearTimeout(slow)
    // "← back to POST /market/{id}/buy" goes to the endpoint it names, selected; Close and Esc stay on the file.
    // Resolved by id when pressed: a live update may have renumbered the cards meanwhile.
    const fileId = tree.els[i].id
    reader.onBack = () => {
      const f = tree.byId.get(fileId) ?? -1, p = f > 0 ? tree.parent[f] : -1
      if (p > 0) controls.goSelect(p)
      else if (p === 0) { select(-1); fit(0) }
    }
    // The column's place in screen px, as the reader measures itself.
    const c = app.canvas.getBoundingClientRect(), at = here?.at ?? null
    const from = at && { y: at.y + c.top, x: at.x + c.left, box: { x0: at.box.x0 + c.left, y0: at.box.y0 + c.top, x1: at.box.x1 + c.left, y1: at.box.y1 + c.top } }
    reader.open(path, tree.els[i].title, tree.els[tree.parent[i]].title, line, src, () => void openCode(i, line, null, overWire, true), from)
    readerOpened(before, opener, restoring, jumped)
  }
  /** Reads a cited file from a followed wire: its card's code, or a file the map shows nowhere from its uploaded source. */
  const readCited = (path: string, line: number, restoring = false) => {
    const e = wire.ends, j = cardOf(path, e ? e[0] : renderer.selected)
    if (j > 0) return void openCode(j, line, null, true, restoring)
    // A cited file the map shows nowhere (the dev server's route): read from its uploaded source all the same.
    const before = controls.view(), opener = document.activeElement
    void wireLines(path).then(src => {
      if (!src) return controls.toast.show(`The source of ${path} was not uploaded`)
      $('stage').inert = true
      reader.onBack = () => {}
      reader.open(path, path.split('/').pop()!, path.split('/').slice(-2, -1)[0] ?? '', line, { lines: splitLines(src.text), html: src.html, cited: new Map([[line, []]]), marks: new Map() }, () => {}, null)
      readerOpened(before, opener, restoring, false)
    })
  }
  /** The reader as a place names it (history): open that file at its line, or close it, recording nothing. */
  const restoreRead = (r: ReadPlace | null) => {
    if (!r) return reader.close('history')
    if (reader.reading?.path === r.path) return
    readCited(r.path, r.line, true)
  }
  /** A file's lines as markup for the wire view: the card's prepared lines when the map shows it, else coloured here. */
  const wireLines = async (path: string) => {
    const text = await actions.source(path)
    if (text == null) return null
    const j = cardOf(path, -1), src = j > 0 ? await code.prepared(j) : null
    if (src) return { html: src.html, text }
    const lines = splitLines(text), pad = String(lines.length).length, lang = langOf(path), state = { open: '' as const, close: '' }
    return { html: lines.map((l, k) => lineHtml(k + 1, pad, tokenize(l, lang, state as Parameters<typeof tokenize>[2]), false)), text }
  }
  /**
   * Following an arrow (wire.ts): its calls over the map's free frame, then a call's two ends in code.
   * The map under it does not move, so folding it up lands exactly where it was opened.
   */
  const wire: WireView = new WireView({
    tree: () => tree,
    frame: () => {
      const [l, t, r, b] = freeFrames()[0], s = $('stage').getBoundingClientRect()
      return [s.left + l + 8, s.top + t, s.left + r - 8, s.top + b]
    },
    rectOf: i => { const s = $('stage').getBoundingClientRect(), r = renderer.screenRectOf(i); return [s.left + r[0], s.top + r[1], r[2], r[3]] },
    lines: wireLines,
    read: (path, line) => readCited(path, line),
    go: j => { wire.close(false); controls.goSelect(j) },
    onChange: (from, to) => { const v = controls.view(); places.record({ ...v, wire: from }, { ...v, wire: to }); coachStep(to) },
    onCite: () => places.update(controls.view()),
    // Followed from an open problem between the same two cards: its calls as the problem's rule counts them.
    lens: (s, t, rels) => {
      const p = problemShown() ? problems!.list[problemAt] : null
      return p && ((p.a === s && p.b === t) || (p.a === t && p.b === s)) ? strandCounts(tree, p, rels) : null
    },
    // Folded up: the arrow stays in the panel, where Esc puts it down, and on the map in view.
    onClose: (s, t) => {
      // The sheet the wire folded comes back as it stood, before the map frames the relation in the room it leaves.
      if (sheetBeforeWire && matchMedia(SHEET).matches && !details.hidden) setSheetPos(sheetBeforeWire)
      sheetBeforeWire = null
      if (document.activeElement === document.body || !document.activeElement) focusHeading()
      showRelation(s, t)
    },
  })
  /**
   * A folded wire lands on a map that shows the relation it was about (showCards): both cards, each
   * drawn as itself and named, and the route between them, every bend and its label, in the free
   * frame. The map does not move when it already shows that (folding up lands where the wire opened);
   * when it does not (a link opened inside a part, a phone, 200%, a route bending past the screen's
   * edge) the two cards are framed together (frameCards), held open however far apart they stand.
   * Either way the pair is the camera's subject from then on, so a resize or a panel moving frames it
   * again: a link and the toolbar's Changes end on the same composition.
   * Not when the fold made way for something else: a card gone to, another arrow, a flight.
   */
  const showRelation = (s: number, t: number) => {
    const e = renderer.edge
    if (wire.isOpen || cam.flying || renderer.selected > 0 || !e || s <= 0 || t <= 0) return
    // The arrow in the panel is this one, or one rolled up from it (its ends stood for by cards holding them when it was picked).
    if (!(e.s === s || tree.isAncestor(e.s, s)) || !(e.t === t || tree.isAncestor(e.t, t))) return
    // The arrow is named by the cards themselves, as an opened change's: whatever stood for them before.
    renderer.edge = { s, t }
    showCards([s, t])
  }
  /**
   * Followed, the wire owns the investigation space: a phone's sheet, at any height but folded, folds
   * to its bar before the wire takes its frame, so the evidence reads whole in the first frame (the
   * half sheet stood at exactly half the screen, and a test on "below the middle" let it stay up over
   * the far end's line). How it stood is kept, and given back when the wire folds up.
   */
  const followWire = (s: number, t: number, rels: number[]) => {
    if (matchMedia(SHEET).matches && !details.hidden && sheetPos() !== 'collapsed') {
      if (!wire.isOpen) sheetBeforeWire = sheetPos()
      setSheetPos('collapsed')
    }
    wire.open(s, t, rels)
  }
  /**
   * An open wire owns its frame as the reader owns its room: no Tab stop sits under it. Each control
   * outside the wire whose middle hit-tests into the wire (Fit and the zoom buttons under its footer at
   * 200%, the map's canvas under its body) leaves the Tab order while the wire stands, and is hidden
   * (index.html) unless it is the map itself; folding the wire gives each its own tabindex back.
   * Measured again whenever the wire is drawn, moved, resized or starts to fold.
   */
  const UNDER = 'data-under-wire'
  const underWire = () => {
    for (const e of document.querySelectorAll<HTMLElement>(`[${UNDER}]`)) {
      const was = e.getAttribute(UNDER)!
      if (was === '') e.removeAttribute('tabindex'); else e.setAttribute('tabindex', was)
      e.removeAttribute(UNDER)
    }
    if (!wire.isOpen || wire.root.classList.contains('closing')) return
    for (const e of document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]')) {
      if (e.tabIndex < 0 || wire.root.contains(e) || !e.checkVisibility()) continue
      const r = e.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (!hit || !wire.root.contains(hit)) continue
      e.setAttribute(UNDER, e.getAttribute('tabindex') ?? '')
      e.tabIndex = -1
    }
  }
  let underFrame = 0
  const measureUnder = () => { cancelAnimationFrame(underFrame); underFrame = requestAnimationFrame(underWire) }
  new MutationObserver(measureUnder).observe(wire.root, { childList: true, attributes: true, attributeFilter: ['hidden', 'style', 'class'] })
  addEventListener('resize', measureUnder)
  /** A place's followed arrow, set back: the arrow in the panel and its wire, or folded up when the place has none. */
  const restoreWire = (w: WireState | null) => {
    if (!w) return wire.close(false)
    // The wire as it stands already (Back off the reader over it): left as it is, its focus and scroll kept.
    if (wire.isOpen && !wire.root.classList.contains('closing') && sameWire(wire.state, w)) return
    const s = tree.byId.get(w.s) ?? -1, t = tree.byId.get(w.t) ?? -1
    if (s < 0 || t < 0) return
    pickEdge({ s, t }, { rels: relationsAcross(tree, s, t) })
    wire.restore(w)
  }
  /**
   * A followed arrow in the address: its cards by id, its open strand by its words (strandWords:
   * found again by what it is when the wire opens, said when it is gone), the citations it shows.
   */
  const wireWords = (st: WireState | null) => st ? { wire: `${st.s}~${st.t}`, call: st.call, cite: citeWords(st.pick) } : { wire: null, call: null, cite: null }
  const wireFromWords = (w: string | null, c: string | null, cite: string | null): WireState | null => {
    const [s, t] = (w ?? '').split('~')
    if (!s || !t || !tree.byId.has(s) || !tree.byId.has(t)) return null
    return { s, t, call: c || null, pick: citeFromWords(c ? cite : null) }
  }
  /** Reads card i's file: in place when the map offers it now, else from where its part starts. */
  const read = (i: number) => {
    const o = code.offer()
    void (o?.i === i ? openCode(i, o.line, o) : openCode(i, startOf(i), null))
  }
  // A cited line's glyph opens the arrow it is evidence for; where the reader hides the panel, it closes first.
  const cite = (x: Cite) => { actions.inspect(x.s, x.t); if (reader.isOpen && innerWidth < 1100) reader.close('away') }
  code.onRead = read
  code.onCite = cite
  reader.onCite = cite
  /** Opens the page at another view of this map, at a place: Requests for an endpoint, Architecture for a part. */
  // The page it opens puts keyboard focus on what it opens at, as a selection here would.
  const cross = (to: string | null, w: PlaceWords) => {
    try { sessionStorage.setItem(CROSSED, '1') } catch { /* storage blocked: focus stays where the page puts it */ }
    location.assign(placeUrl(`?model=${encodeURIComponent(modelName)}${to ? `&view=${to}` : ''}`, w))
  }
  /** Sources fetched for reading a handler's parameters, by path. */
  const sources = new Map<string, Promise<string | null>>()
  /**
   * An endpoint by its Requests id: selected here in the Requests view, where it is a card; across
   * to Requests from the other views. Opened from the endpoint list, its panel leads back to it.
   */
  const openEndpoint = (id: string, from?: ApiFilter) => {
    if (view !== 'requests') return cross('requests', { at: id })
    const j = tree.byId.get(id) ?? -1
    if (j <= 0) return
    backToList = from ? { id, filter: from } : null
    controls.goSelect(j)
  }
  const actions: PanelActions = {
    go: j => controls.goSelect(j),
    // A file this view does not show (a scheduled job, from Requests) opens in Architecture.
    openPath: (path, line, near) => { const j = cardOf(path, near); if (j > 0) void openCode(j, line, null); else if (view === 'requests') cross(null, { at: null, file: path, line }) },
    part: id => { if (view === 'requests') return cross(null, { at: id }); const j = tree.byId.get(id) ?? -1; if (j > 0) controls.goSelect(j) },
    callingPages: async id => { const ids = (await pageCalls()).get(id) ?? []; const t = new Map(archEls().map(e => [e.id, e.title])); return ids.map(p => ({ id: p, title: t.get(p) ?? p })) },
    source: path => {
      if (!sources.has(path)) sources.set(path, fetch(`${import.meta.env.BASE_URL}source/${encodeURIComponent(modelName)}?path=${encodeURIComponent(path)}`).then(r => (r.ok ? r.text() : null), () => null).then(t => { if (t == null) sources.delete(path); return t }))
      // A failed read is not kept: the next selection asks again.
      return sources.get(path)!
    },
    read,
    inspect: (a, b) => { pickEdge({ s: a, t: b }, { rels: relationsAcross(tree, a, b) }); focusHeading() },
    enter: j => controls.enterPlace(j),
    endpoint: id => openEndpoint(id),
    list: f => showApi(f),
    hover: (a, b, dir) => { renderer.hot = b > 0 ? { a, b, dir } : null },
  }
  /** Laid out by coupling, why a card ranks where it does among its siblings. */
  const rankText = (i: number) => {
    const rk = renderer.ranking
    if (!rk || i <= 0) return undefined
    const peers = tree.children[tree.parent[i]].length
    return `#${rk.rank[i]} of ${peers} · reaches ${rk.partners[i]} of ${peers - 1} peer${peers === 2 ? '' : 's'} · ${rk.weight[i]} relation${rk.weight[i] === 1 ? '' : 's'}`
  }
  /**
   * The map's surface, for both views: its endpoints, read from the Requests model (this one in
   * Requests, the one beside it otherwise), and the routes and jobs its code marks (from the
   * Architecture model once loaded). `other` is the model of the other view.
   */
  let other: ModelJson | null = null
  const surface: Surface = { api: null, requests: view === 'requests', marks: { route: [], schedule: [], message: [], socket: [], main: [] } }
  /** Per card, its surface in words: drawn on the card under its kind. */
  let surfaceText = new Map<number, string>()
  const cardSurface = () => {
    const out = new Map<number, string>(), api = surface.api
    const n = (k: number, w: string) => `${count(k)} ${w}${k === 1 ? '' : 's'}`
    for (const i of tree.children[0]) {
      const id = tree.els[i].id
      const served = api ? api.endpoints.filter(ep => ep.app === id).length : 0
      const calls = api ? api.endpoints.filter(ep => (api.callers.get(ep.id) ?? []).some(c => c.top === id)).length : 0
      // A browser app's own timers and handlers are left out where the marks are read (markedEntries).
      const ways = (k: 'schedule' | 'message' | 'socket') => surface.marks[k].filter(m => m.top === id).length
      const jobs = ways('schedule'), handlers = ways('message'), sockets = ways('socket')
      const words = [served ? n(served, 'endpoint') : '', calls ? `calls ${n(calls, 'endpoint')}` : '', jobs ? n(jobs, 'scheduled job') : '', handlers ? n(handlers, 'event handler') : '', sockets ? n(sockets, 'socket entry point') : ''].filter(Boolean)
      if (words.length) out.set(i, words.join(' · '))
    }
    // Inside a part (not in Requests, whose cards are the endpoints): a component's endpoints, by the handlers in it; a file's, served.
    if (api && view !== 'requests') {
      const byPath = new Map<string, number>()
      for (const ep of api.endpoints) if (ep.handler) byPath.set(ep.handler.path, (byPath.get(ep.handler.path) ?? 0) + 1)
      const acc = new Int32Array(tree.size)
      for (const i of tree.dfs().reverse()) {
        const p = tree.els[i].metadata?.path
        if (p) acc[i] += byPath.get(p) ?? 0
        if (tree.parent[i] > 0) acc[tree.parent[i]] += acc[i]
      }
      for (let i = 1; i < tree.size; i++) if (acc[i] && tree.parent[i] > 0) out.set(i, tree.els[i].metadata?.path ? `serves ${n(acc[i], 'endpoint')}` : n(acc[i], 'endpoint'))
    }
    return out
  }
  /** Reads the surface again (a model arrived or changed) and redraws what shows it. */
  const refreshSurface = () => {
    const req = view === 'requests' ? raw : other
    const api = req ? buildApi(req) : null
    surface.api = api?.endpoints.length ? api : null
    const arch = view === 'requests' && other ? other : raw
    // Sample and synthetic models list no entry points; a published map always does.
    surface.marks = markedEntries(arch.elements, arch.entryPoints ?? [])
    surfaceText = cardSurface()
    callsRead = null
    renderer.surface = i => surfaceText.get(i) ?? ''
    if (held?.kind === 'api') showApi(held.filter)
    else if (held?.kind === 'feature') showFeature(held.name)
    else if (!edgeOpen()) {
      // Focus in the panel goes to the redrawn heading, not to the page.
      const inPanel = details.contains(document.activeElement)
      showDetails()
      if (inPanel) focusHeading()
    }
  }
  let rows: PanelRows = { uses: [], usedBy: [], mark: () => {} }
  /** The place the outline shows, while nothing is selected. */
  let outlined = -1
  const showDetails = () => {
    rows = renderDetails(details, tree, j => renderer.relationsOf(j), renderer.selected, actions, rankText(renderer.selected), surface)
    if (coupling && renderer.selected > 0) inv.rankBox(details, renderer.selected)
    renderer.hot = null
    outlined = -1
    if (renderer.selected <= 0) { revealed = ''; return showOutline() }
    // An endpoint opened from the list leads back to it.
    if (backToList && tree.els[renderer.selected].id === backToList.id) {
      const f = backToList.filter
      backButton('Endpoints', () => showApi(f))
    }
    reveal(renderer.selected)
  }
  /**
   * The inspector opening over the map keeps the selected card where the reader is looking: once
   * the panel is up, the camera glides only as far as brings the card out from under it (a card
   * too big for the space keeps its title in view). Nothing moves when it is clear already.
   */
  // By id: a live update renumbers the cards, and the same selection is not a new one.
  let revealed = ''
  const reveal = (i: number) => {
    if (tree.els[i].id === revealed) return
    revealed = tree.els[i].id
    requestAnimationFrame(() => {
      if (renderer.selected !== i || intended() === i || cam.flying || details.hidden) return
      const [l, t, r, b] = freeFrames()[0]
      const [x, y, w, h] = renderer.screenRectOf(i), m = 16
      const shift = (lo: number, hi: number, a: number, size: number) => {
        // Bigger than the space: moved only if hardly any of it is left in view, to show its start.
        if (size + 2 * m > hi - lo) return Math.min(a + size, hi) - Math.max(a, lo) < 120 ? lo + m - a : 0
        return a < lo + m ? lo + m - a : a + size > hi - m ? hi - m - (a + size) : 0
      }
      const dx = shift(l, r, x, w), dy = shift(t, b, y, h)
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
      const vw = cam.w / cam.z, vh = cam.h / cam.z
      cam.flyTo(cam.x - dx / cam.z - vw / 2, cam.y - dy / cam.z - vh / 2, vw, vh, now(), 1)
    })
  }
  /** Whether the reader asked for the outline (the bar's Outline button): it stays until closed. */
  let outlineOpen = false
  const setOutline = (open: boolean) => {
    outlineOpen = open
    $('outline').setAttribute('aria-expanded', String(open))
    outlined = -1
    if (open && (renderer.selected > 0 || edgeOpen())) select(-1)
    else if (renderer.selected <= 0 && !edgeOpen()) showOutline()
  }
  $('outline').onclick = () => setOutline(!(outlineOpen && !details.hidden && details.classList.contains('outline')))
  /**
   * Close (✕, or a phone sheet's head): what the panel holds is put down. An arrow or list goes,
   * then the selection; the outline closes itself; the Changed list turns its lens off.
   */
  const closePanel = () => {
    if (details.classList.contains('outline')) {
      if (renderer.lens?.name === 'changed') setLens('structure')
      if (outlineOpen) setOutline(false)
    } else {
      select(-1)
    }
    app.canvas.focus({ preventScroll: true })
  }
  /**
   * Pin: the panel as it is now stays beside the inspector, its rows still live, while the
   * selection moves on: two sides of a boundary compared without losing either. A wide screen only.
   */
  const pinned = $('pinned')
  const unpin = () => { pinned.hidden = true; pinned.replaceChildren(); measureHud() }
  const pin = () => {
    const keep = [...details.children].filter(c => !c.classList.contains('d-grip'))
    keep.find(c => c.classList.contains('d-head'))?.querySelector('.d-tools')?.remove()
    const label = document.createElement('div')
    label.className = 'd-pinned-label'
    label.textContent = 'Pinned'
    pinned.replaceChildren(label, ...keep)
    const head = pinned.querySelector('.d-head')
    const close = document.createElement('button')
    close.textContent = '✕'
    close.setAttribute('aria-label', 'Unpin')
    close.title = 'Unpin'
    close.onclick = () => { unpin(); details.querySelector<HTMLElement>('.d-pin')?.focus() }
    const tools = document.createElement('div')
    tools.className = 'd-tools'
    tools.append(close)
    head?.append(tools)
    pinned.hidden = false
    // The inspector draws the selection again, to be replaced by the next one.
    revealed = tree.els[renderer.selected].id
    showDetails()
    measureHud()
    controls.toast.show('Pinned: select another card to compare')
  }
  /** Each panel drawn gets its tools: Pin for a card, Close for all. */
  const addTools = () => {
    const head = details.querySelector(':scope > .d-head')
    if (details.hidden || !head || head.querySelector('.d-tools')) return
    const tools = document.createElement('div')
    tools.className = 'd-tools'
    if (renderer.selected > 0 && !details.classList.contains('outline') && !edgeOpen()) {
      const p = document.createElement('button')
      p.className = 'd-pin'
      p.textContent = '⇲'
      p.setAttribute('aria-label', 'Pin this panel to compare')
      p.title = 'Pin this panel beside the next one, to compare'
      p.onclick = pin
      tools.append(p)
    }
    const x = document.createElement('button')
    x.className = 'd-close'
    x.textContent = '✕'
    x.setAttribute('aria-label', 'Close the panel')
    x.title = 'Close (Esc)'
    x.onclick = closePanel
    tools.append(x)
    head.append(tools)
  }
  new MutationObserver(addTools).observe(details, { childList: true })
  /** A "← Back to …" at the head of the panel. */
  const backButton = (to: string, run: () => void) => {
    const b = document.createElement('button')
    b.className = 'd-back'
    b.textContent = `← Back to ${to}`
    b.onclick = () => { details.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); run() }
    details.querySelector('.d-head')?.prepend(b)
  }
  /** With nothing selected, the panel outlines the place you are in (renderOutline). */
  const showOutline = () => {
    const path = renderer.breadcrumb(), here = path[path.length - 1] ?? 0
    if (renderer.selected > 0 || here === outlined) return
    outlined = here
    // Keyboard focus in the outline stays on the same card across a redraw.
    const focused = details.contains(document.activeElement) ? (document.activeElement as HTMLElement).textContent : null
    const focusedProblem = details.contains(document.activeElement) ? Number((document.activeElement as HTMLElement).dataset.problem ?? -1) : -1
    const was = outlinedBefore
    outlinedBefore = here
    const said = here > 0 ? `In ${tree.els[here].title}: ${tree.children[here].length} inside` : `Whole map: ${tree.children[0].length} parts`
    // Not asked for, the outline takes no room: the map is the whole window.
    if (!outlineOpen && renderer.lens?.name !== 'changed') {
      // Focus in the panel going away goes to the map, never to the page.
      if (details.contains(document.activeElement)) app.canvas.focus({ preventScroll: true })
      details.hidden = true
      details.replaceChildren()
      details.classList.add('outline')
      problemsPlace = -1
      heldKind = ''
      if (here !== was) $('announce').textContent = said
      return
    }
    // Under the Changed lens the panel lists what changed since the upload before, wherever you are.
    let problemRow: HTMLElement | null | undefined = null
    if (renderer.lens?.name === 'changed') { renderChanges(details, tree, { go: k => inv.goChange(k), compare: on => inv.compare(on) }); problemsPlace = -1 }
    else {
      renderOutline(details, tree, here, j => renderer.relationsOf(j), j => controls.goSelect(j), read, surfaceLead(tree, here, surface, actions))
      // The problems listed here; the row of the one just left takes focus back.
      // The problem being returned to, else the one its run started from; else the row that had focus.
      const wanted = problems && problemFocus ? [findProblem(tree, problems, problemFocus), findProblem(tree, problems, originKey)] : [focusedProblem]
      const listed = problems && problemsSection(tree, problems, here, problemsOpen, { open: k => openProblem(k), toggle: o => { problemsOpen = o; markProblems() } }, wanted)
      if (listed) { details.append(listed); problemsPlace = here }
      else problemsPlace = -1
      problemRow = wanted.map(k => (k >= 0 ? listed?.querySelector<HTMLElement>(`[data-problem="${k}"]`) : null)).find(Boolean)
    }
    // A pending return keeps until the frame loop lands it (an outline drawn before a flight is not the last).
    if (problemRow) problemRow.focus()
    // Or, when that card is not listed here, the outline's heading: focus stays in the panel.
    else if (focused != null) {
      const row = [...details.querySelectorAll<HTMLElement>('.d-outline button, .d-problems > summary')].find(b => b.textContent === focused)
      const h = details.querySelector<HTMLElement>('h2')
      if (h) h.tabIndex = -1
      ;(row ?? h)?.focus({ preventScroll: true })
    }
    // A screen reader hears the place when it changes.
    if (here !== was) $('announce').textContent = said
  }
  /** The place the outline last named, to announce only a change of place. */
  let outlinedBefore = -1
  const select = (i: number) => {
    wire.close(false)
    edgeReturn = { selected: -1, list: null }
    held = null
    if (backToList && tree.els[i]?.id !== backToList.id) backToList = null
    // Focus in the panel is lost when it redraws: it moves to the new heading instead of the page,
    // and back to the card's row in the outline when the selection is put down.
    const inPanel = details.contains(document.activeElement)
    const was = renderer.selected
    renderer.selected = i > 0 ? i : -1
    renderer.edge = null
    showDetails()
    if (i <= 0) {
      if (was > 0) $('announce').textContent = 'Selection cleared'
      if (inPanel) {
        // Its row when the outline lists it; else the outline's heading, so focus stays in the panel.
        const row = [...details.querySelectorAll<HTMLElement>('.d-outline button')].find(b => b.querySelector('b')?.textContent === tree.els[was]?.title)
        const heading = details.querySelector<HTMLElement>('h2')
        if (heading) heading.tabIndex = -1
        ;(row ?? heading ?? app.canvas).focus()
      }
      return
    }
    const heading = details.querySelector<HTMLElement>('h2')
    if (heading) heading.tabIndex = -1
    if (inPanel) { heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: 'nearest' }) }
    requestAnimationFrame(() => {
      if (renderer.selected !== i) return
      // The card the reader asked to see: framed again for the sheet now open.
      if (intended() === i) return refit()
      const sheet = details.getBoundingClientRect(), bar = $('top').getBoundingClientRect().bottom
      const r = renderer.screenRectOf(i), cy = r[1] + Math.min(r[3], sheet.top - bar) / 2
      if (!details.hidden && !details.classList.contains('collapsed') && sheet.top > cam.h / 2 && (cy > sheet.top - 16 || r[1] + r[3] < bar + 16)) {
        const vw = cam.w / cam.z, vh = cam.h / cam.z, want = (bar + sheet.top) / 2
        if (!cam.flying) cam.flyTo(cam.x - vw / 2, cam.y + (cy - want) / cam.z - vh / 2, vw, vh, now(), 1)
      }
    })
    // A screen reader hears what was selected and how connected it is.
    $('announce').textContent = `Selected ${tree.els[i].title}: uses ${rows.uses.length}, used by ${rows.usedBy.length}`
  }
  /** Picks a line for the panel: what it carries and why, relation by relation. Null puts it down. */
  /**
   * Where putting an arrow down returns: the selection it was picked over, and the list of arrows
   * on a shared trunk when it was chosen from one. Reset by any new selection or model.
   */
  type Picked = { s: number; t: number; rels: number[] }
  let edgeReturn: { selected: number; list: Picked[] | null } = { selected: -1, list: null }
  /**
   * What the panel holds in place of a card: the endpoint list (with its filter) or a feature. Like
   * an arrow, it keeps the outline from taking the panel back, and Esc puts it down.
   */
  let held: { kind: 'api'; filter: ApiFilter } | { kind: 'feature'; name: string } | null = null
  /** The endpoint opened from the list, and the list's filter, so its panel leads back to the list. */
  let backToList: { id: string; filter: ApiFilter } | null = null
  /** An arrow, the list of arrows on a trunk, the endpoint list or a feature is in the panel: the outline waits. */
  const edgeOpen = () => renderer.edge != null || details.querySelector('.d-lines') != null || held != null
  /** The panel is about to hold something other than a card: where Esc returns, and nothing selected meanwhile. */
  const hold = (h: NonNullable<typeof held>) => {
    if (!edgeOpen()) edgeReturn = { selected: renderer.selected, list: null }
    held = h
    renderer.selected = -1
    renderer.edge = null
    rows = { uses: [], usedBy: [], mark: () => {} }
    outlined = -1
  }
  /**
   * The endpoint list in the panel. Focus that was on a filter stays on it across the redraw;
   * focus elsewhere in the panel goes to the heading.
   */
  const showApi = (f: ApiFilter) => {
    if (!surface.api) return controls.toast.show('This map has no Requests view, so its endpoints are not known')
    const active = document.activeElement as HTMLElement | null
    const inPanel = !!active && details.contains(active)
    const chip = inPanel && active!.closest('.d-filters') ? active!.textContent?.split(' · ')[0] : null
    hold({ kind: 'api', filter: f })
    renderApi(details, surface, f, { endpoint: id => openEndpoint(id, f), list: showApi, filter: showApi, close: () => { pickEdge(null); focusHeading() } })
    // On a phone the sheet opens now, not after this task, so focus can land in it.
    addGrip()
    if (edgeReturn.selected > 0) { const back = edgeReturn.selected; backButton(tree.els[back].title, () => pickEdge(null)) }
    $('announce').textContent = details.querySelector('h2')?.textContent ?? ''
    const again = chip && [...details.querySelectorAll<HTMLElement>('.d-filters button')].find(b => b.textContent?.split(' · ')[0] === chip)
    if (again) again.focus({ preventScroll: true })
    else if (inPanel) focusHeading()
  }
  /**
   * Which pages call which endpoints, read once from the pages' uploaded code (see callsIn): endpoint
   * id → the Architecture cards of the pages that call it. Read again when the surface changes.
   */
  let callsRead: Promise<Map<string, string[]>> | null = null
  const pageCalls = (): Promise<Map<string, string[]>> => {
    const api = surface.api, pages = archEls().filter(e => e.metadata?.path && isPage(e.metadata.path))
    if (!api || !pages.length) return Promise.resolve(new Map())
    return (callsRead ??= Promise.all(pages.map(async p => ({ id: p.id, eps: callsIn((await actions.source(p.metadata!.path)) ?? '', api.endpoints) }))).then(list => {
      const m = new Map<string, string[]>()
      for (const { id, eps } of list) for (const e of eps) m.set(e, [...(m.get(e) ?? []), id])
      return m
    }))
  }
  /** The elements features are read from: the Architecture model's, which carries them. */
  const archEls = () => (view === 'requests' ? other?.elements ?? [] : raw.elements)
  /**
   * A feature in the panel: its pages, its endpoints with their effects, the tables they touch and
   * the parts that carry it. False when the map has nothing for it.
   */
  const showFeature = (name: string, calls: Map<string, string[]> = new Map()): boolean => {
    const els = archEls()
    const facts = featureFacts(els, surface.api, name, calls)
    if (!facts.parts.length && !facts.pages.length && !facts.endpoints.length) return false
    const inPanel = details.contains(document.activeElement)
    hold({ kind: 'feature', name })
    const titles = new Map(els.map(e => [e.id, e.title]))
    renderFeature(details, name, facts, id => titles.get(id) ?? id, { part: actions.part, endpoint: id => openEndpoint(id), list: showApi })
    // Once the pages' code is read, the routes they call join the feature (drawn again, focus kept).
    if (!calls.size) void pageCalls().then(m => { if (m.size && held?.kind === 'feature' && held.name === name) { const f = details.contains(document.activeElement); showFeature(name, m); if (f) focusHeading() } })
    $('announce').textContent = `Feature ${name}: ${facts.pages.length} page${facts.pages.length === 1 ? '' : 's'}, ${facts.endpoints.length} endpoint${facts.endpoints.length === 1 ? '' : 's'}`
    if (inPanel) focusHeading()
    return true
  }
  // With the panel gone (no outline asked for), focus goes to the map.
  const focusHeading = () => { if (details.hidden) return app.canvas.focus({ preventScroll: true }); const h = details.querySelector<HTMLElement>('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'nearest' }) } }
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  /**
   * Picks a line for the panel: what it carries and why, relation by relation. Several lines (a
   * shared trunk) list the arrows there, heaviest first, to pick one; each keeps the relations it
   * carried when clicked, however the map regroups after. Null puts it down: back to the list it was
   * chosen from, else the selection it was picked over. Focus in the panel stays in the panel.
   */
  const pickEdge = (l: { s: number; t: number } | { s: number; t: number }[] | null, opts: { rels?: number[]; from?: Picked[]; follow?: boolean } = {}) => {
    const inPanel = details.contains(document.activeElement)
    if (!l || Array.isArray(l) && l.length !== 1) wire.close(false)
    const inEdge = edgeOpen()
    if (!inEdge) edgeReturn = { selected: renderer.selected, list: null }
    held = null
    if (Array.isArray(l) && l.length === 1) l = l[0]
    if (!l && inPanel && problemShown()) problemFocus = problemKey(tree, problems!.list[problemAt])
    if (!l) {
      const back = edgeReturn
      renderer.edge = null
      if (back.list) { const list = back.list; edgeReturn = { ...back, list: null }; showList(list); if (inPanel) focusHeading(); return }
      edgeReturn = { selected: -1, list: null }
      if (back.selected > 0) { select(back.selected); if (inPanel) focusHeading(); return }
      renderer.selected = -1
      return showDetails()
    }
    if (Array.isArray(l)) {
      // The relations each line carries now, before the selection goes and the map regroups.
      const picked = l.map(x => ({ s: x.s, t: x.t, rels: renderer.relationsBetween(x.s, x.t) })).filter(x => x.rels.length).sort((a, b) => b.rels.length - a.rels.length)
      renderer.selected = -1
      showList(picked)
      if (inPanel) focusHeading()
      return
    }
    const rels = opts.rels ?? renderer.relationsBetween(l.s, l.t)
    const ends = { s: renderer.rep(l.s), t: renderer.rep(l.t) }
    edgeReturn.list = opts.from ?? null
    renderer.selected = -1
    renderer.edge = ends
    rows = { uses: [], usedBy: [], mark: () => {} }
    outlined = -1
    renderEdge(details, tree, l.s, l.t, rels, actions)
    const backTo = edgeReturn.list ? 'the arrows on this line' : edgeReturn.selected > 0 ? tree.els[edgeReturn.selected].title : ''
    if (backTo) {
      const b = document.createElement('button')
      b.className = 'd-back'
      b.textContent = `← Back to ${backTo}`
      b.onclick = () => { details.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); pickEdge(null) }
      details.querySelector('.d-head')?.prepend(b)
    }
    // Picked in the panel, the arrow stays there with the keys; its calls open from here.
    if (!opts.follow) {
      const f = document.createElement('button')
      const { s, t } = l
      f.className = 'd-follow'
      f.textContent = 'Follow this link →'
      f.onclick = () => followWire(s, t, rels)
      details.querySelector('.d-head')?.append(f)
    }
    $('announce').textContent = `Arrow ${tree.els[l.s].title} ↔ ${tree.els[l.t].title}: ${plural(rels.length, 'relation')}`
    if (inPanel) focusHeading()
    // Picked by the reader (a click, a row's arrow button): the arrow opens into its calls.
    if (opts.follow) followWire(l.s, l.t, rels)
  }
  /** The arrows on a shared trunk, nothing drawn as picked until one is chosen. */
  const showList = (picked: Picked[]) => {
    renderer.edge = null
    rows = { uses: [], usedBy: [], mark: () => {} }
    outlined = -1
    renderLines(details, tree, picked.map(p => ({ s: p.s, t: p.t, count: p.rels.length, rels: p.rels })), (_, k) => pickEdge(picked[k], { rels: picked[k].rels, from: picked }))
    $('announce').textContent = `${picked.length} arrows share this line`
  }

  /**
   * Where Back to the list returns: the place the first problem of a run was opened from (the part
   * holding it, when that was a file, which lists none), and that problem, whose row takes focus when
   * the one open now has none there. Kept by identity: a live update may reorder the list.
   */
  /** The live model's version (swapModel): a place kept from before an update frames afresh. */
  let liveVersion = 0
  let listHome: { id: string; view: ReturnType<typeof controls.view>; version: number; size: string } | null = null, originKey: ProblemKey | null = null
  /** A problem whose row takes keyboard focus once the outline lists it again (after Esc or Back to the list), the flight there done. */
  let problemFocus: ProblemKey | null = null
  /** The place whose problems the outline's list shows (-1: none shown): the map marks those. */
  let problemsPlace = 0
  /** Problem k in the panel: its arrow (every relation between its two cards, with their lines), why it is listed above, its flagged uses first. */
  const showProblem = (k: number) => {
    const p = problems!.list[k]
    const across = relationsAcross(tree, p.a, p.b)
    pickEdge({ s: p.a, t: p.b }, { rels: across })
    // Named by the cards themselves: the frame flown to shows them, whatever stood for them before.
    renderer.edge = { s: p.a, t: p.b }
    details.querySelector('.d-head')?.after(problemNote(tree, p, k, problems!.list.length, { step: d => void stepProblem(d), list: backToProblems, whatIf: on => inv.whatIf(k, on) }, inv.previewing(k), across))
    // Each relation as the problem's rule counts it: flagged ones first in their list, those it leaves out said so.
    const counts = strandCounts(tree, p, across)
    for (const li of [...details.querySelectorAll<HTMLElement>('.d-edge li[data-rel]')].reverse()) {
      const c = counts.get(Number(li.dataset.rel))
      if (!c || c.role === 'counted') continue
      li.classList.add(c.role === 'flagged' ? 'd-flagged' : 'd-uncounted')
      li.querySelector('.d-why')?.prepend(Object.assign(document.createElement('em'), { className: 'd-flag', textContent: c.role === 'flagged' ? 'flagged' : 'not counted', title: c.why }))
      if (c.role === 'flagged') li.parentElement!.prepend(li)
    }
    // A wire followed from here (or set back before the problem) reads its calls the same way.
    wire.relens()
  }
  /**
   * Opens problem k: its arrow in the panel, and its two cards framed together in the space the
   * panel leaves. Back returns to where it was opened from.
   */
  const openProblem = (k: number) => {
    const p = problems?.list[k]
    if (!p || !problems) return
    if (!problemShown()) {
      const path = renderer.breadcrumb()
      let home = path[path.length - 1] ?? 0
      while (home > 0 && !tree.children[home].length) home = tree.parent[home]
      // The view it was opened from shows that outline when nothing has moved since; the part's id finds it otherwise.
      listHome = { id: tree.els[home].id, view: { ...controls.view(), selected: null, problem: null }, version: liveVersion, size: `${cam.w}x${cam.h}` }
      originKey = problemKey(tree, p)
    }
    controls.leave()
    showOpen(k)
    controls.toast.show(`Problem ${k + 1}/${problems.list.length} · ${p.title}`, '] next · [ previous')
    flyToCards([p.a, p.b])
  }
  /** Problem k open in the panel, its list behind it in the outline, and its marks on the map. */
  const showOpen = (k: number) => {
    const p = problems!.list[k]
    problemAt = k
    problemsOpen = true
    // Problems are walked from the outline's list: it is there to come back to.
    outlineOpen = true
    $('outline').setAttribute('aria-expanded', 'true')
    problemFocus = null
    showProblem(k)
    $('announce').textContent = `Problem ${k + 1} of ${problems!.list.length}: ${p.title}. ${p.why}`
    markProblems()
  }
  /** The problem open in the panel, for the place: by its words, so a link or a reload finds it in the map as it is then. */
  const problemState = () => (problemShown() ? { key: problemWords(tree, problems!.list[problemAt]), whatIf: inv.previewing(problemAt) } : null)
  /**
   * A place's open problem, set back with its what-if: from history (the camera is the entry's) or
   * from a link (its two cards framed). Back to the list then goes to the part it sits in. A problem
   * the map no longer lists leaves the panel as the place drew it.
   */
  const restoreProblem = (s: ProblemPlace | null, frame: boolean) => {
    const k = s && problems ? problemFromWords(tree, problems, s.key) : -1
    if (!s || k < 0) return void wire.relens()
    const p = problems!.list[k]
    listHome = { id: tree.els[p.level].id, view: { ...controls.view(), selected: null, problem: null }, version: -1, size: '' }
    originKey = problemKey(tree, p)
    // Previewed before the note is drawn, so the note opens previewing; a place without it ends one.
    if (s.whatIf || inv.previewing(k)) inv.whatIf(k, s.whatIf)
    showOpen(k)
    if (frame) flyToCards([p.a, p.b])
  }
  /**
   * The selected card's Why or comparison set back (By coupling): from history, as the entry's camera
   * has it; from a link, framing the cards it is about rather than the card alone.
   */
  const restoreRank = (s: RankPlace | null, frame: boolean) => {
    const cards = coupling && renderer.selected > 0 ? inv.restoreRank(details, renderer.selected, s) : null
    if (frame && cards) flyToCards(cards)
  }
  /** ] and [ with nothing selected: the next or previous problem, on from the last one opened; 0 the first. False when the map has none. */
  const stepProblem = (dir: 1 | -1 | 0) => {
    const n = problems?.list.length ?? 0
    if (!n) return false
    openProblem(dir === 0 ? 0 : problemAt < 0 ? (dir > 0 ? 0 : n - 1) : (problemAt + dir + n) % n)
    return true
  }
  /** Back to the list: the place the run of problems started from, its outline, focus on the problem's row. */
  const backToProblems = () => {
    // Going into the place puts the arrow down and shows its outline and list, its row expanded for focus.
    problemFocus = problemKey(tree, problems!.list[problemAt])
    inv.ending('problems')
    const home = listHome, at = home ? tree.byId.get(home.id) ?? 0 : 0
    // The view it was opened from, when the map and the window are as they were then; else the whole
    // part in view, which keeps it the place (going into a crowded part frames a card inside it).
    const same = home && home.version === liveVersion && home.size === `${cam.w}x${cam.h}` && home.view.here === (at > 0 ? home.id : null)
    // The whole map as it always frames; a part whole in the largest space the panels leave.
    const r = world.rect
    let fit = frameFor(0)
    if (at > 0) {
      fit = { z: 0, x: 0, y: 0 }
      for (const [l, t, rr, b] of freeFrames()) {
        // No smaller than render.ts still reads as the place (55% of the screen one way), even if then
        // some of it runs under the panel.
        const z = Math.max(Math.min((rr - l - 16) / r[at * 4 + 2], (b - t - 16) / r[at * 4 + 3]), Math.min((cam.w * 0.57) / r[at * 4 + 2], (cam.h * 0.57) / r[at * 4 + 3]))
        if (z <= fit.z) continue
        // Over the screen's centre, where render.ts reads the place from, even if that sets it lower in its frame.
        const half = (v: number) => (v * z) / 2, along = (lo: number, hi: number, size: number, mid: number) => Math.max(mid - half(size) + 8, Math.min(mid + half(size) - 8, (lo + hi) / 2))
        const sx = along(l, rr, r[at * 4 + 2], cam.w / 2)
        // Its title below the bar, where that still leaves it over the screen's centre.
        let sy = along(t, b, r[at * 4 + 3], cam.h / 2)
        const hh = half(r[at * 4 + 3])
        if (sy - hh < t + 4 && t + 4 <= cam.h / 2 - 8 && t + 4 + 2 * hh >= cam.h / 2 + 8) sy = t + 4 + hh
        fit = { z, x: r[at * 4] + r[at * 4 + 2] / 2 - (sx - cam.w / 2) / z, y: r[at * 4 + 1] + r[at * 4 + 3] / 2 - (sy - cam.h / 2) / z }
      }
    }
    const whole = { ...fit, selected: null, here: at > 0 ? tree.els[at].id : null }
    controls.visit(same ? home!.view : whole)
    controls.remember(at)
  }
  /** Whether the panel shows a problem's arrow now. */
  const problemShown = () => problemAt >= 0 && details.querySelector('.d-problem') != null
  /**
   * The map marks the problems the outline lists while that list is open (faint), and the one open
   * (strong); the arrow legend names the mark only while something is marked.
   */
  let marked = ''
  const markProblems = () => {
    const shown = problemShown()
    const inPanel = details.querySelector('.d-problems') != null
    const preview = inv.previewed()
    const key = `${problemsOpen}|${problemsPlace}|${inPanel}|${shown ? problemAt : -1}|${liveVersion}|${preview?.k ?? -1}`
    if (key === marked) return
    marked = key
    const listed = problems && problemsOpen && problemsPlace >= 0 && (inPanel || shown) ? problemsAt(tree, problems, problemsPlace) : []
    renderer.warn = problems ? problemMarks(problems, listed, shown ? problemAt : -1, preview) : null
    arrowLegend()
  }

  /**
   * Beside the breadcrumb, how much changed since the upload before, when it can be told: a button
   * that turns the Changed lens on (and off again). Kept, not redrawn, so focus stays on it.
   */
  const changesChip = () => {
    const n = changeCount(tree.changed)
    $('changes').hidden = !n
    if (!n) return
    const b = $('changes')
    const on = renderer.lens?.name === 'changed'
    b.textContent = `${n} change${n === 1 ? '' : 's'}`
    b.title = on ? 'Back to the structure view' : `Show what changed since the upload before (${sinceText(tree.changed!.since)})`
    b.setAttribute('aria-pressed', String(on))
    b.onclick = () => setLens(on ? 'structure' : 'changed')
  }
  /**
   * Beside it, how many problems the map's structure has: a button that opens the outline on
   * their list, at the whole map when the place you are in lists none.
   */
  const problemsChip = () => {
    const n = problems?.list.length ?? 0, b = $('problems')
    b.hidden = !n
    if (!n) return
    b.textContent = `${n} problem${n === 1 ? '' : 's'}`
    b.title = 'List the problems in the map’s structure: cycles, uses against the grain, the heaviest couplings'
    b.onclick = () => {
      problemsOpen = true
      setOutline(true)
      outlined = -1
      showOutline()
      const list = () => details.querySelector<HTMLDetailsElement>('.d-problems')
      if (!list()) { controls.go(0); return }
      if (details.classList.contains('collapsed')) setSheet(true)
      list()!.open = true
      list()!.scrollIntoView({ block: 'nearest' })
      details.querySelector<HTMLElement>('.d-problems > summary')?.focus({ preventScroll: true })
      markProblems()
    }
  }
  // Lenses: strategy-game overlays colouring every card by one measure.
  const lenses = buildLenses(tree)
  const lensBar = new LensBar(lenses)
  const setLens = (name: LensName) => {
    renderer.lens = lenses.find(l => l.name === name) ?? null
    lensBar.show(renderer.lens)
    // The Changed lens brings its list into the panel, over a selection or an arrow; leaving it
    // brings the outline back.
    outlined = -1
    if (name === 'changed' && (renderer.selected > 0 || edgeOpen())) select(-1)
    else if (renderer.selected <= 0 && !edgeOpen()) showOutline()
    changesChip()
  }
  lensBar.onPick = setLens
  lensBar.show(null)
  changesChip()
  problemsChip()
  // One row for the bar: what does not fit goes behind More, the least needed first.
  const barFit = new BarFit($('top'), ['help', 'outline', 'lens', 'layout', 'views', 'changes', 'problems', 'models'].map(id => (id === 'lens' ? document.querySelector<HTMLElement>('.lensbar')! : $(id))))
  barFit.fit()
  const zoomBar = new ZoomBar({
    fit: () => controls.go(0),
    // About the middle of the map the panels leave free, eased as the wheel's zoom is.
    zoom: k => { const [l, t, r, b] = freeFrames()[0], x = (l + r) / 2, y = (t + b) / 2; cam.zoomAt(x, y, k, zoomLimit(x, y), zoomFloor()) },
  })
  $('thumb-back').onclick = () => controls.back()
  // The sheet's height, for what rides above it (Back).
  // A followed wire stands over the room the panel leaves: it takes the new room at once (a sheet folded after it opened).
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--sheet', `${matchMedia(SHEET).matches && !details.hidden ? details.getBoundingClientRect().height : 0}px`)
    wire.place()
  }).observe(details)

  const places = new Places(v => {
    // The request carried from the Requests view stays in the other views' address; Requests names the one it follows where the selection does not.
    return { at: v.selected, in: v.here, file: v.read?.path, line: v.read?.line, lens: renderer.lens?.name ?? null, change: inv.changeWord(), req: view === 'requests' ? inv.routeWord(v.selected) : undefined, from: view === 'requests' ? (v.caller === v.selected ? null : v.caller ?? null) : undefined, ...wireWords(v.wire ?? null), problem: v.problem?.key ?? null, whatif: v.problem?.whatIf, rank: v.rank }
  }, () => cam.w)
  const overview = new Overview(cam, { tree: () => tree, here: () => renderer.breadcrumb().at(-1) ?? 0, frame: i => frameNow(i), now, blocked: () => reader.isOpen || wire.isOpen })
  controls = installControls({
    app, tree, world, cam, renderer, minimap, overview, lenses, coupling, setLens, select, frameCards: flyToCards, showCards, freeFrames: () => freeFrames(), fit, now, zoomLimit, zoomFloor, read, code, rows: () => rows, places, pickEdge: l => pickEdge(l, { follow: true }), edgeOpen, stepProblem, focusPanel: () => focusHeading(),
    // One layer at a time: the reader, then a followed wire a step at a time.
    // then an investigation preview or journey.
    closeTop: () => { if (reader.isOpen) { reader.close(); return true } return wire.back() || inv.escape() },
    readerAway: () => { if (!reader.isOpen) return; reader.close('away'); places.update(controls.view()) },
    wireState: () => wire.state, restoreWire, readState: () => reader.reading, restoreRead, problemState, restoreProblem: p => restoreProblem(p, false), leaveJourney: () => inv.leave(),
    rankState: () => (coupling ? inv.rankPlace() : null), restoreRank: r => restoreRank(r, false),
    callerState: () => inv.callerWord(), restoreCaller: id => inv.chooseCaller(id),
    requestState: () => (view === 'requests' ? inv.requestWord() : null), restoreRequest: id => { if (view === 'requests') inv.follow(id) },
    api: () => surface.api, requests: view === 'requests', endpoint: id => openEndpoint(id), list: f => showApi(f), showFeature,
  })
  resize()
  // See the API on a narrow screen puts the welcome away: there it would stand over the list it opened.
  /** The connection the first visit offers to follow (coach.ts), while the invitation is up; and the one the reader took, while the coach walks it. */
  let demo: Demo | null = null, guiding: Demo | null = null
  const intro = (again = false) => {
    demo = demoWire(tree)
    const d = demo, words = d ? demoWords(tree, d) : null
    const start = d ? -1 : startPart(tree, j => renderer.relationsOf(j))
    const done = () => {
      try { localStorage.setItem(INTRO_SEEN, '1') } catch { /* private mode */ }
      $('welcome').hidden = true
      demo = null
      // A narrow screen framed the map above it: now the map has the room back.
      requestAnimationFrame(refit)
    }
    showIntro(tree, surface, {
      demo: d && words ? { ...words, follow: () => { guiding = d; pickEdge({ s: d.s, t: d.t }, { rels: d.rels, follow: true }) } } : null,
      start: start > 0 ? { title: tree.els[start].title, go: () => controls.enterPlace(start) } : null,
      // See the API on a narrow screen puts the welcome away: there it would stand over the list it opened.
      seeApi: () => { if (narrowIntro()) done(); showApi({}); focusHeading() },
      done,
    }, again)
    placeIntro()
  }
  /**
   * The welcome steps aside for the reader's own investigation: once they go somewhere (coach.ts
   * wentOn) it is put away for the rest of the visit, unmarked as seen, so a later plain visit still
   * gets it. Where the visit stood is taken once the first framing has landed.
   */
  let introFrom: Bearing | null = null
  const bearing = (): Bearing => {
    const v = controls.view()
    return { at: v.selected, in: v.here ?? null, wire: v.wire ? `${v.wire.s}~${v.wire.t}` : null, problem: v.problem?.key ?? null, problems: problemsOpen, lens: renderer.lens?.name ?? null, reading: reader.isOpen }
  }
  const watchIntro = () => {
    if ($('welcome').hidden) return
    if (!introFrom) { if (!cam.flying) introFrom = bearing(); return }
    if (!wentOn(introFrom, bearing())) return
    try { sessionStorage.setItem(INTRO_RETIRED, '1') } catch { /* storage blocked: put away for this page */ }
    $('welcome').hidden = true
    demo = null
  }
  /** The steps of a followed first link, said as they are taken. */
  const coachStep = (to: WireState | null) => {
    if (!guiding) return
    // A hand-off is no call: one side writes what the other reads later, and the coach says so.
    const found = to?.call != null ? findStrand(tree, to.call) : null
    const k = found && 'k' in found ? found.k : null
    const through = k != null ? tree.relThrough[k] : ''
    // Said in the wire's own head while it is open (never a toast over the evidence); the way back onto the map, as a toast.
    const l = coachLesson(to ? { call: k } : null, through, guiding.handoffs)
    if (l.where === 'wire') return wire.teach(l.text, l.key)
    guiding = null
    controls.toast.show(l.text, l.key)
  }
  refreshSurface()
  // A link that names where to open is its own introduction: the welcome stays away on that visit,
  // unmarked as seen, so a plain visit later still gets it.
  if (!DESTINATION.some(k => new URLSearchParams(location.search).has(k))) intro()
  // The other view's model: the Requests model gives Architecture its endpoints, Architecture gives Requests its features and marks.
  if (modelName !== 'synthetic') void (async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}models/${view === 'requests' ? modelName : `${modelName}.requests`}.json`)
      if (res.ok && res.headers.get('content-type')?.includes('json')) other = await res.json()
    } catch { /* no other view: the surface is what this model has */ }
    if (!other) return
    refreshSurface()
    intro(true)
    // Back from Requests with its card (`req`): that request's route stays on the journey bar.
    if (view !== 'requests') { inv.chooseCaller(new URLSearchParams(location.search).get('from')); inv.follow(new URLSearchParams(location.search).get('req')) }
  })()
  // The heading and the browser tab both name the map and how it is shown.
  $('title').textContent = document.title = `${mapTitle()}: ${shownAs}`
  // The welcome is up now: the first frame keeps clear of it.
  if (!$('welcome').hidden) setWhole()

  /**
   * What the arrows are: runtime calls, uses in code, and type-only imports, with the toggle that
   * shows or hides the last. Shown only for the kinds this map has.
   */
  const arrowLegend = () => {
    const box = $('arrows')
    const kinds = new Set(raw.relations.map(r => r.kind ?? (r.evidence ? 'runtime' : 'code')))
    const item = (cls: string, text: string) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s }
    // On a phone the legend folds into one button that opens it; wide, it is a heading.
    const toggle = document.createElement('button')
    toggle.className = 'a-toggle'
    toggle.textContent = 'Arrows'
    toggle.setAttribute('aria-expanded', String(box.classList.contains('open')))
    toggle.onclick = () => toggle.setAttribute('aria-expanded', String(box.classList.toggle('open')))
    const parts: HTMLElement[] = [item('a-head', 'Arrows'), toggle, item('a-code', 'uses in code')]
    if (kinds.has('runtime')) parts.push(item('a-runtime', 'calls at runtime'))
    // A map traced with the project's own tests tells the calls it could have seen and no test made,
    // when there are any: the dash is named only where one can be drawn.
    if (tree.relTraceable.some((t, k) => t && !tree.relSeen[k])) parts.push(item('a-unseen', 'calls not seen in tests'))
    if (renderer.warn) parts.push(item('a-problem', 'problems'))
    if (kinds.has('types')) {
      parts.push(item('a-types', 'type-only imports'))
      const b = document.createElement('button')
      b.textContent = showTypes ? 'Hide' : 'Show'
      b.title = showTypes ? 'Hide type-only imports: compile-time coupling, not use' : 'Show type-only imports, dotted'
      b.setAttribute('aria-label', showTypes ? 'Hide type-only imports' : 'Show type-only imports')
      b.onclick = () => {
        showTypes = !showTypes
        try { localStorage.setItem(TYPES_KEY, showTypes ? '1' : '0') } catch { /* private mode */ }
        void swapModel(raw, 0, showTypes ? 'Type-only imports shown, dotted' : 'Type-only imports hidden')
      }
      parts.push(b)
    }
    box.replaceChildren(...parts)
    box.hidden = false
  }
  arrowLegend()

  /** In the Requests view, the endpoint card i is or is in; -1 outside any. */
  const requestOf = (i: number) => { for (let a = i; a > 0; a = tree.parent[a]) if (endpointOf(tree.els[a])) return a; return -1 }
  // A link names a place: open there. The place (`in`) fills the view and the selection (`at`) is
  // selected in it; with only a selection, it is framed among its neighbours. `file` finds a file's
  // card (the Requests view has its own ids), and `line` opens it there.
  {
    const q = new URLSearchParams(location.search)
    const lens = q.get('lens')
    if (lens && lenses.some(l => l.name === lens)) setLens(lens as LensName)
    const at = tree.byId.get(q.get('at') ?? '') ?? -1, inside = tree.byId.get(q.get('in') ?? '') ?? -1
    const file = q.get('file'), line = Number(q.get('line')) || 0
    // Back from another view with the Requests card left (`req`): that card, when it shows the file or stands for it (an endpoint, its response).
    const left = view === 'requests' ? tree.byId.get(q.get('req') ?? '') ?? -1 : -1
    const leftOk = left > 0 && !!file && (tree.els[left].metadata?.path === file || (!tree.els[left].metadata?.path && requestOf(left) > 0 && tree.children[requestOf(left)].some(k => stepRole(tree.els[k]) === 'step' && tree.els[k].metadata?.path === file)))
    // An arrow being followed, with its call open, as the link names it: a file named with it is read over it, selecting nothing.
    const w = wireFromWords(q.get('wire'), q.get('call'), q.get('cite'))
    const target = at > 0 ? at : leftOk ? left : file && !w ? cardOf(file, left > 0 ? left : inside) : -1
    // Selected first, so the frame leaves room for the panel it opens.
    if (target > 0) select(target)
    // The place named is the place framed: a leaf the map ends at rests as the wheel left it, so the address it gives back is the same.
    const framed = inside > 0 ? inside : target
    if (framed > 0) setFrame(framed, framed === inside)
    // The file read where the link was taken, over the selection (its own card, or the card it is in).
    const readCard = !file || !line || w ? -1 : target > 0 && tree.els[target].metadata?.path === file ? target : cardOf(file, target > 0 ? target : inside)
    if (readCard > 0) void openCode(readCard, line, null, false, true)
    // The request being followed, where the selection is a stop outside it (its caller): its route comes back with the stop.
    // The caller it is followed from, where several call it: the place keeps which.
    inv.chooseCaller(q.get('from'))
    if (view === 'requests' && q.get('req')) inv.follow(q.get('req'))
    // The change gone to under the Changed lens, wherever the list has it now; said when the list has it no more.
    const change = q.get('change')
    if (change && renderer.lens?.name === 'changed' && !inv.goChangeWord(change)) controls.toast.show('The change this link named is no longer in the list of what changed')
    if (w) restoreWire(w)
    if (w && file && line) readCited(file, line, true)
    // An open problem, with its what-if when the link says so.
    const named = q.get('problem')
    if (named) restoreProblem({ key: named, whatIf: q.get('whatif') === '1' }, !w)
    // The selected card's Why, or its comparison, framing the cards it is about.
    const rank = q.get('rank')
    if (target > 0 && (rank === 'why' || rank === 'compare')) restoreRank(rank, !w && !named)
    places.update(controls.view())
    // Arrived from another view by a pick in the panel or search: focus is on what was picked.
    let crossed = false
    try { crossed = sessionStorage.getItem(CROSSED) === '1'; sessionStorage.removeItem(CROSSED) } catch { /* storage blocked */ }
    if (crossed && target > 0 && !(file && line)) focusHeading()
  }
  /**
   * The view switch keeps your subject: Architecture's two layouts share ids. The Requests view
   * has its own, so the subject crosses by its file, and the Requests card you were on rides along
   * in the address (`req`): coming back to the same file, that card is selected again (an endpoint,
   * its response, or the step of withdraw rather than of the first endpoint that runs the file). An
   * endpoint crosses as its handler's file. A part crosses to the endpoints whose handlers it
   * holds: one is selected, several framed by their resource.
   */
  const viewLinks = () => {
    const v = controls.view()
    const subject = tree.byId.get(v.selected ?? v.here ?? '') ?? -1
    const file = subject > 0 ? tree.els[subject].metadata?.path ?? null : null
    const lens = renderer.lens?.name ?? null
    const req = view === 'requests' ? (subject > 0 && requestOf(subject) > 0 ? tree.els[subject].id : inv.routeWord(v.selected)) : new URLSearchParams(location.search).get('req')
    // Of a request's several callers, the one followed: it crosses with the request, either way.
    const from = req ? inv.callerWord() : null
    // Into Requests, from a part or file of this view.
    const intoRequests = (): PlaceWords => {
      const api = surface.api
      // Before the Requests model is here, the card left rides along unread, for Requests to resolve.
      if (!api) return { at: null, file, req }
      if (subject <= 0) return { at: null, file }
      // The endpoint the carried card is in.
      let ep = null as (typeof api.endpoints)[number] | null
      for (let a: string | null | undefined = req; a && !ep; a = api.parent.get(a)) ep = api.endpoints.find(x => x.id === a) ?? null
      if (file) {
        // The card itself comes back when it shows the same file (the endpoint and its response stand for its handler's).
        const own = ep?.cards.find(c => c.id === req)
        if (ep && (own ? own.path === file : ep.handler?.path === file)) return { at: req }
        const card = ep?.cards.find(c => c.path === file)
        return card ? { at: card.id } : { at: null, file }
      }
      const ids = endpointsUnder(tree, subject, api)
      if (ep && ids.includes(ep.id)) return { at: ep.id }
      if (ids.length === 1) return { at: ids[0] }
      if (!ids.length) return { at: null }
      // Several: the resource they share.
      const up = (id: string) => { const out: string[] = []; for (let a: string | null | undefined = id; a; a = api.parent.get(a)) out.push(a); return out }
      const common = ids.map(up).reduce((acc, chain) => acc.filter(a => chain.includes(a)))
      return { at: null, in: common[0] ?? null }
    }
    // Out of Requests: a file as itself; an endpoint, or a card of one with no file (its response), as its handler's file.
    // A card outside every endpoint with no file (a request's caller, the stop current on its route) crosses as the same part there.
    const fromRequests = (): PlaceWords => {
      const r = subject > 0 ? requestOf(subject) : -1
      const ep = r > 0 ? surface.api?.endpoints.find(x => x.id === tree.els[r].id) : null
      const part = subject > 0 && v.selected === tree.els[subject].id && r <= 0 && !file && archEls().some(e => e.id === tree.els[subject].id) ? tree.els[subject].id : null
      return part ? { at: part, req, from } : { at: null, file: file ?? ep?.handler?.path ?? null, req, from }
    }
    // Within this view (Architecture's other layout) the code being read comes along too.
    // The reader as it is now, not the address, which a close a moment ago has not caught up with.
    const reading = reader.reading
    for (const a of document.querySelectorAll<HTMLAnchorElement>('#views a, .layout-menu a')) {
      const base = (a.dataset.base ??= a.getAttribute('href') ?? '')
      const toRequests = new URLSearchParams(base).get('view') === 'requests'
      a.href = toRequests === (view === 'requests')
        ? placeUrl(base, { at: v.selected, in: v.here, lens, req: view === 'requests' ? null : req, from: inv.callerWord(), file: reading?.path ?? null, line: reading?.line ?? null })
        : placeUrl(base, toRequests ? { ...intoRequests(), from } : fromRequests())
    }
  }
  // A link is brought up to date as it is used, not only on the timer: picked mid-flight, it carries
  // the selection just made.
  for (const type of ['pointerdown', 'focusin', 'keydown'] as const) {
    addEventListener(type, e => { if ((e.target as Element | null)?.closest?.('#views a, .layout-menu a')) viewLinks() }, true)
  }

  // Live models: the dev server pushes an event when a workspace's LikeC4 files change. The new
  // version replaces the old in place: unchanged containers keep their layout, survivors glide
  // to their new places, new cards grow out of their parent, and changes glow for a moment. Its
  // version count (liveVersion) is declared with the problems, which read it from the first place.
  const swapModel = async (json: ModelJson, buildMs = 0, said?: string) => {
    raw = json
    const swapStart = performance.now()
    const next = new Tree(json, { types: showTypes })
    const aspect = rootAspect
    const nextJobs = layoutJobs(next, coupling, aspect)
    stableOrder(tree, jobs, next, nextJobs)
    const { reused, rerun } = reuseLayouts(tree, jobs, local, next, nextJobs)
    swapping++
    const fresh = await (rerun.length ? runLayout(rerun) : Promise.resolve(new Map<number, LocalLayout>())).finally(() => { swapping-- })
    const nextLocal = new Map([...reused, ...fresh])
    const target = placeWorld(next, nextLocal)
    const diff = diffModels(tree, next)
    const start = startRects(world, next, target, diff.oldIndex)
    // Per card, by id: open before this update (and not still opening from nothing in the last one).
    const wasOpen = new Uint8Array(next.size)
    for (let k = 1; k < next.size; k++) { const j = diff.oldIndex[k]; wasOpen[k] = j > 0 && tree.children[j].length > 0 && (!morph || morph.wasOpen[j]) ? 1 : 0 }
    // The same layout as the move under way ends at: the same cards, each ending exactly where it
    // would have (layout is deterministic; deep in a map a visible move is under 1e-9 world units).
    const sameEnd = !!morph && !diff.added.length && !diff.removed.length && next.els.every((_, k) => {
      const j = diff.oldIndex[k]
      return j >= 0 && [0, 1, 2, 3].every(q => morph!.to.rect[j * 4 + q] === target.rect[k * 4 + q])
    })
    const live: World = { rect: start.rect.slice(), content: start.content.slice(), local: nextLocal }

    // Keep what you are looking at where it is on screen, the selection if there is one, else
    // what is under the screen centre: the camera moves with it.
    const cam0: [number, number, number] = [cam.x, cam.y, cam.z]
    let cam1 = cam0
    let anchor = renderer.selected > 0 ? renderer.selected : renderer.pick(cam.w / 2, cam.h / 2)
    while (anchor > 0 && !next.byId.has(tree.els[anchor].id)) anchor = tree.parent[anchor]
    // A card asked for that this version no longer has: the nearest part holding it that it still has.
    if (intent.kind === 'card' || intent.kind === 'rest') {
      const was = tree.byId.get(intent.id) ?? -1
      let a = was
      while (a > 0 && !next.byId.has(tree.els[a].id)) a = tree.parent[a]
      intent = a > 0 ? { kind: a === was ? intent.kind : 'card', id: tree.els[a].id } : a === 0 ? { kind: 'whole' } : { kind: 'free' }
    }
    // Cards framed together: those this version still has, framed together; none, and the camera is the reader's.
    if (intent.kind === 'cards') {
      const ids = intent.ids.filter(id => next.byId.has(id))
      intent = ids.length ? { kind: 'cards', ids, still: null } : { kind: 'free' }
    }
    if (anchor > 0) {
      const o = world.rect, n = target.rect, a = next.byId.get(tree.els[anchor].id)!
      const z1 = cam.z * (o[anchor * 4 + 2] / n[a * 4 + 2])
      const [sx, sy] = cam.toScreen(o[anchor * 4], o[anchor * 4 + 1])
      cam1 = [n[a * 4] - (sx - cam.w / 2) / z1, n[a * 4 + 1] - (sy - cam.h / 2) / z1, z1]
    }

    const prev = renderer
    const remap = (i: number) => (i > 0 ? next.byId.get(tree.els[i].id) ?? -1 : -1)
    const nextRenderer = new Renderer(app, next, live, cam)
    nextRenderer.ranking = rankFor(next)
    nextRenderer.hud = prev.hud
    nextRenderer.pointer = prev.pointer
    nextRenderer.selected = remap(prev.selected)
    nextRenderer.target = remap(prev.target)
    const t = now()
    for (const i of diff.changed) nextRenderer.flash.set(i, { color: 0x93c5fd, t0: t })
    for (const i of diff.added) nextRenderer.flash.set(i, { color: 0x6ee7b7, t0: t })
    app.stage.removeChild(prev.stage)
    app.stage.addChildAt(nextRenderer.stage, 0)
    prev.destroy()

    // The problem being read survives an update that keeps it: found again by its kind and its two cards.
    // A cycle is a pair either way round (a tangle's order follows its counts); the others keep their direction.
    // The selection it was opened over and the control with focus come back with it.
    const active = details.contains(document.activeElement) ? document.activeElement as HTMLElement : null
    // The focused control by what it is: in a relation's row, that relation's two ends and the control's place in the row; else the heading, or a button's words.
    const relId = (t: Tree, k: number) => `${t.els[t.rels[k * 2]].id}>${t.els[t.rels[k * 2 + 1]].id}>${t.relKind[k]}`
    const row = active?.closest<HTMLElement>('li[data-rel]')
    // A citation is its path and line (its tooltip's start), so a line added before it does not take its place.
    const focus = !active ? null : row ? { rel: relId(tree, Number(row.dataset.rel)), at: [...row.querySelectorAll('button')].indexOf(active as HTMLButtonElement), cite: active.classList.contains('cite') ? active.title.split(': ')[0] : '' } : { tag: active.tagName, text: active.textContent }
    const keep = problems && problemAt >= 0 ? { shown: problemShown(), key: problemKey(tree, problems.list[problemAt]), over: edgeReturn.selected > 0 ? tree.els[edgeReturn.selected].id : null, focus } : null
    tree = next; jobs = nextJobs; local = nextLocal; world = live; renderer = nextRenderer
    problems = problemsOf(next)
    problemAt = keep && problems ? findProblem(next, problems, keep.key) : -1
    edgeReturn = { selected: -1, list: null }
    lenses.splice(0, lenses.length, ...buildLenses(next))
    renderer.lens = lenses.find(l => l.name === prev.lens?.name) ?? null
    lensBar.setLenses(lenses)
    lensBar.show(renderer.lens)
    outlined = -1
    // The count of changes is the new model's, and of problems; a pinned panel spoke of the old one.
    changesChip()
    problemsChip()
    unpin()
    minimap.tree = next; minimap.world = live; lastMini = ''; neighbourhood.tree = next; neighbourhood.world = live; neighbourhood.hide()
    code.reset(next)
    controls.swap({ tree: next, world: live, renderer })
    showDetails()
    if (keep?.shown && problemAt >= 0) {
      // Opened over a selection: the arrow panel takes it as where Esc returns, as when first opened.
      renderer.selected = next.byId.get(keep.over ?? '') ?? -1
      showProblem(problemAt)
      // The control with focus, found again by what it opens (a citation's path and line), else its words.
      const f = keep.focus
      const control = !f ? null : 'rel' in f
        ? (() => {
          const li = [...details.querySelectorAll<HTMLElement>('li[data-rel]')].find(li => relId(next, Number(li.dataset.rel)) === f.rel)
          const buttons = [...(li?.querySelectorAll<HTMLElement>('button') ?? [])]
          // A citation that is gone leaves focus on its relation's own button, in the same row.
          return (f.cite ? buttons.find(b => b.classList.contains('cite') && b.title.split(': ')[0] === f.cite) : buttons[Number(f.at)]) ?? buttons[0] ?? null
        })()
        : f.tag === 'H2' ? details.querySelector<HTMLElement>('h2') : [...details.querySelectorAll<HTMLElement>('button')].find(e => e.textContent === f.text) ?? null
      if (control?.tagName === 'H2') control.tabIndex = -1
      control?.focus({ preventScroll: true })
    } else if (keep?.shown) {
      // The problem is gone: back to the selection it was opened over, as Esc would, focus on its heading.
      const over = next.byId.get(keep.over ?? '') ?? -1
      if (over > 0) select(over)
      if (keep.focus) focusHeading()
    }
    refreshSurface()
    // What the reader asked to see is framed at each step of the move (stepMorph); an update
    // arriving while the last one still moves into place starts from where that one had got to.
    // A free camera already moving (a jump of the reader's, a wheel, a glide) is theirs: this move
    // leaves it be. So is one they took during the last update's move when this one ends at the
    // same layout (the same update again); an update that lays the map out otherwise moves the
    // camera with what it shows from where the reader left it.
    const theirs = intent.kind === 'free' && (!cam.settled || (sameEnd && morph!.handsOff))
    morph = { t0: t, dur: 700, e: 0, from: start, to: target, wasOpen, cam0, cam1, handsOff: theirs, gap: null }
    // A camera settled on what the reader asked to see closes any gap to its framing in the new
    // version over the move (a flight to it is sent there instead, on its own clock).
    const f0 = cam.settled ? framed() : null
    if (f0) morph.gap = { of: intent, d: [cam.x - f0.x, cam.y - f0.y, Math.log(cam.z / f0.z)] }
    liveVersion++
    // An update that changed nothing (a file written twice) says nothing, so it never hides one that did.
    const changed = diff.added.length + diff.removed.length + diff.changed.length + diff.arrowsAdded + diff.arrowsRemoved + diff.evidenceChanged + diff.viaChanged > 0
    if (said || changed) controls.toast.show(said ?? `Map updated · ${describeDiff(diff, next)}`)
    marked = ''
    markProblems()
    arrowLegend()
    console.info(`live update: ${rerun.length} of ${nextJobs.length} layouts redone · build ${buildMs} ms · swap ${Math.round(performance.now() - swapStart)} ms`)
    // The stage changed shape while this version was being laid out: lay it out for the new one.
    if (rootAspect !== aspect) { rootAspect = aspect; reshape() }
  }
  /** Advances the morph: positions and the camera move together from the old version to the new. */
  const stepMorph = (t: number) => {
    if (!morph) return
    const u = Math.min(1, (t - morph.t0) / morph.dur)
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
    const r = world.rect, c = world.content, fr = morph.from.rect, fc = morph.from.content, tr = morph.to.rect, tc = morph.to.content
    for (let k = 0; k < r.length; k++) r[k] = fr[k] + (tr[k] - fr[k]) * e
    for (let k = 0; k < c.length; k++) c[k] = fc[k] + (tc[k] - fc[k]) * e
    const [x0, y0, z0] = morph.cam0, [x1, y1, z1] = morph.cam1
    morph.e = e
    // What the reader asked to see is framed where it now is, or a flight to it sent there. Else the
    // camera moves with what it shows until the reader moves it (a wheel, a pan, a jump): then it is theirs.
    if (!reframe() && !morph.handsOff && (x0 !== x1 || y0 !== y1 || z0 !== z1)) {
      const z = Math.exp(Math.log(z0) + (Math.log(z1) - Math.log(z0)) * e)
      cam.steer(() => cam.set(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, z))
    }
    renderer.router.invalidate()
    if (u >= 1) morph = null
  }
  let pending: Promise<void> = Promise.resolve()
  import.meta.hot?.on('model:update', ({ name }: { name: string }) => {
    if (name !== modelFile) return
    // One swap at a time, in order.
    pending = pending.then(async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}models/${name}.json?v=${Date.now()}`)
      // A view the new upload no longer has (its last endpoint gone): back to the architecture, as it is now.
      if (!res.ok || !res.headers.get('content-type')?.includes('json')) { if (view) { const q = new URLSearchParams(location.search); q.delete('view'); location.replace(`?${q}`) } return }
      const json = await res.json(); published = json.published; lastCrumb = null; await swapModel(view === 'requests' ? named(json) : json, json.buildMs ?? 0)
    }).catch(e => console.error(e))
  })
  // A newly published map gets its tab without a reload.
  import.meta.hot?.on('models:index', () => renderModelTabs($('models'), $('views'), $('layout'), modelName, new URLSearchParams(location.search).get('n'), view, coupling))



  // Frame loop: animations run every frame, so the scene always renders.
  const cpu = ring(240), delta = ring(240)
  let last = renderer.frame(now())
  const crumbs = $('crumbs'), stats = $('stats')
  let lastCrumb: string | null = null, lastMini = ''
  // The age in the breadcrumb is read again each minute.
  setInterval(() => { lastCrumb = null }, 60_000)
  const tick = (dt: number) => {
    const start = performance.now()
    const t = now()
    controls.tick(dt, t)
    cam.step(t, dt)
    stepMorph(t)
    inv.beforeFrame(t)
    last = renderer.frame(t)
    inv.afterFrame()
    code.update(renderer.codeSlots, cam.w, cam.h, renderer.pointer)
    overview.tick()
    const path = renderer.breadcrumb()
    // Reading a file on the map, the minimap steps back: still there to click, no longer over the code.
    const here = path[path.length - 1] ?? 0
    const readingCode = here > 0 && !tree.children[here].length && !!tree.els[here].metadata?.path
    minimapEl.classList.toggle('faint', readingCode)
    // Looking up with Space, the minimap keeps marking the place you will return to.
    if (!overview.active) minimap.here = here
    const miniKey = `${cam.x},${cam.y},${cam.z},${minimap.here},${minimapEl.clientWidth}`
    if (miniKey !== lastMini && !minimapEl.classList.contains('whole') && minimapEl.getClientRects().length) { lastMini = miniKey; minimap.draw(cam) }
    // Nothing but a card's empty inside on screen (a drag went past its children): say how back.
    emptyHint.hidden = last.inView > 0 || readingCode || cam.flying
    const key = path.join('/')
    if (key !== lastCrumb || crumbsStale) {
      crumbsStale = false
      lastCrumb = key
      neighbourhood.hide()
      crumbs.replaceChildren(...[0, ...path].map((i, k) => {
        const b = document.createElement('button')
        // Every view names the map as the map's own title (Requests' model adds " · requests").
        b.textContent = i === 0 ? mapTitle() : tree.els[i].title
        b.title = b.textContent
        b.onclick = () => controls.go(i)
        // Resting on a crumb, or reaching it by keyboard, shows where that place sits among its siblings.
        b.onpointerenter = e => { if (e.pointerType === 'mouse') neighbourhood.show(i, path, b) }
        b.onpointerleave = () => neighbourhood.hide()
        b.onfocus = () => { if (b.matches(':focus-visible')) neighbourhood.show(i, path, b) }
        b.onblur = () => neighbourhood.hide()
        if (k === path.length) { b.className = 'here'; b.setAttribute('aria-current', 'location') }
        return b
      }), ...provenance(published, uploaded))
      // A long path gives way in its middle: the map, the place you are in and its parent stay.
      const buttons = [...crumbs.querySelectorAll('button')]
      for (let k = 1; k < buttons.length - 2 && crumbs.scrollWidth > crumbs.clientWidth + 1; k++) { buttons[k].textContent = '…'; buttons[k].style.flex = 'none' }
      // The tab names the place, the map and how it is shown: "War · Knights of Darkness: Architecture".
      document.title = `${here > 0 ? `${tree.els[here].title} · ` : ''}${mapTitle()}: ${shownAs}`
      if (!cam.flying && !edgeOpen()) showOutline()
    }
    if (!cam.flying && outlined !== here && renderer.selected <= 0 && !edgeOpen()) showOutline()
    placeIntro()
    markProblems()
    // Back from a problem: once landed, its row in the outline takes focus (a redraw on the way may have moved it).
    if (problemFocus && problems && !cam.flying && !edgeOpen()) {
      const want = problemFocus, list = problems
      problemFocus = null
      // After the grip has settled on a redraw this frame (it folds an outline), so the sheet stays open:
      // an explicit return to the list keeps a phone's sheet open on it.
      queueMicrotask(() => {
        const row = (k: number) => (k >= 0 ? details.querySelector<HTMLElement>(`.d-problems [data-problem="${k}"]`) : null)
        if (details.classList.contains('collapsed')) setSheet(true)
        ;(row(findProblem(tree, list, want)) ?? row(findProblem(tree, list, originKey)) ?? details.querySelector<HTMLElement>('.d-problems > summary'))?.focus()
      })
    }
    push(cpu, performance.now() - start)
    push(delta, dt)
  }
  app.ticker.add(t => { if (!manual) tick(t.deltaMS) })

  setInterval(() => {
    const d = values(delta), c = values(cpu)
    stats.textContent = [
      `${tree.size - 1} elements · ${tree.rels.length / 2} relations · layout ${layoutMs.toFixed(0)} ms`,
      `fps ${(1000 / (d.reduce((a, b) => a + b, 0) / (d.length || 1))).toFixed(0)} · frame p50 ${pct(c, 0.5).toFixed(1)} ms · p95 ${pct(c, 0.95).toFixed(1)} ms`,
      `drawn ${last.nodes} cards · ${last.texts} labels · ${last.edges} edges · ${last.chips} off-screen`,
    ].join('\n')
    // The minimap is for finding your way once the whole map is no longer in view.
    const whole = renderer.breadcrumb().length === 0 && cam.z <= (frameFor(0).z * 1.15)
    minimapEl.classList.toggle('whole', whole)
    if (!cam.flying && !overview.active) { places.update(controls.view()); viewLinks() }
    watchIntro()
    zoomBar.show(cam.z, renderer.wholeZ || frameFor(0).z, (k => (k ? tree.els[k] : null))(renderer.breadcrumb().at(-1)))
    // Back under the thumb on a phone, once there is somewhere to go back to.
    $('thumb-back').hidden = !matchMedia(SHEET).matches || !places.canBack
    measureHud()
  }, 250)

  // Frame stats are for developers: shown while loading, then only with ?stats in the address.
  $('stats').hidden = !new URLSearchParams(location.search).has('stats')
  const gl = (app.renderer as unknown as { gl?: WebGL2RenderingContext }).gl
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info')
  Object.assign(window, {
    __spike: {
      ready: true, cam, controls, minimap, layoutMs, loadMs: performance.now() - t0,
      get tree() { return tree }, get world() { return world }, get renderer() { return renderer },
      get liveVersion() { return liveVersion }, get morphing() { return morph != null }, swapModel,
      gpu: dbg && gl ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
      get problems() { return problems }, get problemAt() { return problemAt }, openProblem, inv,
      /** Which pages call which endpoints: an open feature's panel is drawn for the last time once this settles. */
      pageCalls,
      /** The framing cards shown together get (frameCards), and what the camera is following. */
      frameCards, get intent() { return intent },
      code, fit, safeTop, freeFrames, fly: (i: number) => controls.go(i), select, setLens, unhover: () => { renderer.pointer = null }, last: () => last, id: (s: string) => tree.byId.get(s) ?? -1,
      frames: () => ({ cpu: values(cpu), delta: values(delta) }),
      resetFrames: () => { cpu.k = delta.k = 0; cpu.full = delta.full = false },
      /** Recording: stop real time, then advance the scene by exact steps. */
      manual: (on: boolean) => { manual = on; simNow = performance.now(); if (on) app.ticker.stop(); else app.ticker.start() },
      advance: (ms: number) => { simNow += ms; tick(ms); app.render() },
      now,
    },
  })
}

main().catch(e => {
  $('stats').hidden = true
  void cannotOpen(e)
  console.error(e)
})
