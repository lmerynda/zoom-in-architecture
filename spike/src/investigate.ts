// The investigations the page runs, and what each puts on the journey bar and the map: a request's
// route, the map's problems (with a what-if preview), what changed (ghost routes, new arrows drawing
// in, the structure before while C is held), and why a card ranks where it does by coupling. Which
// journey shows is worked out from the page's state each frame: an open problem first, then the
// Changed lens, then a request's route.
import type { Camera } from './camera'
import { changeItems, ghostPairs, sinceText, type ChangeItem } from './changes'
import { endpointOf, requestRoute, routeWalk, type RequestRoute, type RouteStop, type RouteWalk } from './endpoints'
import { JourneyBar, type Journey, type Stop } from './journey'
import { importance, rankKey, rankParts, ranks } from './layout'
import type { ModelJson, Tree } from './model'
import { COLOR, drawOverlay, emptyOverlay, type OverlayRoute, type OverlayState } from './overlay'
import { problemLine, whatIf, type Problem, type ProblemReport, type WhatIf } from './problems'
import { rival, whyRank } from './rank'
import type { RankPlace } from './controls/logic'
import type { Renderer } from './render'

/** What the page gives the investigations: its state as it is now, and the moves it makes. */
export interface Host {
  tree(): Tree
  renderer(): Renderer
  cam: Camera
  now(): number
  view: string | null
  modelName: string
  reducedMotion(): boolean
  problems(): ProblemReport | null
  problemAt(): number
  problemShown(): boolean
  openProblem(k: number): void
  /** Puts the open problem down, as Esc does. */
  closeProblem(): void
  /** The problems' marks are set again (a what-if borrowed them). */
  remark(): void
  lens(): string | null
  setLens(name: 'structure' | 'changed'): void
  select(i: number): void
  inspect(a: number, b: number): void
  /** The arrow a → b in the panel, its two cards framed open together as an open problem's are. */
  openArrow(a: number, b: number): void
  frame(nodes: number[]): void
  /** The Requests model: this view's in Requests, the one beside it in Architecture; null until known. */
  requests(): ModelJson | null
  /** A file's card nearest `near`, or -1. */
  cardOf(path: string, near: number): number
  /** The address of a Requests card, `at`, on the route of the request `req` (its endpoint's id), followed from caller `from` where it has several (null: none chosen). */
  requestsHref(at: string, req: string, from: string | null): string
  toast(text: string, hint?: string): void
  announce(text: string): void
}

/** The endpoint a Requests element is in: its own id when it is one, else the nearest ancestor that is. */
const endpointIn = (m: ModelJson, id: string) => {
  const byId = new Map(m.elements.map(e => [e.id, e]))
  for (let e = byId.get(id); e; e = e.parent ? byId.get(e.parent) : undefined) if (endpointOf(e, e.parent ? byId.get(e.parent)?.title : '')) return e.id
  return null
}

/** A stop as the bar says it: its line and stores; seen in tests or only read from code; a caller mapped with no cited call of it, so. */
export function stopOf(s: RouteStop): Stop {
  if (s.kind === 'caller' && s.uncited) return { label: s.label, sub: 'mapped · no cited call', tone: 'unsupported', title: `${s.label} · mapped as a caller of this request, and none of its cited lines makes it` }
  const sub = [s.line ? `line ${s.line}` : '', ...s.stores].filter(Boolean).join(' · ')
  const tone = s.seen === true ? 'observed' : s.seen === false ? 'inferred' : 'plain'
  const said = s.seen === true ? 'seen running in the tests' : s.seen === false ? 'read from code; no test ran it' : ''
  return { label: s.label, sub: sub || (s.kind === 'caller' ? 'calls it' : ''), tone, title: [s.label, sub, said].filter(Boolean).join(' · ') }
}

const ITEM_WORD: Record<ChangeItem['kind'], string> = { endpoint: 'endpoint', crossing: 'crossing', dependency: 'dependency', part: 'part', moved: 'moved file' }

