import type { Tree } from './model'

/**
 * Problems in a map's structure, read from its relations alone:
 * - a cycle: sibling parts at one level that use each other, directly or round a ring;
 * - a use against the grain: a lower layer (a shared part, a model or a store) reaching up into a
 *   feature or the API in front of it, as the two ends' names say;
 * - the heaviest couplings: the sibling parts that carry the most uses between them.
 * Only a file's use in code of another file is judged: calls at runtime (HTTP, a store, a queue) run
 * both ways by design, a link drawn between parts (a sample's "sends push") is not code, type-only
 * imports are compile-time coupling, and an entry file wires everything by design.
 */
export type ProblemKind = 'cycle' | 'grain' | 'coupling'

export interface Problem {
  kind: ProblemKind
  /** The container whose level the problem sits at: the two ends' lowest common ancestor. */
  level: number
  /** The two cards the arrow panel opens on: for a cycle and a use against the grain, `a` holds the flagged uses. */
  a: number
  b: number
  /** The relations to read first (the flagged direction, the offending uses); all of a coupling's. */
  rels: number[]
  /** A cycle's ring, from a round to a again. */
  ring?: number[]
  /** A tangle: two parts using each other about equally, both ways flagged, so a and b may swap as counts change. */
  both?: boolean
  /** What the list says: the two ends, the way the flagged uses run. */
  title: string
  /** Why it is listed, in a sentence or two. */
  why: string
}

/** The layers a map's names put its parts in, lowest first. */
export type Layer = 'shared' | 'data' | 'feature' | 'edge'
/**
 * How high each layer sits. A shared part and a model or store are one band: a config naming a DTO,
 * or a store using a shared helper, is how low parts hold together, not a use against the grain.
 */
const TIER: Record<Layer, number> = { shared: 0, data: 0, feature: 1, edge: 2 }
const LAYER_WORD: Record<Layer, string> = { shared: 'a shared part', data: 'a model or store', feature: 'a feature', edge: 'the API or UI in front' }

/** Words in a part's title that name its layer. An API client is how a part reaches out, not an API in front. */
const PART_WORDS: [Layer, RegExp][] = [
  ['shared', /\b(shared|common|core|utils?|utilities|libs?|kernel|primitives|contracts|abstractions|config|configuration|settings|options|constants|kit|toolkit|design system)\b/i],
  ['data', /\b(models?|entit(y|ies)|domain|state|stores?|storage|repositor(y|ies)|persistence|data|db|database|schemas?|(api|http) clients?)\b/i],
  ['edge', /\b(api|apis|controllers?|http|routes?|routing|endpoints?|handlers?|pages?|views?|screens?|shell)\b(?! clients?\b)/i],
]
/** A file's layer from the last word of its name (KingdomEntity, MarketService, AuthController). */
const FILE_WORDS: [Layer, RegExp][] = [
  // A view's model is the view's: ChatPresentationModel, HangarViewModel.
  ['edge', /(ViewModel|PresentationModel)$/],
  // Errors are vocabulary every layer shares: ToolExceptions, ValidationError.
  ['shared', /(Utils?|Helpers?|Extensions|Constants|Exceptions?|Errors?)$/],
  ['data', /(Repository|Repo|Store|Dao|Entity|Model|Dto|Record|Schema)$/],
  ['feature', /(Service|Manager|Coordinator|UseCase|Interactor)$/],
  ['edge', /(Controller|Endpoint|Page|Screen)$/],
]

/** A file of the mapped code, as opposed to a part (an app, a component) that groups files. */
const isFile = (tree: Tree, i: number) => !!tree.els[i]?.metadata?.path
/** A part: any element that is not a file, with files under it or not. */
const isPart = (tree: Tree, i: number) => i > 0 && !isFile(tree, i)

/** The layer a part's own name or kind gives it, or null when it names none (or a low and a high one). */
export function namedLayer(tree: Tree, i: number): Layer | null {
  const e = tree.els[i]
  if (!e || i === 0) return null
  if (isFile(tree, i)) return FILE_WORDS.find(([, re]) => re.test(e.title))?.[0] ?? null
  if (e.kind === 'database') return 'data'
  if (e.kind === 'library') return 'shared'
  const hits = [...new Set(PART_WORDS.filter(([, re]) => re.test(e.title)).map(([l]) => l))]
  // "Shared model", "Data and utilities": two low words make a low part; a low and a high word say nothing.
  if (hits.length > 1) return hits.every(l => TIER[l] === TIER.data) ? hits.reduce((x, y) => (x === 'shared' || y === 'shared' ? 'shared' : x)) : null
  return hits[0] ?? null
}

/** The layer of node n as seen from container `top` (one of its ancestors): that of the deepest element on the way down that names one. */
function layerFrom(tree: Tree, top: number, n: number): Layer | null {
  for (let x = n; x !== top && x > 0; x = tree.parent[x]) {
    const l = namedLayer(tree, x)
    if (l) return l
  }
  return null
}

