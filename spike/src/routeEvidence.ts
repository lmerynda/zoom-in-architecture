// Which of a link's cited lines are one endpoint's evidence. A map link between a client file and
// a controller cites every call the client makes and every route the controller maps; the Requests
// view splits that link into one relation per endpoint, and each relation's evidence is the lines
// about that endpoint alone: the call naming its path (and its method, where the line says one),
// and the handler's own mapping. Shared by the mapper (requests.mjs, so new maps are right) and the
// viewer (model.ts, so older uploads read right too). Plain TypeScript the Node runtime can strip.

/** A cited line, as a map link carries it: "path/to/file.ts:83", its number and its text. */
export interface Citation { at: string; line: number; code?: string | null }

/** An endpoint by its method and route. */
export interface Route { method: string; route: string }

/** An endpoint as its evidence is matched: its route, and the line its handler's mapping is on, where known. */
export interface EndpointRoute extends Route { handler: { path: string; line: number } | null }

const METHOD = /\b(get|post|put|patch|delete|head|options)\s*(?:<[^>()]*>\s*)?\(|@(Get|Post|Put|Patch|Delete)Mapping\b|\[Http(Get|Post|Put|Patch|Delete|Head|Options)\b|RequestMethod\.(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|\bmethod\s*[:=]\s*['"`](\w+)['"`]|\bhttp\.Method(Get|Post|Put|Patch|Delete|Head|Options)\b/gi
/** A string literal in any of the three quotes; a template's `${…}` stands for one path segment. */
const LITERAL = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g

/** The HTTP methods a line names, upper case: `post("/x")`, `@PostMapping`, `[HttpPost]`, `method: 'POST'`. */
export function methodsIn(code: string): string[] {
  const out = new Set<string>()
  for (const m of code.matchAll(METHOD)) out.add((m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6]).toUpperCase())
  return [...out]
}

/** A route's segments, compared as a server reads them: no host, query or fragment, no trailing slash, percent-escapes decoded, NFC. */
export function segments(path: string): string[] {
  let p = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').replace(/[?#].*$/, '')
  try { p = decodeURI(p) } catch { /* a stray % stays as written */ }
  return p.normalize('NFC').split('/').filter(Boolean)
}

/** A segment that stands for a value: {id}, {id:int}, :slug, <int:id>, a template's ${id}, a wildcard. */
const isParam = (s: string) => /^\{[^}]*\}$|^:[\p{L}\p{N}_]+$|^<[^>]*>$|\$\{|^\*{1,2}$/u.test(s)

/** The paths a line's string literals name: those that start with / or a scheme and host. */
export function pathsIn(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(LITERAL)) {
    // A base the code joins in front (`${API}/kingdom`) is the client's prefix: the path is the rest.
    const s = m[2].trim().replace(/^\$\{[^}]*\}(?=\/)/, '')
    if (/^\/(?!\/)|^https?:\/\//i.test(s)) out.push(s)
  }
  return out
}

/**
 * How a path a line names fits a route: `exact`, or a `suffix` (a handler's own part under a class
 * mapping, a client's path under a base URL, a full URL); and how closely (`spec`): each segment
 * named alike, word for word or value for value, counts 2, a value against a word 1. Null when it does not fit.
 */
export function pathFit(named: string, route: string): { fit: 'exact' | 'suffix'; spec: number } | null {
  const a = segments(named), b = segments(route)
  if (!a.length) return b.length ? null : { fit: 'exact', spec: 0 }
  const seg = (x: string, y: string) => (isParam(x) === isParam(y) ? (x === y || isParam(x) ? 2 : 0) : 1)
  const tail = (short: string[], long: string[]) => {
    let spec = 0
    for (let k = 0; k < short.length; k++) { const s = seg(short[k], long[long.length - short.length + k]); if (!s) return -1; spec += s }
    return spec
  }
  const spec = a.length < b.length ? tail(a, b) : tail(b, a)
  return spec < 0 ? null : { fit: a.length === b.length ? 'exact' : 'suffix', spec }
}

/** Whether fit x is closer than fit y: exact before suffix, then the closer match. */
const closer = (x: ReturnType<typeof pathFit>, y: ReturnType<typeof pathFit>) => !!x && (!y || (x.fit !== y.fit ? x.fit === 'exact' : x.spec > y.spec))

const pathOf = (at: string) => at.replace(/:\d+(-\d+)?$/, '')

/** The line of a handler's mapping, from its step card's marks: the route mark the mapper puts first (0: none). */
export const handlerLine = (marks: string | undefined): number => Number(marks?.split(' ').find(m => m.endsWith(':route'))?.split(':')[0]) || 0

/**
 * Whether a caller's cited lines show it making this endpoint's request: among its evidence for the
 * endpoint (endpointEvidence), a line outside the endpoint's own files (`own`). A caller the map links
 * here whose only lines are the handler's is mapped, not shown making the call.
 */
export const callerCites = (evidence: readonly Citation[], own: ReadonlySet<string>): boolean => evidence.some(c => c.code != null && !own.has(pathOf(c.at)))

/** A mapping that can stand on a class, naming the prefix its methods' mappings sit under (`@RequestMapping("/kingdom")`): no method of its own. */
const CLASS_MAPPING = /^\s*(?:@RequestMapping\b(?![^)]*\bmethod\s*=)|@Path\b|@Controller\s*\(|\[Route\b)/

/** Whether every segment of `named` stands, in order, at the start of `route`, which goes on past it. */
function leads(named: string, route: string): boolean {
  const a = segments(named), b = segments(route)
  return a.length > 0 && a.length < b.length && a.every((s, k) => s === b[k] || isParam(s) || isParam(b[k]))
}

/**
 * The citations that are this endpoint's evidence, best first: the handler's mapping line, then
 * lines naming its exact path, then lines naming it under a prefix, then the class mapping its
 * handler's path sits under (a mapping above the handler in its file that names the start of the
 * route: the two read as one route), then lines of a file that names no route at all (a call
 * through a wrapper, `load()`: that file does not say which endpoint, so its lines stay); none
 * naming another method. A path another of the map's endpoints (`all`) fits
 * more closely is that one's (/market/allies is not GET /market/{resource}'s). Lines about another
 * route, and route-less lines of a file whose other lines name routes, are not its evidence.
 */
export function endpointEvidence<T extends Citation>(evidence: readonly T[], ep: EndpointRoute, all: readonly Route[]): T[] {
  const method = ep.method.toUpperCase(), wild = (m: string) => m === 'ANY' || m === 'ALL'
  const mapping = (c: T) => !!ep.handler && c.line === ep.handler.line && pathOf(c.at) === ep.handler.path
  const others = all.filter(r => r.method.toUpperCase() !== method || r.route !== ep.route)
  // The files where some cited line names a route: there a line naming none is about nothing in particular.
  const addressed = new Set(evidence.filter(c => mapping(c) || pathsIn(c.code ?? '').length).map(c => pathOf(c.at)))
  const scored: { c: T; score: number; k: number }[] = []
  evidence.forEach((c, k) => {
    if (mapping(c)) { scored.push({ c, score: 0, k }); return }
    const code = c.code ?? '', paths = pathsIn(code), methods = methodsIn(code)
    const takes = (m: string) => wild(m) || !methods.length || methods.includes(m)
    if (!takes(method)) return
    if (!paths.length) { if (!addressed.has(pathOf(c.at))) scored.push({ c, score: 3, k }); return }
    const fits = paths.map(p => {
      const mine = pathFit(p, ep.route)
      return mine && !others.some(r => takes(r.method.toUpperCase()) && closer(pathFit(p, r.route), mine)) ? mine : null
    })
    const above = !!ep.handler && pathOf(c.at) === ep.handler.path && c.line < ep.handler.line && CLASS_MAPPING.test(code) && paths.some(p => leads(p, ep.route))
    const score = fits.some(f => f?.fit === 'exact') ? 1 : fits.some(f => f?.fit === 'suffix') ? 2 : above ? 2.5 : -1
    if (score > 0) scored.push({ c, score, k })
  })
  return scored.sort((x, y) => x.score - y.score || x.k - y.k).map(x => x.c)
}