export class Investigations {
  readonly bar = new JourneyBar()
  private overlay: OverlayState = emptyOverlay()
  /** The request whose route is followed: its endpoint's Requests id; dismissed ones stay down until another is picked. */
  private route: (RequestRoute & { endpoint: string }) | null = null
  /**
   * The caller the route is followed from, where several call it (a fork): by id, picked on the bar,
   * by selecting a caller, or from the place; kept for the next request it calls too. Null: the first.
   */
  private caller: string | null = null
  private dismissed: string | null = null
  /** The stop last named (by the place, or gone to on the bar), by its Requests id: in Architecture, where stops share a file's card, the one meant. */
  private stopAt: string | null = null
  private changeAt = -1
  /** A what-if being previewed: the problem (by its place in the list now) and the graph's answer. */
  private preview: { k: number; w: WhatIf } | null = null
  /** C held, or the hold button pressed: the structure before shows. */
  private comparing = false
  private revealFrom = -1
  private lensWas: string | null = null
  /** Laid out by coupling, the open Why: whose, its siblings outlined, and the compared card's while comparing. */
  private why: { i: number; partners: number[]; compared: number[] | null } | null = null
  private treeSeen: Tree | null = null
  private version = 0
  private banner = document.createElement('div')

  constructor(private host: Host) {
    this.banner.className = 'compare-banner'
    this.banner.hidden = true
    this.banner.setAttribute('role', 'status')
    document.body.append(this.banner)
    // C held shows the structure before; let go, now. Only from the map or the page, never while typing.
    addEventListener('keydown', e => {
      if (e.key.toLowerCase() !== 'c' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable], [role="dialog"]')) return
      this.compare(true)
    })
    addEventListener('keyup', e => { if (e.key.toLowerCase() === 'c') this.compare(false) })
    addEventListener('blur', () => this.compare(false))
  }

  // --- Requests: the route of the endpoint in play.

  /** Follows the endpoint that Requests element `id` is in (its route stays until left or another is followed). */
  follow(id: string | null) {
    const m = this.host.requests()
    if (!m || !id) return
    this.stopAt = id
    const ep = endpointIn(m, id)
    if (!ep || ep === this.route?.endpoint || ep === this.dismissed) return
    const r = requestRoute(m, ep)
    if (!r) return
    // A request with no route still takes the bar, to say why there is none.
    this.route = { endpoint: ep, ...r }
    this.dismissed = null
  }

  /** The endpoint followed, by its Requests id, for the place; null when none is. */
  requestWord(): string | null { return this.route?.endpoint ?? null }

  /** The followed route as one walk: the caller chosen, then the shared path (routeWalk). */
  private walk(): RouteWalk | null { return this.route ? routeWalk(this.route, this.caller) : null }

  /** The caller followed, for the place, while the route has several to choose from; null otherwise. */
  callerWord(): string | null {
    const w = this.walk()
    return w?.fork ? w.fork.options[w.fork.chosen].id : null
  }

  /** Follows the route from caller `id` (a Requests id) where it is one of several; a place setting it back (null: the first). */
  chooseCaller(id: string | null) { this.caller = id }

  /**
   * The request being followed, by its endpoint's Requests id, for the address of the Requests view
   * while the place's selection `at` (a Requests id) does not name it already: a stop outside the
   * endpoint, its caller.
   */
  routeWord(at: string | null): string | null {
    const r = this.route, m = this.host.requests()
    if (!r || !m || this.host.view !== 'requests') return null
    return at && endpointIn(m, at) === r.endpoint ? null : r.endpoint
  }

  /** The card a route's stop is in this view: the Requests card itself, or in Architecture the file (a caller's part, the answer at its handler). */
  private stopCard(s: RouteStop): number {
    const t = this.host.tree()
    if (this.host.view === 'requests') return t.byId.get(s.id) ?? -1
    if (s.path) return this.host.cardOf(s.path, 0)
    if (s.kind === 'caller') return t.byId.get(s.id) ?? -1
    const first = this.route?.path.find(x => x.kind === 'step' && x.path)
    return first?.path ? this.host.cardOf(first.path, 0) : -1
  }