/** Whether a part between `top` and n (n's own, when n is a part) names the API or UI in front. */
function partNamesFront(tree: Tree, top: number, n: number): boolean {
  for (let x = n; x !== top && x > 0; x = tree.parent[x]) if (isPart(tree, x) && namedLayer(tree, x) === 'edge') return true
  return false
}

/** A file that starts a program or an app and wires its parts together: Program.cs, main.ts, App.tsx, Startup.cs, a Spring *Application. */
export function isEntry(tree: Tree, i: number): boolean {
  if (!isFile(tree, i)) return false
  const base = tree.els[i].metadata!.path!.split('/').pop()!.replace(/\.[^.]+$/, '')
  return /^(Program|Main|main|App|Startup|Bootstrap|CompositionRoot)$|.Application$/.test(base)
}

/** Strongly connected components of a digraph over 0..n-1, each of two or more (Tarjan, without recursion: a long chain must not overflow the stack). */
export function sccs(n: number, adj: Map<number, number>[]): number[][] {
  const index = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n)
  const succ = adj.map(m => [...m.keys()])
  const stack: number[] = [], out: number[][] = []
  let next = 0
  for (let r = 0; r < n; r++) {
    if (index[r] >= 0) continue
    index[r] = low[r] = next++
    stack.push(r); on[r] = 1
    const work: [number, number][] = [[r, 0]]
    while (work.length) {
      const top = work[work.length - 1], v = top[0]
      if (top[1] < succ[v].length) {
        const w = succ[v][top[1]++]
        if (index[w] < 0) { index[w] = low[w] = next++; stack.push(w); on[w] = 1; work.push([w, 0]) }
        else if (on[w]) low[v] = Math.min(low[v], index[w])
        continue
      }
      work.pop()
      if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]) }
      if (low[v] === index[v]) {
        const c: number[] = []
        let w: number
        do { w = stack.pop()!; on[w] = 0; c.push(w) } while (w !== v)
        if (c.length > 1) out.push(c)
      }
    }
  }
  return out
}

/**
 * The uses to cut so a ring of parts uses each other no more, a small set by weight (a heuristic,
 * not the least possible): while a ring is left, the first one a walk finds loses its lightest use;
 * then each cut use, heaviest first, is put back where it closes no ring again. A simple ring loses
 * only its lightest use. Each step is one walk of the graph, so a large ring costs little. `adj` is left as it was.
 */
export function ringCuts(members: number[], adj: Map<number, number>[]): [number, number][] {
  const within = new Set(members)
  const g = new Map(members.map(u => [u, new Map([...adj[u]].filter(([v]) => within.has(v) && v !== u))]))
  const graph = members.reduce<Map<number, number>[]>((out, u) => { out[u] = g.get(u)!; return out }, [])
  const cut: [number, number, number][] = []
  for (let ring = findRing(members, g); ring; ring = findRing(members, g)) {
    let at = 0, least = Infinity
    for (let j = 0; j + 1 < ring.length; j++) {
      const w = g.get(ring[j])!.get(ring[j + 1])!
      if (w < least) { least = w; at = j }
    }
    cut.push([ring[at], ring[at + 1], least])
    g.get(ring[at])!.delete(ring[at + 1])
  }
  cut.sort((x, y) => y[2] - x[2])
  const kept: [number, number][] = []
  for (const [u, v, w] of cut) {
    if (path(v, u, graph, within)) kept.push([u, v])
    else g.get(u)!.set(v, w)
  }
  return kept
}

/** A ring in `g` (its members, the first repeated at the end), found by one depth-first walk without recursion; null when there is none. */
function findRing(members: number[], g: Map<number, Map<number, number>>): number[] | null {
  const state = new Map<number, 1 | 2>()
  for (const r of members) {
    if (state.has(r)) continue
    const stack: [number, Iterator<number>][] = [[r, g.get(r)!.keys()]], onPath = [r]
    state.set(r, 1)
    while (stack.length) {
      const [v, it] = stack[stack.length - 1]
      const next = it.next()
      if (next.done) { stack.pop(); onPath.pop(); state.set(v, 2); continue }
      const w = next.value, seen = state.get(w)
      if (seen === 1) return [...onPath.slice(onPath.indexOf(w)), w]
      if (!seen) { state.set(w, 1); stack.push([w, g.get(w)!.keys()]); onPath.push(w) }
    }
  }
  return null
}

/** The shortest way from a to b along `adj` inside `within`; null when none. */
function path(a: number, b: number, adj: Map<number, number>[], within: Set<number>): number[] | null {
  const prev = new Map<number, number>([[a, -1]])
  const queue = [a]
  for (let q = 0; q < queue.length && !prev.has(b); q++) {
    for (const w of adj[queue[q]].keys()) {
      if (!within.has(w) || prev.has(w)) continue
      prev.set(w, queue[q])
      queue.push(w)
    }
  }
  if (!prev.has(b)) return null
  const out: number[] = []
  for (let v = b; v !== -1; v = prev.get(v)!) out.push(v)
  return out.reverse()
}

