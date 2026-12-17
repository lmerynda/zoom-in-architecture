/**
 * A runtime link's evidence as matched pairs: a request with the handler that serves its route, a
 * write with the read of the same artifact. Read from each cited line's own text, so the viewer and
 * `zoom.mjs check` agree on what answers what. Pure: no imports, so the check (plain Node) loads it too.
 */

/**
 * What one cited line names: its route or artifact path, as segments ('\0' where an interpolation
 * or a route parameter stands), the method where the line says one, whether it is a handler mounted
 * at a prefix (`use('/maps', …)` serves /maps/x.json), and whether it makes a request or handles one.
 */
export interface Route {
  method: string | null
  /** The method is the request's default, not written on its line (a fetch that sets none sends GET). */
  implied?: true
  segs: string[]
  mount: boolean
  /** Whether it names a path from the root (a URL's), not one relative to a folder (a file written under public/). */
  rooted: boolean
  role: 'call' | 'handler' | null
}

/**
 * How a unit of a strand's evidence stands: a pair matched on its whole route; a `possible` pair, whose
 * paths agree but a prefix or the request's method is not established (`why`); a `conflict`, the same
 * path with known methods that differ; the one line on each end (routes unread); one line no line on
 * the other end answers; or one end of a strand that cites only that end.
 */
export type How = 'route' | 'possible' | 'conflict' | 'only' | 'unmatched' | 'end'

/**
 * One selectable unit of a strand's evidence: an index into its near and far cited lines (null: none
 * on that end), and how they correspond; `under`, the class-level mapping a handler's line is read
 * under (routesOf), on its side.
 */
export interface Unit { near: number | null; far: number | null; how: How; why?: 'prefix' | 'method'; under?: { side: 'near' | 'far'; at: number } }

const MIME = /^(application|text|image|audio|video|multipart|font)\/[\w.+-]+$/i
const EXT = /\.[\p{L}\p{N}]{1,8}$/u

/** Index past the `}` closing an interpolation that starts at j (after its `${`), strings inside it skipped. */
function skipExpr(line: string, j: number): number {
  let d = 1
  while (j < line.length && d) {
    const c = line[j]
    if (c === '"' || c === "'" || c === '`') { j = readString(line, j).end; continue }
    if (c === '{') d++
    else if (c === '}') d--
    j++
  }
  return j
}

/** The string literal opening at i: its text with each interpolation (`${…}`, an f-string's or a route's `{…}`) as '\0', and the index past it. */
function readString(line: string, i: number): { s: string; end: number } {
  const q = line[i]
  let j = i + 1, s = ''
  while (j < line.length && line[j] !== q) {
    const c = line[j]
    if (c === '\\') { s += line[j + 1] ?? ''; j += 2; continue }
    if (q === '`' && c === '$' && line[j + 1] === '{') { s += '\0'; j = skipExpr(line, j + 2); continue }
    if (c === '{') { const e = line.indexOf('}', j); if (e > j) { s += '\0'; j = e + 1; continue } }
    s += c; j++
  }
  return { s, end: j + 1 }
}

/** The string literals of one line of code, in order, each with where it starts and ends; a `//` comment ends the code. */
function literals(line: string): { s: string; a: number; b: number }[] {
  const out: { s: string; a: number; b: number }[] = []
  for (let i = 0; i < line.length;) {
    const c = line[i]
    if (c === '/' && line[i + 1] === '/') break
    if (c === '"' || c === "'" || c === '`') { const r = readString(line, i); out.push({ s: r.s, a: i, b: r.end }); i = r.end; continue }
    i++
  }
  return out
}

/** A segment as compared: percent-decoded, a route's `:name`, `<name>` and `*` read as parameters. */
function seg(x: string): string {
  let d = x
  try { d = decodeURIComponent(x) } catch { /* kept as written */ }
  return d.replace(/^:[\p{L}\p{N}_]+/u, '\0').replace(/<[^>]*>/g, '\0').replace(/^\*$/, '\0')
}

