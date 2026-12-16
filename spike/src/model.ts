import { newRelations, parseChanges, type Changes } from './changes'
import { endpointOf } from './endpoints'
import { endpointEvidence, type EndpointRoute, type Route } from './routeEvidence'

export interface ElementJson {
  id: string
  parent: string | null
  title: string
  kind: string
  description: string
  technology: string
  tags: string[]
  /** Headline features of the product this element carries, from the map. */
  features?: string[]
  color: string
  shape: string
  /** LikeC4 metadata; the viewer reads numeric `lines` and `churn` for its lenses. */
  metadata?: Record<string, string>
}

/** A line of code that proves a link: `path:line` (or a range), and the cited text; null when it no longer resolves. */
export interface EvidenceJson {
  at: string
  line: number
  code: string | null
}

export interface RelationJson {
  source: string
  target: string
  title: string
  /** Only on links a map adds; relations from code references are their own proof. */
  evidence?: EvidenceJson[]
  /**
   * What kind of link it is: a call at runtime (a map link: HTTP, a store, a queue), a use in code
   * (an import, a reference), or a type-only import (compile-time coupling, not use). Older maps
   * leave it out: a link with evidence is runtime, the rest code.
   */
  kind?: RelKind
  /** How a runtime link travels (HTTP, JPA, WebSocket, …), from the map; said first on its arrow. */
  via?: string
  /**
   * On a runtime link that is a hand-off rather than a request and its answer: what the source end
   * writes and the target end reads later ("models/*.json", a table, a topic). Its evidence is the
   * line that writes and the line that reads; `via` says how the reader gets it.
   */
  through?: string
  /** Lines of the source's file that name what it uses there: why the relation exists. */
  lines?: number[]
  /**
   * Of `lines`, those where the scan could not settle which binding the name reaches (a scope it
   * could not read, a name the file binds again besides importing it): they say where to look, not
   * which declaration the line reaches.
   */
  unsure?: number[]
  /** On a use in code: every name it imports, all of them (its title may list only the first few). */
  names?: string[]
  /**
   * What the project's own end-to-end tests showed near this runtime call (zoom trace); absent: not
   * seen, or not traced. Never a count of calls across this one link: `seenOf` says what it counts.
   */
  seen?: number
  /** What `seen` counts: `code`, the calls into the source file's code (from a request or another file, not inside it); `requests`, the requests of the endpoint the call serves. */
  seenOf?: 'code' | 'requests'
  /** On a store call in the Requests view: what its endpoint's requests did to which tables ("updates kingdom_entity · reads user_entity"). */
  tables?: string
  /** `trace`: the map has no such link; the trace added it because a request touched a store the code reading missed. */
  origin?: 'trace'
}

export type RelKind = 'code' | 'types' | 'runtime'

/**
 * Who says a relation exists: `authored`, written by hand in the model (a sample, a LikeC4 file: no
 * code was read for it); `mapped`, the mapping agent's link in a published map; `scanned`, read from
 * a file's source by the scanner (an import and its uses, a request's steps); `trace`, known only
 * because a tested request made it.
 */
export type RelOrigin = 'authored' | 'mapped' | 'scanned' | 'trace'

/**
 * Where the code starts work other than for an HTTP request (endpoints are the Requests view's), as
 * scripts/graph.mjs finds it: a program's `main` (a Java, C#, Go or Rust main where the graph
 * found a program, a C# top-level program's first statement, a Python `__main__`, a script's shebang,
 * a JS command that reads its arguments), a `schedule` (@Scheduled, setInterval, a cron or ticker), a
 * `message` handler (a queue or event listener, onmessage), a `socket` server or handler. `element`
 * is the card of its file, `line` the 1-based line in that file and `text` that line as written (up
 * to 140 characters); `name` is the method, class or callback it starts (`sweep`, `ChatEndpoint`,
 * `load`) when the line says. Comments and strings never count. Listed mains first, then schedules, messages and sockets, by card.
 */
export interface EntryPointJson {
  kind: 'main' | 'schedule' | 'message' | 'socket'
  element: string
  line: number
  text: string
  name?: string
}