/** At most this many heaviest couplings are named, each carrying at least COUPLING_MIN uses. */
export const MAX_COUPLINGS = 5
export const COUPLING_MIN = 10
/** A pair whose lighter way carries at least this share of the heavier is tangled: no one side to cut. */
const BALANCED = 2 / 3

export interface ProblemReport {
  list: Problem[]
  /** Parts whose names put them in a layer, and parts whose names do not: those are not judged for direction. */
  layered: number
  unlayered: number
}

/** A file's name as the reader knows it: main.ts. */
const fileName = (tree: Tree, i: number) => tree.els[i].metadata!.path!.split('/').pop()!

/** Whether relation k is a use in code the rules leave out only because an entry file makes it. */
const byEntry = (tree: Tree, k: number) => tree.relKind[k] === 'code' && isFile(tree, tree.rels[k * 2]) && isFile(tree, tree.rels[k * 2 + 1]) && isEntry(tree, tree.rels[k * 2])

/** Why the rules leave relation k out, as a short reason; null when they judge it. */
export function uncounted(tree: Tree, k: number): string | null {
  const s = tree.rels[k * 2], t = tree.rels[k * 2 + 1]
  if (tree.relKind[k] === 'runtime') return 'a call at runtime'
  if (tree.relKind[k] === 'types') return 'a type-only import'
  if (!isFile(tree, s) || !isFile(tree, t)) return 'a link drawn, not code'
  if (byEntry(tree, k)) return `${fileName(tree, s)} is an entry file`
  return null
}

/** The uses the rules judge: one file's use in code of another, not made by an entry file; none of `without`. */
export function judgedRelations(tree: Tree, without?: ReadonlySet<number>): number[] {
  const out: number[] = []
  for (let k = 0; k < tree.relKind.length; k++) if (!without?.has(k) && uncounted(tree, k) == null) out.push(k)
  return out
}

/** How a relation between a problem's two cards stands with its rule: the uses it flags, the others it counts, and those it leaves out. */
export type StrandRole = 'flagged' | 'counted' | 'excluded'
export interface StrandCount { role: StrandRole; why: string }

/**
 * Each of `rels` (the relations between a problem's two cards) as the problem's rule counts it, with
 * a word on why: flagged (its uses, the ones to read first), counted (judged, the problem's context:
 * a cycle's way back), or left out (an entry file's wiring, a call at runtime, a link drawn).
 */
export function strandCounts(tree: Tree, p: Problem, rels: number[]): Map<number, StrandCount> {
  const flagged = new Set(p.kind === 'coupling' ? [] : p.rels)
  const inside = (root: number, n: number) => n === root || tree.isAncestor(root, n)
  const out = new Map<number, StrandCount>()
  for (const k of rels) {
    const not = uncounted(tree, k)
    if (not) out.set(k, { role: 'excluded', why: `Not counted: ${not}` })
    else if (flagged.has(k)) out.set(k, { role: 'flagged', why: p.kind === 'grain' ? 'Flagged: against the grain' : p.both ? 'Flagged: one way of the tangle' : 'Flagged: the use to cut' })
    else out.set(k, { role: 'counted', why: p.kind === 'coupling' ? 'Counted' : inside(p.a, tree.rels[k * 2]) ? 'Counted: the same way' : 'Counted: the way back' })
  }
  return out
}

/** One way between a problem's two cards, counted as its rule counts it. */
export interface WayCount {
  from: number
  to: number
  /** Every relation that way the map holds. */
  all: number
  /** Left out because an entry file makes them, and for any other reason (runtime calls, links drawn). */
  entry: number
  other: number
  /** What the rule judges, and what is left of that once the previewed uses are gone. */
  counted: number
  after: number
}

/**
 * A cycle's arithmetic, way by way, the flagged way first: all its relations, those the rule leaves
 * out, those it counts, and those left after the previewed removal of `removed`. It says why one use
 * cut can break a cycle the panel lists four uses of.
 */
export function wayCounts(tree: Tree, p: Problem, rels: number[], removed: readonly number[]): [WayCount, WayCount] {
  const gone = new Set(removed)
  const inside = (root: number, n: number) => n === root || tree.isAncestor(root, n)
  const way = (from: number, to: number): WayCount => {
    const c: WayCount = { from, to, all: 0, entry: 0, other: 0, counted: 0, after: 0 }
    for (const k of rels) {
      if (!inside(from, tree.rels[k * 2]) || !inside(to, tree.rels[k * 2 + 1])) continue
      c.all++
      if (byEntry(tree, k)) c.entry++
      else if (uncounted(tree, k)) c.other++
      else { c.counted++; if (!gone.has(k)) c.after++ }
    }
    return c
  }
  return [way(p.a, p.b), way(p.b, p.a)]
}

/** The entry files among `rels` whose uses the rule leaves out, by name: main.ts. */
export function entryFiles(tree: Tree, rels: number[]): string[] {
  return [...new Set(rels.filter(k => byEntry(tree, k)).map(k => fileName(tree, tree.rels[k * 2])))].sort()
}