  private requestJourney(): Journey | null {
    const r = this.route, w = this.walk()
    if (!r || !w) return null
    const sel = this.host.renderer().selected
    // The stop on the card selected: in Architecture, where a handler and its answer share the file's card, the one last named.
    const named = sel > 0 && !r.gap ? w.stops.findIndex(s => s.id === this.stopAt && this.stopCard(s) === sel) : -1
    const at = named >= 0 ? named : sel > 0 && !r.gap ? w.stops.findIndex(s => this.stopCard(s) === sel) : -1
    const arch = this.host.view !== 'requests'
    const go = (s: RouteStop) => {
      this.stopAt = s.id
      const j = this.stopCard(s)
      if (j > 0) this.host.select(j)
      else this.host.toast(`${s.label} has no card in this view`)
    }
    return {
      kind: 'request', title: r.title, route: true, at,
      ...(r.gap ? { stops: [], note: r.gap } : { stops: w.stops.map(stopOf), legend: r.traced ? '● seen in tests · ○ read from code' : 'read from code: not traced' }),
      // Its callers each call it on their own: a fork at the first stop, one followed at a time. The
      // place left keeps the caller it had: the new one is taken once the move is recorded.
      ...(w.fork && !r.gap ? { fork: { at: 0, options: w.fork.options.map(stopOf), chosen: w.fork.chosen, choose: (q: number) => { const c = w.fork!.options[q]; go(c); this.caller = c.id; this.host.announce(`Following ${r.title} from ${c.label}`) } } } : {}),
      go: k => go(w.stops[k]),
      leave: () => { this.dismissed = r.endpoint; this.route = null; this.host.announce(`Left the route of ${r.title}`) },
      ...(arch ? { extra: { text: 'Resume in Requests', label: `Resume ${r.title} in the Requests view`, href: this.host.requestsHref(sel > 0 && at >= 0 ? w.stops[at].id : r.endpoint, r.endpoint, this.callerWord()) } } : {}),
    }
  }

  // --- Problems: the list as a journey, a cycle as two opposing routes, and the what-if.

  private problemsJourney(): Journey | null {
    const report = this.host.problems()
    if (!report || !this.host.problemShown()) return null
    const t = this.host.tree()
    return {
      kind: 'problems', title: `${report.list.length} problem${report.list.length === 1 ? '' : 's'} on the map`, route: false, at: this.host.problemAt(),
      stops: report.list.map((p): Stop => ({ label: p.title, sub: problemLine(t, p, 0), tone: p.kind, title: p.why })),
      go: k => this.host.openProblem(k),
      leave: () => this.host.closeProblem(),
    }
  }

  /** The what-if for problem k: on previews it, off ends it; returns what the preview says, or null. */
  whatIf(k: number, on: boolean): WhatIf | null {
    const report = this.host.problems()
    this.preview = null
    if (on && report?.list[k]) {
      this.preview = { k, w: whatIf(this.host.tree(), report, k) }
      const p = report.list[k], w = this.preview.w
      this.host.announce(`Preview: without ${w.removed.length} use${w.removed.length === 1 ? '' : 's'}, ${p.title} ${w.survives ? 'is still found' : 'is gone'}`)
    }
    this.applyMarks()
    return this.preview?.w ?? null
  }

  /** Whether problem k's what-if is being previewed. */
  previewing(k: number): boolean { return this.preview?.k === k }

  /** The what-if being previewed, which the problems' marks are drawn from (problemMarks). */
  previewed(): { k: number; w: WhatIf } | null { return this.preview }