export interface ModelJson {
  name: string
  /** What the breadcrumb calls the landscape; the name when absent. */
  title?: string
  elements: ElementJson[]
  relations: RelationJson[]
  /** Entry points beyond HTTP, on a published map (map.mjs always writes the list); samples have none. */
  entryPoints?: EntryPointJson[]
  /** What an uploaded map was built from: the project's commit, whether it had uncommitted changes, and when. */
  published?: { commit?: string; dirty?: boolean; at: string; traced?: { at: string; command: string; exit: number; seen: number; total: number } }
  /** What changed since the upload before this one (the store works it out); absent with no earlier upload. */
  changed?: Changes
}

/** A sibling-level edge: relations between descendants of two children of one container, rolled up. */
export interface SiblingEdge {
  s: number
  t: number
  count: number
}

/**
 * What relation k is, in a word a reader uses: its kind where code or the trace backs it (a call at
 * runtime, a use in code, a type-only import), else who drew it, for a link no code was read for.
 */
export function relWord(tree: Tree, k: number): string {
  const kind = tree.relKind[k], origin = tree.relOrigin[k]
  if (kind === 'runtime') return tree.relThrough[k] ? 'written, then read' : 'call at runtime'
  if (origin === 'authored') return 'hand-written link'
  if (origin === 'mapped') return 'mapped link'
  return kind === 'types' ? 'type-only import' : 'use in code'
}

/**
 * What a card is, in a word a reader uses: a request path's own words (Endpoint, Step, Type, View,
 * Response) where the map has them, else the map's kind.
 */
export function kindName(e: { kind: string; metadata?: Record<string, string> }): string {
  const role = e.metadata?.role
  if (e.metadata?.method) return 'Endpoint'
  if (role) return role[0].toUpperCase() + role.slice(1)
  return e.kind
}

/**
 * HTML a doc comment uses, by name and in lower case: a type's generics are not markup, so
 * ActionResult<MarketPurchaseDto> and Map<A, B> keep theirs.
 */
const DOC_TAG = /<\/?(?:p|code|b|i|em|strong|br|ul|ol|li|pre|a|tt|blockquote|h[1-6]|table|thead|tbody|tr|td|th|span|div|sup|sub|dl|dt|dd|hr|img|kbd|var|samp|small|u|del|ins)\b[^>]*>/g

/** A doc comment's text without its markup: {@link Pet} as Pet, <code>x</code> as x. */
export function plainDoc(s: string): string {
  return s.replace(/\{@\w+\s+([^}]*)\}/g, '$1').replace(DOC_TAG, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
}

/**
 * The element hierarchy as flat arrays. Node 0 is a virtual root holding the top-level elements,
 * so the whole landscape is just another container.
 */
export class Tree {
  readonly els: ElementJson[]
  readonly parent: Int32Array
  readonly depth: Int32Array
  readonly children: number[][]
  readonly byId = new Map<string, number>()
  /** Relations as node index pairs (source, target), parent-child relations dropped. */
  readonly rels: Int32Array
  readonly relTitles: string[]
  readonly relEvidence: (EvidenceJson[] | undefined)[]
  readonly maxDepth: number

  /** Per relation: its kind, and the lines of its source file that make it (empty for runtime links). */
  readonly relKind: RelKind[]
  readonly relLines: number[][]
  /** Per relation: of its lines, those whose read of an imported name the scan could not settle. */
  readonly relUnsure: number[][]
  /** Per relation: the names a use in code imports, to tell which one a cited line uses (empty for runtime links). */
  readonly relNames: string[][]
  /** Per relation: how often the project's own tests made it; 0 when not seen. */
  readonly relSeen: number[]
  /** Per relation: what its `seen` counts ('' when not seen), the tables its requests touched, and who says it exists. */
  readonly relSeenOf: ('code' | 'requests' | '')[]
  readonly relTables: string[]
  readonly relOrigin: RelOrigin[]
  /** Per relation: how it travels (a map link's `via`), '' when it does not say. */
  readonly relVia: string[]
  /** Per relation: what a hand-off passes on (a map link's `through`), '' for a call and every other relation. */
  readonly relThrough: string[]
  /**
   * Per relation: whether the trace could have seen it, so that unseen means not made in the tests.
   * The trace watches only the processes it ran, the top-level parts where some code ran in the tests
   * (`metadata.seen`): a call from a browser, a test client in another runtime or a person is never
   * in it, seen or not.
   */
  readonly relTraceable: boolean[]
  /** The run of the project's own tests this map was traced with, if it was: then unseen means not seen, not unknown. */
  readonly traced: NonNullable<ModelJson['published']>['traced'] | null
  /** What changed since the upload before, or null; and per relation, whether it is new since then (changes.ts). */
  readonly changed: Changes | null
  readonly relNew: boolean[]