/**
 * Every problem on the map, most telling first within each kind: cycles (a few uses against many
 * first), uses against the grain (most first), then the heaviest couplings. `without`: relations
 * left out, as if they were gone (whatIf).
 */
export function findProblems(tree: Tree, without?: ReadonlySet<number>): ProblemReport {
  const judged = judgedRelations(tree, without)
  const title = (i: number) => tree.els[i].title
  const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  const part = (i: number) => isPart(tree, i)

  // Per container, its children's uses of each other: counts and the relations behind them.
  type Level = { adj: Map<number, number>[]; rels: Map<string, number[]>; kids: number[] }
  const levels = new Map<number, Level>()
  for (const k of judged) {
    const s = tree.rels[k * 2], t = tree.rels[k * 2 + 1], c = tree.lca(s, t)
    const cs = tree.childUnder(c, s), ct = tree.childUnder(c, t)
    let L = levels.get(c)
    if (!L) levels.set(c, (L = { adj: tree.children[c].map(() => new Map()), rels: new Map(), kids: tree.children[c] }))
    const a = L.kids.indexOf(cs), b = L.kids.indexOf(ct)
    L.adj[a].set(b, (L.adj[a].get(b) ?? 0) + 1)
    const key = `${cs}>${ct}`
    const list = L.rels.get(key)
    if (list) list.push(k)
    else L.rels.set(key, [k])
  }

  // Cycles between parts (files of one part using each other is that part holding together).
  const cycles: (Problem & { rank: number })[] = []
  for (const [c, L] of levels) {
    const parts = L.adj.map((m, j) => (part(L.kids[j]) ? new Map([...m].filter(([t]) => part(L.kids[t]))) : new Map<number, number>()))
    // Two parts using each other first: the lighter way is flagged, both ways when they weigh about
    // the same. What is flagged leaves the graph, so a ring is found only where cutting them leaves one.
    const rest = parts.map(m => new Map(m))
    for (let u = 0; u < parts.length; u++) for (const [v, count] of parts[u]) {
      const back = parts[v].get(u) ?? 0
      if (!back || count > back || (count === back && u > v)) continue
      const a = L.kids[u], b = L.kids[v]
      const rels = L.rels.get(`${a}>${b}`) ?? []
      rest[u].delete(v)
      if (count >= back * BALANCED) {
        rest[v].delete(u)
        cycles.push({
          kind: 'cycle', level: c, a: b, b: a, rels: [...(L.rels.get(`${b}>${a}`) ?? []), ...rels], ring: [b, a, b], both: true, rank: 0,
          title: `${title(b)} ↔ ${title(a)}`,
          why: `${title(b)} and ${title(a)} use each other about as much both ways (${back} and ${count}): a tangle, with no one side to cut.`,
        })
        continue
      }
      cycles.push({
        kind: 'cycle', level: c, a, b, rels, ring: [a, b, a], rank: back / count,
        title: `${title(a)} → ${title(b)}`,
        why: `${title(a)} and ${title(b)} use each other: ${plural(count, 'use')} this way against ${back} the other. Look at ${count === 1 ? 'that one' : `these ${count}`} first: cutting ${count === 1 ? 'it' : 'them'}, or moving what ${count === 1 ? 'it uses' : 'they use'}, breaks the cycle.`,
      })
    }
    // Rings of three or more in what is left: the fewest uses, by weight, whose cutting breaks them.
    for (const ring of sccs(L.kids.length, rest)) {
      const within = new Set(ring)
      for (const [u, v] of ringCuts(ring, rest)) {
        const count = rest[u].get(v)!
        const round = path(v, u, rest, within)
        if (!round) continue
        const a = L.kids[u], b = L.kids[v]
        const loop = [a, ...round.map(x => L.kids[x])]
        cycles.push({
          kind: 'cycle', level: c, a, b, rels: L.rels.get(`${a}>${b}`) ?? [], ring: loop, rank: 1 / count,
          title: `${title(a)} → ${title(b)}`,
          why: `${count === 1 ? 'This use closes' : `These ${count} uses close`} a ring of ${round.length}: ${loop.map(title).join(' → ')}.`,
        })
      }
    }
  }
  cycles.sort((x, y) => y.rank - x.rank || title(x.a).localeCompare(title(y.a)))

  // Against the grain: a use whose source sits in a lower layer than its target, as the nearest
  // element naming a layer on each side says. Where neither the file nor a part above it names
  // the target's layer, the use is not judged: the map cannot say, and a guess would be a false alarm.
  type Grain = { a: number; b: number; level: number; rels: number[]; combos: Map<string, number> }
  const grain = new Map<string, Grain>()
  const flaggedBy = new Map<number, string>()
  for (const k of judged) {
    const s = tree.rels[k * 2], t = tree.rels[k * 2 + 1], c = tree.lca(s, t)
    const from = layerFrom(tree, c, s), to = layerFrom(tree, c, t)
    if (!from || !to || TIER[from] >= TIER[to]) continue
    // A Controller in a game client is game logic, not the API in front: a feature using the front
    // is judged only where a part names it so ("Kingdom API", "Pages").
    if (from === 'feature' && to === 'edge' && !partNamesFront(tree, c, t)) continue
    // Said between the parts the two files sit in, or between the files when they share one.
    const ga = tree.parent[s], gb = tree.parent[t]
    const [a, b] = ga === gb || tree.isAncestor(ga, gb) || tree.isAncestor(gb, ga) ? [s, t] : [ga, gb]
    const key = `${a}>${b}`
    let g = grain.get(key)
    if (!g) grain.set(key, (g = { a, b, level: tree.lca(a, b), rels: [], combos: new Map() }))
    g.rels.push(k)
    const combo = `${from}>${to}`
    g.combos.set(combo, (g.combos.get(combo) ?? 0) + 1)
    flaggedBy.set(k, combo)
  }
  const reason = (combos: Map<string, number>, total: number) => {
    const parts = [...combos].sort((x, y) => y[1] - x[1]).map(([combo, n]) => {
      const [f, t] = combo.split('>') as [Layer, Layer]
      return `${LAYER_WORD[f]} using ${LAYER_WORD[t]}${combos.size > 1 ? ` (${n})` : ''}`
    })
    return combos.size > 1 || total == null ? parts.join(', ') : parts[0]
  }
  // A use against the grain that also closes a cycle is said once, on the cycle.
  const grains: Problem[] = []
  for (const p of cycles) {
    const combos = new Map<string, number>()
    for (const k of p.rels) { const c = flaggedBy.get(k); if (c) combos.set(c, (combos.get(c) ?? 0) + 1) }
    if (combos.size) p.why += ` It also runs against the grain: ${reason(combos, p.rels.length)}.`
  }
  const onCycles = new Set(cycles.flatMap(p => p.rels))
  for (const g of grain.values()) {
    const rels = g.rels.filter(k => !onCycles.has(k))
    if (!rels.length) continue
    const combos = new Map<string, number>()
    for (const k of rels) { const c = flaggedBy.get(k)!; combos.set(c, (combos.get(c) ?? 0) + 1) }
    const text = reason(combos, rels.length)
    grains.push({
      kind: 'grain', level: g.level, a: g.a, b: g.b, rels,
      title: `${title(g.a)} → ${title(g.b)}`,
      why: `${text[0].toUpperCase()}${text.slice(1)}: ${plural(rels.length, 'use')} against the grain.`,
    })
  }
  grains.sort((x, y) => y.rels.length - x.rels.length || title(x.a).localeCompare(title(y.a)))

  // The heaviest couplings: the five sibling-part pairs carrying the most uses between them, both
  // ways. A pair most of whose weight one nested pair carries is left to that pair, the more telling.
  // Each is said once: on its cycle's row when it has one, else on a row of its own.
  const pairs: { a: number; b: number; level: number; rels: number[] }[] = []
  for (const [c, L] of levels) {
    const at = new Map<string, { a: number; b: number; level: number; rels: number[] }>()
    for (const [key, rels] of L.rels) {
      const [x, y] = key.split('>').map(Number)
      if (!part(x) || !part(y)) continue
      const pk = x < y ? `${x}-${y}` : `${y}-${x}`
      const p = at.get(pk)
      if (p) p.rels.push(...rels)
      else at.set(pk, { a: x, b: y, level: c, rels: [...rels] })
    }
    pairs.push(...at.values())
  }
  pairs.sort((x, y) => y.rels.length - x.rels.length || x.a - y.a || x.b - y.b)
  const under = (x: number, y: number) => x === y || tree.isAncestor(x, y)
  const heaviest = pairs.filter(p => p.rels.length >= COUPLING_MIN && !pairs.some(q => q !== p && q.rels.length >= p.rels.length * 0.8 && ((under(p.a, q.a) && under(p.b, q.b)) || (under(p.a, q.b) && under(p.b, q.a))))).slice(0, MAX_COUPLINGS)
  const couplings: Problem[] = []
  for (const p of heaviest) {
    const out = p.rels.filter(k => under(p.a, tree.rels[k * 2])).length
    const [a, b, ab, ba] = out >= p.rels.length - out ? [p.a, p.b, out, p.rels.length - out] : [p.b, p.a, p.rels.length - out, out]
    const cycle = cycles.find(q => (q.a === a && q.b === b) || (q.a === b && q.b === a))
    if (cycle) { cycle.why += ` One of the ${MAX_COUPLINGS} heaviest couplings: ${p.rels.length} uses in all.`; continue }
    couplings.push({
      kind: 'coupling', level: p.level, a, b, rels: p.rels,
      title: `${title(a)} ${ba ? '↔' : '→'} ${title(b)}`,
      why: `${plural(p.rels.length, 'use')} between them${ba ? ` (${ab} one way, ${ba} back)` : ''}: one of the ${MAX_COUPLINGS} heaviest couplings on the map.`,
    })
  }

  // Every part the text speaks of: each element that is not a file, nor a person using the system.
  let layered = 0, unlayered = 0
  for (let i = 1; i < tree.size; i++) {
    if (!part(i) || /^(actor|person)$/.test(tree.els[i].kind)) continue
    if (namedLayer(tree, i)) layered++
    else unlayered++
  }
  return { list: [...cycles.map(({ rank: _, ...p }) => p), ...grains, ...couplings], layered, unlayered }
}