  /** What the map takes off and marks: muted relations here, the problems' marks redrawn from the preview by the host. */
  private applyMarks() {
    const r = this.host.renderer()
    const fork = this.forkMuted()
    r.mute = this.comparing ? new Set(this.host.tree().relNew.flatMap((n, k) => (n ? [k] : []))) : this.preview ? new Set(this.preview.w.removed) : fork.length ? new Set(fork) : null
    this.marked = this.forkKey()
    this.host.remark()
  }

  /** What the fork's marks were last taken for: the view, the request followed and its caller. */
  private marked = ''
  private forkKey(): string { return `${this.host.view}|${this.route?.endpoint ?? ''}|${this.callerWord() ?? ''}` }

  /**
   * In Requests, while a request's callers fork: each caller not followed has its arrows into the
   * endpoint taken off the map, so a selection's own drawing shows only the one followed; the
   * overlay draws the others as dashed forks into the route.
   */
  private forkMuted(): number[] {
    const rt = this.route, w = this.walk(), m = this.host.requests()
    if (!rt || rt.gap || !w?.fork || !m || this.host.view !== 'requests') return []
    const t = this.host.tree()
    const others = new Set(w.fork.options.filter((_, q) => q !== w.fork!.chosen).map(c => this.stopCard(c)).filter(i => i > 0))
    const out: number[] = []
    for (let k = 0; k < t.rels.length; k += 2) if (others.has(t.rels[k]) && endpointIn(m, t.els[t.rels[k + 1]].id) === rt.endpoint) out.push(k >> 1)
    return out
  }

  /** The routes a problem draws: each way of its ring, the flagged way in red, the way back grey, side by side. */
  private problemRoutes(p: Problem, k: number): OverlayRoute[] {
    const ghost = this.preview?.k === k
    if (p.kind === 'coupling') return ghost ? [{ a: p.a, b: p.b, color: COLOR.ghost, alpha: 0.7, width: 2, ghost: true, head: false }] : []
    const hops: [number, number][] = p.ring ? p.ring.slice(0, -1).map((x, j) => [x, p.ring![j + 1]]) : [[p.a, p.b]]
    return hops.map(([a, b]): OverlayRoute => {
      const flagged = (a === p.a && b === p.b) || !!p.both
      if (flagged && ghost) return { a, b, color: COLOR.ghost, alpha: 0.75, width: 2, ghost: true, side: 6 }
      return { a, b, color: flagged ? COLOR.flagged : COLOR.back, alpha: 0.95, width: flagged ? 3 : 2, side: 6 }
    })
  }

  // --- Changed: the list as a journey, ghosts, new arrows drawing in, the structure before.

  private changesJourney(): Journey | null {
    const t = this.host.tree()
    if (this.host.lens() !== 'changed' || !t.changed) return null
    const items = changeItems(t, t.changed)
    return {
      kind: 'changes', title: `Changed since ${sinceText(t.changed.since)}`, route: false, at: this.changeAt,
      legend: 'Hold C to see before',
      stops: items.map((c): Stop => ({ label: c.title, sub: c.how === 'moved' ? ITEM_WORD[c.kind] : `${c.how} ${ITEM_WORD[c.kind]}`, tone: c.how, title: `${c.how === 'moved' ? 'Moved' : c.how === 'added' ? 'New' : 'Removed'} ${ITEM_WORD[c.kind]}: ${c.title}` })),
      go: k => this.goChange(k),
      leave: () => this.host.setLens('structure'),
    }
  }

  /** Change k of the list, framed where it shows: its card selected, its arrow opened between its two cards, or a removed arrow's two ends with its ghost. */
  goChange(k: number) {
    const t = this.host.tree()
    if (!t.changed) return
    const c = changeItems(t, t.changed)[k]
    if (!c) return
    this.changeAt = k
    // Gone to under the lens as it is: the lens arriving (a link sets both before the first frame) does not reset it.
    this.lensWas = this.host.lens()
    if ((c.kind === 'dependency' || c.kind === 'crossing') && c.a > 0 && c.b > 0) {
      if (c.how === 'added') this.host.openArrow(c.a, c.b)
      else { this.host.frame([c.a, c.b]); this.host.announce(`Removed: ${c.title}, drawn as a ghost route`) }
    } else if (c.kind === 'moved' && c.a > 0) {
      this.host.select(c.a)
      this.host.announce(`Moved: ${c.title}`)
    } else if (c.a > 0) this.host.select(c.a)
    else this.host.toast(`${c.title} is no longer on the map`)
  }