  /** `types`: keep type-only imports too (off: they are left out, as compile-time coupling only). */
  constructor(model: ModelJson, { types = false }: { types?: boolean } = {}) {
    const root: ElementJson = {
      id: '', parent: null, title: model.title ?? model.name, kind: 'landscape', description: '',
      technology: '', tags: [], color: 'primary', shape: 'rectangle',
    }
    // Doc-comment markup reads as plain words, in maps uploaded before the scanner stripped it too.
    this.els = [root, ...model.elements.map(e => (e.description && (new RegExp(DOC_TAG.source).test(e.description) || /\{@\w+|&(lt|gt|amp);/.test(e.description)) ? { ...e, description: plainDoc(e.description) } : e))]
    const n = this.els.length
    this.parent = new Int32Array(n).fill(-1)
    this.depth = new Int32Array(n)
    this.children = Array.from({ length: n }, () => [])
    this.els.forEach((e, i) => this.byId.set(e.id, i))
    for (let i = 1; i < n; i++) {
      const p = this.els[i].parent
      const pi = p == null ? 0 : this.byId.get(p)
      if (pi == null) throw new Error(`unknown parent ${p} of ${this.els[i].id}`)
      this.parent[i] = pi
      this.children[pi].push(i)
    }
    let maxDepth = 0
    const order = this.dfs()
    for (const i of order) if (i) { this.depth[i] = this.depth[this.parent[i]] + 1; maxDepth = Math.max(maxDepth, this.depth[i]) }
    this.maxDepth = maxDepth

    const pairs: number[] = []
    this.relTitles = []
    this.relEvidence = []
    this.relKind = []
    this.relLines = []
    this.relUnsure = []
    this.relNames = []
    this.relSeen = []
    this.relSeenOf = []
    this.relTables = []
    this.relOrigin = []
    this.relVia = []
    this.relThrough = []
    this.relTraceable = []
    this.traced = model.published?.traced ?? null
    const top = (i: number) => { while (this.depth[i] > 1) i = this.parent[i]; return i }
    const ran = new Set<number>()
    if (this.traced) for (let i = 1; i < n; i++) if (ranInTests(this.els[i].metadata?.seen)) ran.add(top(i))
    // A link into a request (the Requests view): its evidence is the lines about that endpoint, its
    // own call and its handler's mapping, not every call its two files share (routeEvidence.ts). Maps
    // published before the mapper split it read the same way.
    const routes = new Map<number, EndpointRoute>()
    const routeOf = (i: number): EndpointRoute | null => {
      for (let a = i; a > 0; a = this.parent[a]) {
        const known = routes.get(a)
        if (known) return known
        const mr = endpointOf(this.els[a], this.els[this.parent[a]].title)
        if (!mr) continue
        const first = this.children[a].map(k => this.els[k]).find(c => c.metadata?.role === 'step' && c.metadata.step === '1' && c.metadata.path)
        // The handler's mapping: the route mark the mapper puts first on its card.
        const line = Number(first?.metadata?.marks?.split(' ').find(m => m.endsWith(':route'))?.split(':')[0]) || 0
        const r: EndpointRoute = { ...mr, handler: first && line ? { path: first.metadata!.path, line } : null }
        routes.set(a, r)
        return r
      }
      return null
    }
    let all: Route[] | null = null
    const allRoutes = () => (all ??= this.els.flatMap((e, i) => { const mr = i > 0 ? endpointOf(e, this.els[this.parent[i]].title) : null; return mr ? [mr] : [] }))
    for (const r of model.relations) {
      const kind: RelKind = r.kind ?? (r.evidence ? 'runtime' : 'code')
      if (kind === 'types' && !types) continue
      const s = this.byId.get(r.source), t = this.byId.get(r.target)
      if (s == null || t == null || s === t) continue
      if (this.isAncestor(s, t) || this.isAncestor(t, s)) continue
      pairs.push(s, t)
      this.relTitles.push(r.title)
      const into = r.evidence ? routeOf(t) : null
      this.relEvidence.push(into && routeOf(s) !== into ? endpointEvidence(r.evidence!, into, allRoutes()) : r.evidence)
      this.relKind.push(kind)
      this.relLines.push(r.lines ?? [])
      this.relUnsure.push(r.unsure ?? [])
      this.relNames.push(r.names ?? [])
      this.relSeen.push(r.seen ?? 0)
      this.relSeenOf.push(r.seen ? r.seenOf ?? '' : '')
      this.relTables.push(r.tables ?? '')
      // The scanner links only files it read; a map link carries evidence or comes in a published map.
      this.relOrigin.push(r.origin === 'trace' ? 'trace' : kind !== 'runtime' && this.els[s].metadata?.path ? 'scanned' : r.evidence || model.published ? 'mapped' : 'authored')
      this.relVia.push(kind === 'runtime' ? r.via ?? '' : '')
      this.relThrough.push(kind === 'runtime' ? r.through ?? '' : '')
      // The trace counts a call by the file that makes it: one drawn from a component, with no file,
      // could never be seen, so it is not judged either.
      this.relTraceable.push(kind === 'runtime' && ran.has(top(s)) && !!this.els[s].metadata?.path)
    }
    this.rels = Int32Array.from(pairs)
    this.changed = parseChanges(model.changed)
    this.relNew = newRelations(this, this.changed)
  }

  get size() { return this.els.length }

  /** Pre-order: every parent comes before its children. */
  dfs(): number[] {
    const out: number[] = []
    const stack = [0]
    while (stack.length) {
      const i = stack.pop()!
      out.push(i)
      const c = this.children[i]
      for (let k = c.length - 1; k >= 0; k--) stack.push(c[k])
    }
    return out
  }

  isAncestor(a: number, b: number): boolean {
    for (let p = this.parent[b]; p >= 0; p = this.parent[p]) if (p === a) return true
    return false
  }

  /** Ancestor of `i` (or `i` itself) that sits directly under `container`. */
  childUnder(container: number, i: number): number {
    let c = i
    while (c >= 0 && this.parent[c] !== container) c = this.parent[c]
    return c
  }

  lca(a: number, b: number): number {
    let da = this.depth[a], db = this.depth[b]
    while (da > db) { a = this.parent[a]; da-- }
    while (db > da) { b = this.parent[b]; db-- }
    while (a !== b) { a = this.parent[a]; b = this.parent[b] }
    return a
  }

  /** For each container, its relations rolled up to edges between its direct children. */
  siblingEdges(): Map<number, SiblingEdge[]> {
    const acc = new Map<number, Map<string, SiblingEdge>>()
    for (let k = 0; k < this.rels.length; k += 2) {
      const s = this.rels[k], t = this.rels[k + 1]
      const c = this.lca(s, t)
      const cs = this.childUnder(c, s), ct = this.childUnder(c, t)
      const key = `${cs}>${ct}`
      let m = acc.get(c)
      if (!m) acc.set(c, (m = new Map()))
      const e = m.get(key)
      if (e) e.count++
      else m.set(key, { s: cs, t: ct, count: 1 })
    }
    const out = new Map<number, SiblingEdge[]>()
    for (const [c, m] of acc) out.set(c, [...m.values()])
    return out
  }
}

export interface ShownEdge {
  s: number
  t: number
  count: number
  /** Relations also run t → s, so the edge gets arrowheads at both ends. */
  both: boolean
  /** First relation folded in, for its label. */
  rel: number
  /** Some folded relation leaves the focus (out) or enters it (in). */
  out: boolean
  in: boolean
  /** How many folded relations cross the focus, and the first of them. */
  focusCount: number
  focusRel: number
  /** Some folded relation is a call at runtime; every one is a type-only import. */
  runtime: boolean
  /**
   * The same, for only the relations crossing the focus boundary (what a highlighted arrow carries):
   * some is a runtime call, every one is type-only, some runtime call was seen, or could have been.
   */
  focusRuntime: boolean
  focusTypesOnly: boolean
  focusSeen: boolean
  focusTraceable: boolean
  typesOnly: boolean
  /** Some folded runtime call is one the trace could have seen (see Tree.relTraceable). */
  traceable: boolean
  /** Some folded relation was seen in the project's own tests. */
  seen: boolean
  /** Some folded relation is new since the upload before (Tree.relNew). */
  fresh: boolean
  /** How every folded relation travels, when they all say the same (HTTP, JPA); '' otherwise. */
  via: string
  /** The same over the relations that cross the focus (those focusCount counts). */
  focusVia: string
}

/**
 * What an arrow says, transport first: "HTTP ×10" for ten calls that all travel one way, "JPA · accounts"
 * for one map link with a title, "×3" for relations of mixed kinds. `named`: whether a single
 * relation's own title shows (a map link's always does; one import's only on the focused card's edges).
 * A lone title that only repeats an end's name (an import of User into User's card) says nothing;
 * a transport still does ("Redis" into a card named Redis).
 */
export function arrowLabel(count: number, via: string, title: string, named: boolean, ends: string[] = []): string {
  if (count > 1) return via ? `${via} ×${count}` : `×${count}`
  if (!via) return named && !ends.includes(title) ? title : ''
  return title && title !== via ? `${via} · ${title}` : via
}

/** A trace mark that says some code ran in the tests: a count above 0, or coverage of at least one ("63/67", not "0/67"). */
export function ranInTests(seen: string | undefined): boolean {
  return !!seen && seen !== '0' && !seen.startsWith('0/')
}

/**
 * Rolls every relation up to the deepest ancestors that are currently shown, merging duplicates
 * and both directions into one edge. `rep(i)` returns the shown stand-in for node i. Relations
 * whose two ends collapse onto one node, or onto a node and its own ancestor, are dropped.
 * `inFocus` marks elements inside the focused element; each edge records whether any of its
 * own relations crosses that boundary, so a rolled-up edge lights up only for real relations.
 */
export function aggregateEdges(tree: Tree, rep: (i: number) => number, inFocus?: (i: number) => boolean): ShownEdge[] {
  const out = new Map<number, ShownEdge>()
  const n = tree.size
  for (let k = 0; k < tree.rels.length; k += 2) {
    const s = rep(tree.rels[k]), t = rep(tree.rels[k + 1])
    if (s === t || tree.isAncestor(s, t) || tree.isAncestor(t, s)) continue
    const key = Math.min(s, t) * n + Math.max(s, t)
    let e = out.get(key)
    if (!e) out.set(key, (e = { s, t, count: 0, both: false, rel: k >> 1, out: false, in: false, focusCount: 0, focusRel: -1, runtime: false, focusRuntime: false, focusTypesOnly: true, focusSeen: false, focusTraceable: false, typesOnly: true, seen: false, traceable: false, fresh: false, via: tree.relVia[k >> 1], focusVia: '' }))
    else if (e.via !== tree.relVia[k >> 1]) e.via = ''
    e.count++
    const kind = tree.relKind[k >> 1]
    if (kind === 'runtime') e.runtime = true
    if (kind !== 'types') e.typesOnly = false
    if (tree.relSeen[k >> 1] > 0) e.seen = true
    if (tree.relTraceable[k >> 1]) e.traceable = true
    if (tree.relNew[k >> 1]) e.fresh = true
    if (e.s !== s) e.both = true
    if (inFocus) {
      const fi = inFocus(tree.rels[k]), ti = inFocus(tree.rels[k + 1])
      if (fi && !ti) e.out = true
      if (ti && !fi) e.in = true
      if (fi !== ti) {
        if (e.focusCount++ === 0) { e.focusRel = k >> 1; e.focusVia = tree.relVia[k >> 1] }
        else if (e.focusVia !== tree.relVia[k >> 1]) e.focusVia = ''
        if (kind === 'runtime') e.focusRuntime = true
        if (kind !== 'types') e.focusTypesOnly = false
        if (tree.relSeen[k >> 1] > 0) e.focusSeen = true
        if (tree.relTraceable[k >> 1]) e.focusTraceable = true
      }
    }
  }
  return [...out.values()]
}