/** A problem by what it is rather than where it stands in the list, so it is found again after the list changes. */
export interface ProblemKey { kind: ProblemKind; a: string; b: string; both: boolean; ring: string }
/** A ring's members in order from a; a tangle's as a set, since its order follows its counts. */
const ringOf = (tree: Tree, p: Problem) => (p.ring ? (p.both ? p.ring.slice(0, -1).map(i => tree.els[i].id).sort() : p.ring.map(i => tree.els[i].id)).join('>') : '')
export const problemKey = (tree: Tree, p: Problem): ProblemKey => ({ kind: p.kind, a: tree.els[p.a].id, b: tree.els[p.b].id, both: !!p.both, ring: ringOf(tree, p) })
/**
 * A problem in an address: its kind, its two cards' ids in name order (a tangle's ends may swap as
 * counts change), and a cycle's ring when it runs through more than the two.
 */
export function problemWords(tree: Tree, p: Problem): string {
  const ends = [tree.els[p.a].id, tree.els[p.b].id].sort()
  return [p.kind, ...ends, ...(p.ring && p.ring.length > 3 ? [ringOf(tree, p)] : [])].join('~')
}
/** Where the problem an address names stands in a report now; -1 when none is listed under those words. */
export const problemFromWords = (tree: Tree, report: ProblemReport, words: string): number => report.list.findIndex(p => problemWords(tree, p) === words)