  /**
   * The change gone to, in the address's words (ChangeItem.key), while the map still shows it: its
   * arrow in the panel (open, or folded back from following it), its card selected, or for one with
   * nothing to select (a removed arrow, a gone part) nothing else selected. Null otherwise.
   */
  changeWord(): string | null {
    const t = this.host.tree(), r = this.host.renderer()
    if (this.host.lens() !== 'changed' || !t.changed || this.changeAt < 0) return null
    const c = changeItems(t, t.changed)[this.changeAt]
    if (!c) return null
    const e = r.edge
    const shown = (c.kind === 'dependency' || c.kind === 'crossing') && c.how === 'added' ? !!e && ((e.s === c.a && e.t === c.b) || (e.s === c.b && e.t === c.a))
      : c.how !== 'removed' && c.a > 0 ? r.selected === c.a
        : r.selected <= 0 && !e
    return shown ? c.key : null
  }

  /** Goes to the change an address names, wherever the list has it now; false when the list has it no more. */
  goChangeWord(key: string): boolean {
    const t = this.host.tree()
    const k = t.changed ? changeItems(t, t.changed).findIndex(c => c.key === key) : -1
    if (k < 0) return false
    this.goChange(k)
    return true
  }

  /** The structure before, while held: new arrows go, removed ones come back, new parts are veiled, moved files point home. */
  compare(on: boolean) {
    const t = this.host.tree()
    if (on === this.comparing) return
    if (on && !t.changed) {
      // Only said for a press on the map, not for every C typed while the map has no earlier upload.
      if (document.activeElement === document.querySelector('#stage canvas')) this.host.toast('No earlier upload to compare with')
      return
    }
    this.comparing = on
    document.body.classList.toggle('comparing', on)
    this.banner.hidden = !on
    if (on) this.banner.textContent = `The structure before · ${sinceText(t.changed!.since)} · let go of C to come back`
    this.host.announce(on ? 'Showing the structure before' : 'Showing the structure now')
    this.applyMarks()
  }

  get isComparing() { return this.comparing }

  // --- Coupling: why a card ranks where it does.

  /** Adds Why #n? under the rank in a selected card's panel (Coupling layout only). */
  rankBox(panel: HTMLElement, i: number) {
    const t = this.host.tree(), at = panel.querySelector('.d-rank')
    if (!at || i <= 0) return
    const w = importance(t), key = rankKey(t), rank = ranks(t, key)
    const kept = this.why?.i === i ? this.rankPlace(i) : null
    if (!kept) this.why = null
    at.after(whyRank(t, i, w, key, rank, {
      show: s => { this.why = s ? { i, ...s } : null },
      inspect: (a, b) => this.host.inspect(a, b),
      select: j => this.host.select(j),
      frame: cards => this.host.frame(cards),
      reveal: e => e.scrollIntoView({ block: 'nearest', behavior: this.host.reducedMotion() ? 'auto' : 'smooth' }),
    }, kept))
  }

  /** Card i's Why, for its place: open, comparing, or closed (null). */
  rankPlace(i = this.host.renderer().selected): RankPlace | null {
    return this.why && this.why.i === i ? (this.why.compared ? 'compare' : 'why') : null
  }