/** A literal as a path, or null when it is none (a word, a MIME type, text with spaces): origin, a leading base, query and fragment dropped. */
function asPath(raw: string, piece = false): { segs: string[]; rooted: boolean } | null {
  let p = raw.trim()
  if (!p || /\s/.test(p) || MIME.test(p)) return null
  const origin = /^[a-z][\w+.-]*:\/\/[^/]*/i.exec(p)
  if (origin) p = p.slice(origin[0].length)
  const base = !piece && !origin && p.startsWith('\0')
  p = (base ? p.replace(/^\0+/, '') : p).replace(/^\.\//, '').split(/[?#]/)[0]
  if (!piece && !(raw.trim().startsWith('/') || origin || base || p.includes('/') || EXT.test(p))) return null
  if (!p.replace(/\//g, '') && !(raw.trim().startsWith('/') || origin)) return null
  return { segs: p.split('/').filter(Boolean).map(seg), rooted: raw.trim().startsWith('/') || !!origin || base }
}

const CALL = /\bfetch\s*\(|\bnew\s+URL\s*\(|\bXMLHttpRequest\b|\bEventSource\s*\(|\bWebSocket\s*\(|\burlopen\s*\(|\b(?:axios|requests|httpx|https?|got|ky|superagent|session|client|\$http)\s*\.\s*\w+\s*\(/i
const HANDLER = /^\s*@|\[(?:Http\w+|Route)\b|\.(?:use|get|post|put|delete|patch|head|options|all|route|api_route|websocket|mount|HandleFunc|Handle|Map\w*)\s*\(/
const VERB = /\b(?:axios|requests|httpx|https?|got|ky|superagent|session|client|\$http)\s*\.\s*(get|post|put|delete|patch|head|options)\s*\(/i
/** A client's own request helper called bare with a path, `post("/kingdom/build", b)`: never a method (`.get`) or decorator (`@get`). */
const HELPER = /(?<![\w.@$])(get|post|put|delete|patch)\s*\(\s*['"`]/i
/**
 * A framework's mapping written as an annotation or attribute (Spring's @GetMapping, JAX-RS @Path,
 * NestJS @Get and @Controller, ASP.NET [HttpGet] and [Route]): its path may be relative, under its
 * class's mapping (`@Get(':id')`, `[HttpGet("{id}")]`), or absent (`@GetMapping()`).
 */
const ANNOTATED = /^\s*(?:@(?:\w+Mapping|Path|Get|Post|Put|Delete|Patch|Head|Options|All|Controller)\b|\[(?:Http(?:Get|Post|Put|Delete|Patch|Head|Options)|Route)\b)/
/** A mapping that can stand on a class, naming the prefix its methods' mappings sit under: no method of its own. */
const PREFIX = /^\s*(?:@RequestMapping\b(?![^)]*\bmethod\s*=)|@Path\b|@Controller\s*\(|\[Route\b)/

/** What a cited line names, read from its text (its first line); null when it names no path. */
export function routeOf(code: string): Route | null {
  const line = code.split('\n')[0]
  const lits = literals(line)
  if (ANNOTATED.test(line)) {
    // An annotation's path is a piece (relative to its class's) or none at all: from the root either way.
    // One that names neither (a bare `@Controller`) is no route.
    const path = lits.map(l => asPath(l.s, true)).find(x => x != null), method = handlerVerb(line)
    if (!path && !method) return null
    return { method, segs: path?.segs ?? [], rooted: true, mount: false, role: 'handler' }
  }
  const first = lits.findIndex(l => asPath(l.s) != null)
  if (first < 0) return null
  const { segs, rooted } = asPath(lits[first].s)!
  // A path built of pieces (`join('public/models', `${name}.json`)`): the next argument goes on while the last is a folder.
  for (let j = first + 1; j < lits.length && !EXT.test(segs.at(-1) ?? ''); j++) {
    const more = /^\s*,\s*$/.test(line.slice(lits[j - 1].b, lits[j].a)) ? asPath(lits[j].s, true) : null
    if (!more) break
    segs.push(...more.segs)
  }
  const role = CALL.test(line) ? 'call' : HANDLER.test(line) ? 'handler' : HELPER.test(line) ? 'call' : null
  const verb = role === 'call'
    ? /\bmethod\s*[:=]\s*['"](\w+)['"]/i.exec(line)?.[1] ?? VERB.exec(line)?.[1] ?? HELPER.exec(line)?.[1]
    : role === 'handler' ? handlerVerb(line) : undefined
  // A fetch whose arguments close on its line without a method, or an EventSource, sends GET.
  const implied = role === 'call' && !verb && (/\bnew\s+EventSource\s*\(/.test(line) || fetchSetsNoMethod(line))
  return { method: verb ? verb.toUpperCase() : implied ? 'GET' : null, ...(implied ? { implied: true as const } : {}), segs, rooted, mount: role === 'handler' && /\.(?:use|mount)\s*\(/.test(line), role }
}

/** Whether a line's fetch call closes on it with no `method` among its arguments (its options run on to later lines otherwise). */
function fetchSetsNoMethod(line: string): boolean {
  const m = /\bfetch\s*\(/.exec(line)
  if (!m) return false
  let depth = 1, j = m.index + m[0].length
  while (j < line.length) {
    const c = line[j]
    if (c === '"' || c === "'" || c === '`') { j = readString(line, j).end; continue }
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') { depth--; if (!depth) return !/\bmethod\s*:/.test(line.slice(m.index, j)) }
    j++
  }
  return false
}

/** The method a handler's line serves, upper case, where it names one. */
function handlerVerb(line: string): string | null {
  const v = /@(Get|Post|Put|Delete|Patch)Mapping\b/.exec(line)?.[1] ?? /\[Http(Get|Post|Put|Delete|Patch|Head|Options)\b/.exec(line)?.[1] ?? /\.Map(Get|Post|Put|Delete|Patch)\s*\(/.exec(line)?.[1]
    ?? /\bRequestMethod\.(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/.exec(line)?.[1] ?? /^\s*@(Get|Post|Put|Delete|Patch|Head|Options)\s*\(/.exec(line)?.[1]
    ?? /\.(get|post|put|delete|patch|head|options)\s*\(/i.exec(line)?.[1] ?? /\bmethods\s*=\s*\[\s*['"](\w+)/i.exec(line)?.[1]
  return v ? v.toUpperCase() : null
}

/** A cited line as pairing reads it: its file, its number and its text. */
export interface Cited { path: string; line: number; code?: string | null }

/**
 * Each cited line's route (routeOf), a handler's mapping read whole: under the class-level mapping
 * its file cites above it (`@RequestMapping("/kingdom")` on the class, then `@GetMapping()` on the
 * method, is GET /kingdom), the first such mapping of the file. `under`: the index of the class
 * line a line's route was read under, null for none. A class line some mapping is read under is
 * part of that route, not a route of its own to pair.
 */
export function routesOf(cites: readonly Cited[]): { routes: (Route | null)[]; under: (number | null)[] } {
  const routes = cites.map(c => routeOf(c.code ?? '')), under: (number | null)[] = cites.map(() => null)
  const lineOf = (c: Cited) => (c.code ?? '').split('\n')[0]
  // Per file, its class mapping: the first cited line there that can stand on a class.
  const prefix = new Map<string, number>()
  cites.forEach((c, j) => {
    if (!routes[j] || !PREFIX.test(lineOf(c))) return
    const k = prefix.get(c.path)
    if (k == null || c.line < cites[k].line) prefix.set(c.path, j)
  })
  const own = routes.slice()
  cites.forEach((c, j) => {
    const k = prefix.get(c.path), r = own[j]
    if (k == null || k === j || !r || r.role !== 'handler' || r.mount || !ANNOTATED.test(lineOf(c)) || c.line <= cites[k].line) return
    routes[j] = { ...r, segs: [...own[k]!.segs, ...r.segs], rooted: true }
    under[j] = k
  })
  // A class mapping is read from the root, whatever its spelling (`[Route("api/orders")]`).
  for (const k of new Set(under)) if (k != null) routes[k] = { ...routes[k]!, rooted: true }
  return { routes, under }
}

/** A strand's cited lines as units (pairUp), each handler's mapping read whole (routesOf), its class line its context. */
export function pairCites(near: readonly Cited[], far: readonly Cited[]): Unit[] {
  const a = routesOf(near), b = routesOf(far)
  const ctx = { near: new Set(a.under.filter(k => k != null)), far: new Set(b.under.filter(k => k != null)) }
  const units = pairUp(a.routes, b.routes, ctx)
  for (const u of units) {
    const f = u.far == null ? null : b.under[u.far], n = u.near == null ? null : a.under[u.near]
    if (f != null) u.under = { side: 'far', at: f }
    else if (n != null) u.under = { side: 'near', at: n }
  }
  return units
}

/** A route in words: its method where its line names one (a default is not said), then its path, each parameter as `*`. */
export function routeWords(r: Route): string {
  return `${r.method && !r.implied ? `${r.method} ` : ''}${r.rooted ? '/' : ''}${r.segs.map(s => s.replace(/\0/g, '*')).join('/')}`
}

/** How strongly two segments correspond: 2 the same, 1 a parameter's place, 0 not at all. */
function segScore(a: string, b: string): number {
  if (a === b) return 2
  if (a === '\0' || b === '\0') return 1
  const re = (x: string) => new RegExp(`^${x.split('\0').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`, 'u')
  const fill = (x: string) => x.replace(/\0/g, 'x')
  return (a.includes('\0') && re(a).test(fill(b))) || (b.includes('\0') && re(b).test(fill(a))) ? 1 : 0
}

/**
 * How strongly two lines name the same route or artifact; 0 when they do not. Methods both known
 * must agree. A mounted handler serves what lies under its prefix; otherwise the paths align at
 * their ends (a router mounted under /api, a file written under public/ and fetched from /), the
 * whole of the shorter matching, a literal segment among them unless both are whole.
 */
export function routeScore(a: Route, b: Route): number {
  return a.method && b.method && a.method !== b.method ? 0 : pathScore(a, b)
}

/** routeScore, methods aside: how strongly the two paths alone correspond. */
function pathScore(a: Route, b: Route): number {
  if (a.mount || b.mount) {
    const [m, o] = a.mount ? [a, b] : [b, a]
    if (!m.segs.length || m.segs.length > o.segs.length) return 0
    let sum = 0
    for (let i = 0; i < m.segs.length; i++) { const s = segScore(m.segs[i], o.segs[i]); if (!s) return 0; sum += s }
    return sum
  }
  const [s, l] = a.segs.length <= b.segs.length ? [a.segs, b.segs] : [b.segs, a.segs]
  const off = l.length - s.length
  let sum = 0, literal = false
  for (let i = 0; i < s.length; i++) { const x = segScore(s[i], l[off + i]); if (!x) return 0; sum += x; literal ||= x === 2 && s[i] !== '\0' }
  if (off) return literal ? sum : 0
  return sum + 1
}

/**
 * A strand's evidence as selectable units, the near end's lines against the far end's (each its
 * route, null where the line names none). A pair is a line and its best match on the other end
 * (best for either of the two: a request two handlers could serve is two pairs; a handler three
 * requests reach, three). A line nothing on the other end matches is a unit alone, unmatched.
 * The one line on each end, a route unread on either, is the link's own claim: one unit, `only`.
 * An end that cites nothing leaves the other's lines as units of that end alone.
 */
export function pairUp(near: (Route | null)[], far: (Route | null)[], context: { near?: ReadonlySet<number>; far?: ReadonlySet<number> } = {}): Unit[] {
  const skip = { near: context.near ?? new Set<number>(), far: context.far ?? new Set<number>() }
  if (!near.length || !far.length) {
    const side = near.length ? 'near' : 'far', n = Math.max(near.length, far.length)
    const ends = Array.from({ length: n }, (_, j) => j).filter(j => !skip[side].has(j))
    return ends.length ? ends.map(j => ({ near: side === 'near' ? j : null, far: side === 'far' ? j : null, how: 'end' as How })) : [{ near: null, far: null, how: 'end' }]
  }
  // Paths that agree score their agreement; methods that agree too (or that one side leaves open) count
  // above any that differ, so a line pairs in conflict only where nothing on the other end agrees with it.
  const AGREE = 1000
  const differ = (a: Route, b: Route) => !!a.method && !!b.method && a.method !== b.method
  const score = near.map((a, i) => far.map((b, j) => {
    if (!a || !b || skip.near.has(i) || skip.far.has(j)) return 0
    const s = pathScore(a, b)
    return s && !differ(a, b) ? s + AGREE : s
  }))
  const bestNear = score.map(row => Math.max(...row))
  const bestFar = far.map((_, j) => Math.max(...score.map(row => row[j])))
  const out: Unit[] = []
  const used = { near: new Set<number>(), far: new Set<number>() }
  near.forEach((a, i) => far.forEach((b, j) => {
    const s = score[i][j]
    if (!(s > 0 && (s === bestNear[i] || s === bestFar[j]))) return
    if (s < AGREE && (bestNear[i] >= AGREE || bestFar[j] >= AGREE)) return
    out.push({ near: i, far: j, ...(s < AGREE ? { how: 'conflict' as const } : sureness(a!, b!)) })
    used.near.add(i); used.far.add(j)
  }))
  if (!out.length && near.length === 1 && far.length === 1 && (!near[0] || !far[0])) return [{ near: 0, far: 0, how: 'only' }]
  near.forEach((_, i) => { if (!used.near.has(i) && !skip.near.has(i)) out.push({ near: i, far: null, how: 'unmatched' }) })
  far.forEach((_, j) => { if (!used.far.has(j) && !skip.far.has(j)) out.push({ near: null, far: j, how: 'unmatched' }) })
  return out
}

/**
 * How sure a pair of a request (a) and its handler (b) whose methods agree is: matched where both
 * name the whole route (or one serves all under a mounted prefix) and the request's method is known
 * or the handler takes any; possible where URL paths only share their ends (a prefix nothing cited
 * establishes), or where the handler serves one method and the request's is not on its line.
 */
function sureness(a: Route, b: Route): Pick<Unit, 'how' | 'why'> {
  if (!a.mount && !b.mount && a.rooted && b.rooted && a.segs.length !== b.segs.length) return { how: 'possible', why: 'prefix' }
  if (!a.method && b.method && b.role === 'handler' && a.role !== 'handler') return { how: 'possible', why: 'method' }
  return { how: 'route' }
}

/** What a pair names, said once: the more specific of its two routes, with a method either line names. */
export function unitRoute(near: Route | null, far: Route | null): string {
  const r = !near ? far : !far ? near : far.segs.length > near.segs.length ? far : near
  const named = (x: Route | null) => (x && !x.implied ? x.method : null)
  return r ? routeWords({ ...r, method: named(near) ?? named(far), implied: undefined }) : ''
}