/**
 * Where a problem stands in a report now: the same kind between the same two cards, the same way
 * round and the same ring (a tangle either way round, as a tangle still); -1 when gone.
 */
export function findProblem(tree: Tree, report: ProblemReport, key: ProblemKey | null): number {
  if (!key) return -1
  const id = (i: number) => tree.els[i].id
  return report.list.findIndex(p => p.kind === key.kind && !!p.both === key.both && ringOf(tree, p) === key.ring && ((id(p.a) === key.a && id(p.b) === key.b) || (key.both && id(p.a) === key.b && id(p.b) === key.a)))
}

/**
 * What the graph would say if a problem's uses were gone: its flagged uses for a cycle or a use
 * against the grain, every use between the pair for a coupling. Whether the problem itself is still
 * found, and the cycles at its level before and after (one that only moved to a lighter use stays
 * counted). It reads the graph only: it cannot say a change that removes those uses exists.
 */
export interface WhatIf {
  removed: number[]
  /** The problem is still found without them (a ring may close another way). */
  survives: boolean
  cyclesBefore: Problem[]
  cyclesAfter: Problem[]
  /** Every problem on the map, before and after. */
  before: number
  after: number
  report: ProblemReport
}

export function whatIf(tree: Tree, report: ProblemReport, k: number): WhatIf {
  const p = report.list[k]
  const removed = [...p.rels]
  const next = findProblems(tree, new Set(removed))
  // Cycles at the problem's level, as one level's rings: a ring through any part under it counts there.
  const atLevel = (r: ProblemReport) => r.list.filter(q => q.kind === 'cycle' && q.level === p.level)
  return {
    removed, survives: findProblem(tree, next, problemKey(tree, p)) >= 0,
    cyclesBefore: atLevel(report), cyclesAfter: atLevel(next), before: report.list.length, after: next.list.length, report: next,
  }
}

/**
 * What the map marks for problems: the listed ones faint, the open one strong. While the open
 * problem's what-if is previewed its uses go with its strong mark, and what is left at its level
 * keeps the faint one. The marks are read from this alone, so a place restored in any order (Back,
 * a reload, a link) draws what toggling the preview draws.
 */
export function problemMarks(report: ProblemReport, listed: number[], open: number, preview: { k: number; w: WhatIf } | null): { all: Set<number>; open: Set<number> } | null {
  const p = report.list[open]
  if (p && preview?.k === open) return { all: new Set(preview.w.report.list.filter(q => q.level === p.level).flatMap(q => q.rels)), open: new Set() }
  const all = listed.flatMap(k => report.list[k].rels), strong = p?.rels ?? []
  return all.length || strong.length ? { all: new Set(all), open: new Set(strong) } : null
}