  /**
   * A place's Why set back on card i, whose panel is shown: the box rebuilt open or comparing, the
   * comparison in view. The cards it is about, for a link to frame; null when it was so already.
   */
  restoreRank(panel: HTMLElement, i: number, s: RankPlace | null): number[] | null {
    const t = this.host.tree()
    if (i <= 0 || !panel.querySelector('.d-rank') || this.rankPlace(i) === s) return null
    const w = importance(t), key = rankKey(t), rank = ranks(t, key), other = rival(t, i, rank)
    const partners = rankParts(t, i, w, key, rank).partners.map(q => q.sibling)
    const comparing = s === 'compare' && other > 0
    this.why = s ? { i, partners, compared: comparing ? rankParts(t, other, w, key, rank).partners.map(q => q.sibling) : null } : null
    panel.querySelector('.d-why-rank')?.remove()
    this.rankBox(panel, i)
    if (comparing) panel.querySelector<HTMLElement>('.d-rank-compare')?.scrollIntoView({ block: 'nearest' })
    return !s ? null : comparing ? [i, other] : [i, ...partners]
  }

  // --- Each frame.

  /** Esc: a preview ends first, then the journey is left once nothing else is open. True when it did something. */
  escape(): boolean {
    if (this.comparing) { this.compare(false); return true }
    if (this.preview) {
      const k = this.preview.k
      this.whatIf(k, false)
      // The note's button says so too.
      const b = document.querySelector<HTMLElement>('.d-problem .d-whatif-toggle[aria-pressed="true"]')
      b?.click()
      return true
    }
    return false
  }

  /** Esc with nothing else open: the journey is left. */
  leave(): boolean {
    const j = this.bar.current
    if (!j) return false
    j.leave()
    return true
  }

  /**
   * A move that ends a journey frames its target for the room left once the bar has gone: the bar
   * goes now rather than at the next frame (whatever journey follows comes back then, and is framed for).
   */
  ending(kind: Journey['kind']) {
    if (this.bar.current?.kind === kind) this.bar.show(null)
  }

  /** Before the renderer draws: a new model version resets what pointed into the old one; new arrows draw in. */
  beforeFrame(t: number) {
    const tree = this.host.tree(), r = this.host.renderer()
    if (tree !== this.treeSeen) {
      // The first model is no new version: what a link opened on it before the first frame (a
      // problem's what-if) already points into it.
      const replaced = this.treeSeen != null
      this.treeSeen = tree
      this.version++
      if (replaced) {
        this.preview = null
        this.why = null
        this.changeAt = -1
      }
      if (replaced && this.route) { const m = this.host.requests(); const again = m && requestRoute(m, this.route.endpoint); this.route = again ? { endpoint: this.route.endpoint, ...again } : null }
      this.applyMarks()
      this.revealFrom = this.host.lens() === 'changed' ? t : -1
    }
    // The open problem changed: its preview ends with it.
    if (this.preview && (this.host.problemAt() !== this.preview.k || !this.host.problemShown())) { this.preview = null; this.applyMarks() }
    if (this.comparing && !r.mute) this.applyMarks()
    const lens = this.host.lens()
    if (lens !== this.lensWas) {
      this.lensWas = lens
      this.changeAt = -1
      this.revealFrom = lens === 'changed' ? t : -1
    }
    // In Requests the endpoint in play is followed as it is selected.
    if (this.host.view === 'requests' && r.selected > 0) this.follow(tree.els[r.selected].id)
    // Selecting one of the route's callers follows the route from it.
    if (r.selected > 0 && this.route && !this.route.gap) { const c = this.route.callers.find(s => this.stopCard(s) === r.selected); if (c) this.caller = c.id }
    // The caller followed changed (chosen, or the request): what its fork takes off the map follows.
    if (this.forkKey() !== this.marked) this.applyMarks()
    if (this.why && r.selected !== this.why.i) this.why = null
    r.freshReveal = this.revealFrom < 0 || this.host.reducedMotion() ? 1 : Math.min(1, (t - this.revealFrom) / 900)
  }

  /** After the renderer drew: the overlay, and the journey bar for the investigation in play. */
  afterFrame() {
    const r = this.host.renderer(), t = this.host.tree()
    const o = emptyOverlay()
    const report = this.host.problems()
    const k = this.host.problemAt()
    if (report && this.host.problemShown() && report.list[k]) o.routes.push(...this.problemRoutes(report.list[k], k))
    if (t.changed && (this.host.lens() === 'changed' || this.comparing)) {
      const items = changeItems(t, t.changed)
      for (const c of ghostPairs(items)) o.routes.push(this.comparing ? { a: c.a, b: c.b, color: COLOR.ghost, alpha: 0.9, width: 2.5 } : { a: c.a, b: c.b, color: COLOR.ghost, alpha: 0.55, width: 2, ghost: true })
      if (this.comparing) {
        for (const c of items) if (c.kind === 'part' && c.how === 'added' && c.a > 0) o.veils.push(c.a)
        for (const c of items) if (c.kind === 'moved' && c.a > 0 && c.b > 0) o.routes.push({ a: c.a, b: c.b, color: COLOR.moved, alpha: 0.9, width: 2, ghost: true })
      } else if (this.changeAt >= 0 && items[this.changeAt]) {
        const c = items[this.changeAt]
        for (const i of [c.a, c.b]) if (i > 0) o.rings.push({ i, color: c.how === 'added' ? COLOR.fresh : COLOR.ghost, alpha: 0.9 })
        if (c.kind === 'moved' && c.a > 0 && c.b > 0) o.routes.push({ a: c.a, b: c.b, color: COLOR.moved, alpha: 0.9, width: 2, ghost: true })
      }
    }
    if (this.why) {
      for (const i of this.why.partners) o.rings.push({ i, color: COLOR.partner, alpha: 0.85 })
      for (const i of this.why.compared ?? []) o.rings.push({ i, color: 0x22d3ee, alpha: 0.85, width: 1.5 })
    }
    // A request's route on the map, from stop to stop, wherever both ends have a card: from the caller
    // followed; each other caller only into the first step, dashed, so alternatives fork into the route
    // and are never joined to each other. Where a selection in the endpoint draws its own arrows, the
    // fork still: the caller followed into the route as the strongest line, the others dashed.
    const rt = this.route, rw = this.walk()
    if (rt && rw && !rt.gap) {
      const own = this.host.view === 'requests' && r.selected > 0 && endpointIn(this.host.requests()!, t.els[r.selected].id) === rt.endpoint
      const into = rt.path.map(s => this.stopCard(s)).find(i => i > 0) ?? -1
      if (!own) {
        const cards = rw.stops.map(s => this.stopCard(s)).filter(i => i > 0)
        for (let j = 0; j + 1 < cards.length; j++) if (cards[j] !== cards[j + 1]) o.routes.push({ a: cards[j], b: cards[j + 1], color: 0x6ee7b7, alpha: 0.8, width: 2.5, side: 0 })
      } else if (rw.fork && into > 0) {
        const a = this.stopCard(rw.fork.options[rw.fork.chosen])
        if (a > 0 && a !== into) o.routes.push({ a, b: into, color: 0x6ee7b7, alpha: 0.8, width: 2.5, side: 0 })
      }
      if (rw.fork && into > 0) for (const [q, c] of rw.fork.options.entries()) {
        const a = this.stopCard(c)
        if (q !== rw.fork.chosen && a > 0 && a !== into) o.routes.push({ a, b: into, color: 0x6ee7b7, alpha: 0.4, width: 1.5, side: 0, ghost: true })
      }
    }
    this.overlay = o
    drawOverlay(r, this.host.cam, o)
    const j = this.problemsJourney() ?? this.changesJourney() ?? this.requestJourney()
    this.bar.show(j, j ? `${j.kind}|${j.title}|${j.stops.length}|${this.version}|${j.fork ? j.fork.chosen : ''}` : '')
  }

  /** What the overlay drew last frame, for checks. */
  get drawn(): OverlayState { return this.overlay }
}