/** The what-if in words: what goes, what stays, and that it is the graph's answer only. */
export function whatIfText(tree: Tree, p: Problem, w: WhatIf): { verdict: string; level: string; caveat: string } {
  const uses = `${w.removed.length} use${w.removed.length === 1 ? '' : 's'}`
  const way = p.kind === 'coupling' ? `between ${tree.els[p.a].title} and ${tree.els[p.b].title}` : p.both ? `between ${tree.els[p.a].title} and ${tree.els[p.b].title}, both ways` : `from ${tree.els[p.a].title} to ${tree.els[p.b].title}`
  const what = p.kind === 'cycle' ? 'this cycle' : p.kind === 'grain' ? 'this use against the grain' : 'this coupling'
  const verdict = w.survives
    ? `Without the ${uses} ${way}, ${what} is still found: the parts still reach each other another way.`
    : `Without the ${uses} ${way}, ${what} is gone.`
  const titles = (l: Problem[]) => l.map(q => q.title).join(', ')
  const kept = w.cyclesAfter.length
  const place = p.level > 0 ? `in ${tree.els[p.level].title}` : 'at the top of the map'
  const level = !w.cyclesBefore.length && !kept
    ? `No cycle ${place} before or after.`
    : `Cycles ${place}: ${w.cyclesBefore.length} now, ${kept} after${kept ? ` (${titles(w.cyclesAfter)})` : ''}. Problems on the whole map: ${w.before} now, ${w.after} after.`
  return { verdict, level, caveat: 'A preview of the graph only: the map and the code are unchanged, and it cannot say a refactoring that removes these uses exists.' }
}

const KIND_NAME: Record<ProblemKind, string> = { cycle: 'Cycles', grain: 'Against the grain', coupling: 'Heaviest couplings' }
const KIND_ONE: Record<ProblemKind, string> = { cycle: 'Cycle', grain: 'Against the grain', coupling: 'Heavy coupling' }
/** Rows a group shows before "Show N more". */
const FIRST_ROWS = 5

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

/** The problems at a place: those whose level is the place or inside it, as indices into the report's list. */
export function problemsAt(tree: Tree, report: ProblemReport, here: number): number[] {
  return report.list.flatMap((p, k) => (p.level === here || here === 0 || tree.isAncestor(here, p.level) ? [k] : []))
}

/** A problem's row: what kind, how many uses, and where when that is below the place listed. */
export function problemLine(tree: Tree, p: Problem, here: number): string {
  const uses = `${p.rels.length} use${p.rels.length === 1 ? '' : 's'}`
  const ring = p.kind === 'cycle' && p.ring && p.ring.length > 3 ? `ring of ${p.ring.length - 1}` : ''
  return [KIND_ONE[p.kind], ring, uses, p.level !== here ? `in ${tree.els[p.level].title}` : ''].filter(Boolean).join(' · ')
}

/**
 * The outline's Problems section: the place's problems by kind, each row opening that problem's
 * arrow. Folded, it says how many; open, the map marks them (`toggle`). A group holding one of
 * `focus` shows all its rows, so that row can take focus.
 */
export function problemsSection(tree: Tree, report: ProblemReport, here: number, open: boolean, act: { open: (k: number) => void; toggle: (open: boolean) => void }, focus: number[] = []): HTMLElement | null {
  if (here > 0 && !tree.children[here].length) return null
  const mine = problemsAt(tree, report, here)
  const box = el('details', 'd-problems')
  box.open = open
  const summary = el('summary')
  summary.append(el('span', '', `Problems · ${mine.length}`))
  box.append(summary)
  box.addEventListener('toggle', () => act.toggle(box.open))
  const how = 'Read from one file’s uses of another in code: calls at runtime, links drawn between parts, type-only imports and an entry file’s wiring are not judged.'
  const layers = report.unlayered ? ` Layers come from names: ${report.layered} part${report.layered === 1 ? '' : 's'} name theirs; ${report.unlayered} name none, so uses into them are not judged for direction.` : ''
  if (!mine.length) box.append(el('p', 'd-hint', `No problems listed here: no cycle between parts, no use against the grain, and none of the map’s ${MAX_COUPLINGS} heaviest couplings. ${how}${layers}`))
  else box.append(el('p', 'd-hint', `${how}${layers} ] and [ step through all ${report.list.length} on the map.`))
  for (const kind of ['cycle', 'grain', 'coupling'] as const) {
    const ks = mine.filter(k => report.list[k].kind === kind)
    if (!ks.length) continue
    const whole = ks.some(k => focus.includes(k))
    box.append(el('h4', '', `${KIND_NAME[kind]} · ${ks.length}`))
    const ul = el('ul')
    ul.setAttribute('aria-label', KIND_NAME[kind])
    for (const [j, k] of ks.entries()) {
      const p = report.list[k]
      const li = el('li', `k-${kind}`)
      if (j >= FIRST_ROWS && !whole) li.hidden = true
      const b = el('button', 'd-rel')
      b.append(el('b', '', p.title), el('span', '', problemLine(tree, p, here)))
      b.title = p.why
      b.dataset.problem = String(k)
      b.onclick = () => act.open(k)
      li.append(b)
      ul.append(li)
    }
    box.append(ul)
    if (ks.length > FIRST_ROWS && !whole) {
      const more = el('button', 'd-more', `Show ${ks.length - FIRST_ROWS} more`)
      more.onclick = () => {
        const first = ul.querySelector<HTMLElement>('li[hidden] button')
        for (const li of ul.querySelectorAll<HTMLElement>('li[hidden]')) li.hidden = false
        more.remove()
        first?.focus()
      }
      box.append(more)
    }
  }
  box.addEventListener('keydown', ev => {
    const items = [...box.querySelectorAll<HTMLButtonElement>('li:not([hidden]) button')], at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    if (ev.key === 'ArrowDown') { items[Math.min(items.length - 1, at + 1)]?.focus(); ev.preventDefault() }
    if (ev.key === 'ArrowUp') { items[Math.max(0, at - 1)]?.focus(); ev.preventDefault() }
  })
  return box
}

/**
 * Above an open problem's arrow: which problem it is, why it is listed, the ring it closes, and
 * buttons for the previous, the next and the list (a phone has no ] or [).
 */
export function problemNote(tree: Tree, p: Problem, k: number, total: number, act: { step: (dir: 1 | -1) => void; list: () => void; whatIf?: (on: boolean) => WhatIf | null }, previewing = false, across: number[] = []): HTMLElement {
  const box = el('section', `d-problem k-${p.kind}`)
  box.setAttribute('aria-label', `Problem ${k + 1} of ${total}`)
  box.append(el('span', 'd-kindtag', `Problem ${k + 1} of ${total} · ${KIND_ONE[p.kind]}`), el('p', '', p.why))
  if (p.ring && p.ring.length > 3) box.append(el('p', 'd-ring', p.ring.map(i => tree.els[i].title).join(' → ')))
  const nav = el('div', 'd-problem-nav')
  const button = (text: string, label: string, run: () => void) => { const b = el('button', '', text); b.setAttribute('aria-label', label); b.onclick = run; return b }
  nav.append(button('← Previous', 'Previous problem ([)', () => act.step(-1)), button('Next →', 'Next problem (])', () => act.step(1)), button('Back to the list', 'Back to the list of problems', act.list))
  box.append(nav)
  if (act.whatIf && p.rels.length) {
    const what = act.whatIf
    const label = p.kind === 'coupling' ? 'What if these uses disappeared?' : `What if ${p.rels.length === 1 ? 'this use' : `these ${p.rels.length} uses`} disappeared?`
    const toggle = el('button', 'd-whatif-toggle', label)
    // A toggle says it is off before it is first pressed, as assistive technology reads it.
    toggle.setAttribute('aria-pressed', 'false')
    const out = el('div', 'd-whatif')
    out.setAttribute('role', 'status')
    const show = (on: boolean) => {
      const w = what(on)
      toggle.setAttribute('aria-pressed', String(!!w))
      toggle.textContent = w ? 'End the preview' : label
      box.classList.toggle('previewing', !!w)
      if (!w) return void out.replaceChildren()
      const t = whatIfText(tree, p, w)
      out.replaceChildren(el('p', w.survives ? 'd-whatif-kept' : 'd-whatif-gone', t.verdict), ...(p.kind === 'cycle' && across.length ? countTable(tree, p, across, w.removed) : []), el('p', '', t.level), el('p', 'd-hint', t.caveat))
    }
    toggle.onclick = () => show(toggle.getAttribute('aria-pressed') !== 'true')
    box.append(toggle, out)
    if (previewing) show(true)
  }
  return box
}

/**
 * A cycle's counting beside its preview, way by way: all the uses the map holds, those the rule
 * leaves out (an entry file's wiring, calls at runtime, links drawn), those it counts, and those left
 * once the previewed uses are gone; then, when an entry file's uses are left out, why.
 */
export function countTable(tree: Tree, p: Problem, across: number[], removed: readonly number[]): HTMLElement[] {
  const ways = wayCounts(tree, p, across, removed)
  const t = el('table', 'd-count-table')
  t.append(el('caption', '', 'How this rule counts'))
  const head = el('tr')
  head.append(el('th'), ...ways.map(w => { const th = el('th', '', `${tree.els[w.from].title} → ${tree.els[w.to].title}`); th.scope = 'col'; return th }))
  t.append(head)
  const entries = entryFiles(tree, across)
  const row = (name: string, of: (w: WayCount) => number, cls = '') => {
    const tr = el('tr', cls)
    const th = el('th', '', name)
    th.scope = 'row'
    tr.append(th, ...ways.map(w => el('td', '', String(of(w)))))
    t.append(tr)
  }
  row('All uses on the map', w => w.all)
  if (ways.some(w => w.entry)) row(`Not counted: ${entries.join(', ')}, entry ${entries.length === 1 ? 'file' : 'files'}`, w => w.entry, 'd-count-out')
  if (ways.some(w => w.other)) row('Not counted: runtime calls, links drawn', w => w.other, 'd-count-out')
  row('Counted by this rule', w => w.counted, 'd-count-sum')
  row('After the preview', w => w.after, 'd-count-sum')
  const out: HTMLElement[] = [t]
  const n = ways.reduce((x, w) => x + w.entry, 0)
  if (n) out.push(el('p', 'd-hint', `An entry file wires every part by design, so this rule leaves out ${entries.join(' and ')}’s ${n} use${n === 1 ? '' : 's'} here.`))
  return out
}
