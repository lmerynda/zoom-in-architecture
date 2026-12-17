import { describe, expect, it } from 'vitest'
import { pairCites, pairUp, routeOf, routeScore, routesOf, routeWords, unitRoute, type Route } from './pairs'

const r = (code: string) => routeOf(code)!
const words = (code: string) => routeWords(r(code))
/** Each unit as `near>far`, `-` for no line on that end, then how it stands. */
const units = (near: string[], far: string[]) => pairUp(near.map(routeOf), far.map(routeOf)).map(u => `${u.near ?? '-'}>${u.far ?? '-'} ${u.how}`)

describe('what a cited line names', () => {
  it('reads a request’s route and method, and a handler’s, with whether it is mounted at a prefix', () => {
    expect(r("res = await fetch(new URL('/upload', service), { method: 'POST', headers: { 'content-type': 'application/json' } })")).toEqual({ method: 'POST', segs: ['upload'], mount: false, rooted: true, role: 'call' })
    expect(r("server.middlewares.use('/upload', (req, res, next) => {")).toEqual({ method: null, segs: ['upload'], mount: true, rooted: true, role: 'handler' })
    expect(r('@app.get("/different")')).toMatchObject({ method: 'GET', segs: ['different'], role: 'handler', mount: false })
    expect(r("const r = await axios.post(`${API}/orders/${id}/items`, body)")).toMatchObject({ method: 'POST', segs: ['orders', '\0', 'items'], role: 'call' })
    expect(r('@PostMapping("/owners/{ownerId}/pets/new")')).toMatchObject({ method: 'POST', segs: ['owners', '\0', 'pets', 'new'] })
  })

  it('reads a bare request helper called with a path (a client’s own get/post) as a request, its verb the method; a handler’s .get or @get stays a handler', () => {
    expect(r('  build: (buildings: Partial<Counts<BuildingName>>): Promise<BuildingsResult> => post("/kingdom/build", buildings),')).toEqual({ method: 'POST', segs: ['kingdom', 'build'], mount: false, rooted: true, role: 'call' })
    expect(r('  kingdom: (): Promise<Kingdom> => get(`/kingdom`),')).toMatchObject({ method: 'GET', segs: ['kingdom'], role: 'call' })
    expect(r("app.post('/kingdom/build', handler)")).toMatchObject({ method: 'POST', role: 'handler' })
    expect(r('@app.get("/different")')).toMatchObject({ method: 'GET', role: 'handler' })
    expect(r("repost('/x')")).toMatchObject({ role: null })
    // The helper's request pairs with the controller's mapping, the method agreeing: possible only, while no class mapping cited says where /kingdom comes from.
    expect(units(['  build: (b) => post("/kingdom/build", b),'], ['    @PostMapping("/build")'])).toEqual(['0>0 possible'])
    expect(units(['  demolish: (b) => post("/kingdom/demolish", b),'], ['    @GetMapping("/demolish")'])).toEqual(['0>0 conflict'])
  })

  it('drops an origin, a base before the path, the query string and the fragment', () => {
    expect(words("fetch(`${import.meta.env.BASE_URL}models/${name}.json?v=${Date.now()}`)")).toBe('/models/*.json')
    expect(words("fetch('https://api.example.com:8443/v2/maps?x=1#top')")).toBe('/v2/maps')
    expect(words('index = _fetch_json(f"{url}/models/index.json")')).toBe('/models/index.json')
  })

  it('reads an interpolation nested in another (a template inside a template) as one parameter', () => {
    expect(words("const res = await fetch(`${import.meta.env.BASE_URL}models/${view === 'requests' ? modelName : `${modelName}.requests`}.json`)")).toBe('/models/*.json')
  })

  it('joins a path written in pieces, the folder then the file, and stops at the file', () => {
    expect(words("writeAtomic(at(root, 'public/models', `${name}.json`), models.architecture)")).toBe('public/models/*.json')
    expect(words("writeAtomic(at(root, 'public/models', 'index.json'), JSON.stringify(entries))")).toBe('public/models/index.json')
  })

  it('reads route parameters in each framework’s spelling, and non-ASCII and percent-encoded segments as the same text', () => {
    expect(r("app.get('/maps/:name', (req, res) => {").segs).toEqual(['maps', '\0'])
    expect(r("@bp.route('/maps/<name>')").segs).toEqual(['maps', '\0'])
    expect(r("fetch('/cartes/%C3%A9t%C3%A9')").segs).toEqual(['cartes', 'été'])
    expect(r("app.get('/cartes/été', show)").segs).toEqual(['cartes', 'été'])
  })

  it('names no path for a line without one: a word, a MIME type, text, a bare base, nothing at all', () => {
    for (const code of ["localStorage.getItem('draft')", "headers: { 'content-type': 'application/json' }", "log('saved the map')", 'fetch(`${url}`)', 'fetch(url)', '', "// fetch('/commented')"]) expect(routeOf(code), code).toBeNull()
  })
})

describe('whether two lines name the same route', () => {
  const s = (a: string, b: string) => routeScore(r(a), r(b))
  it('matches a path parameter against any one segment, /maps/:name against /maps/x.json', () => {
    expect(s("fetch('/maps/x.json')", "app.get('/maps/:name', h)")).toBeGreaterThan(0)
    expect(s("fetch('/maps/x.json')", "app.get('/maps/:name/raw', h)")).toBe(0)
  })
  it('serves what lies under a mounted prefix, and nothing beside it', () => {
    expect(s('fetch(`/maps/${a}.json`)', "server.middlewares.use('/maps', h)")).toBeGreaterThan(0)
    expect(s('fetch(`/maps/${a}.json`)', "server.middlewares.use('/upload', h)")).toBe(0)
    expect(s("fetch('/mapsx')", "server.middlewares.use('/maps', h)")).toBe(0)
  })
  it('keeps methods apart where both are known, and lets an unknown one match either', () => {
    expect(s("fetch('/items', { method: 'POST' })", "app.get('/items', h)")).toBe(0)
    expect(s("fetch('/items', { method: 'POST' })", "app.post('/items', h)")).toBeGreaterThan(0)
    expect(s("fetch('/items')", "app.post('/items', h)")).toBe(0)
    expect(s("const r = await fetch('/items', {", "app.post('/items', h)")).toBeGreaterThan(0)
  })
  it('aligns a router mounted under a prefix at the end, a literal segment shared', () => {
    expect(s("fetch('/api/orders/7')", "router.get('/orders/:id', h)")).toBeGreaterThan(0)
    expect(s("fetch('/api/orders/7')", "router.get('/:id', h)")).toBe(0)
  })
  it('ignores the query string: the route is the path', () => {
    expect(s("fetch('/search?q=été&page=2')", "app.get('/search', h)")).toBeGreaterThan(0)
  })
})

describe('a handler’s route split between its class and its method', () => {
  const CTRL = 'backend/web/kingdom/KingdomController.java', CLIENT = 'acceptance/src/api/client.ts'
  const c = (path: string, line: number, code: string) => ({ path, line, code })
  const classMap = c(CTRL, 34, '@RequestMapping("/kingdom")')
  const show = (near: Parameters<typeof pairCites>[0], far: Parameters<typeof pairCites>[1]) =>
    pairCites(near, far).map(u => `${u.near ?? '-'}>${u.far ?? '-'} ${u.how}${u.under ? ` under ${u.under.side} ${u.under.at}` : ''}`)

  it('reads a method’s mapping under the class mapping its file cites above it as one route, the class line its context and no unit of its own', () => {
    expect(show([c(CLIENT, 198, 'return this.get("/kingdom");')], [c(CTRL, 45, '@GetMapping()'), classMap])).toEqual(['0>0 route under far 1'])
    expect(show([c(CLIENT, 219, 'return this.post("/kingdom/build", buildings);')], [c(CTRL, 59, '@PostMapping("/build")'), classMap])).toEqual(['0>0 route under far 1'])
    const { routes, under } = routesOf([c(CTRL, 59, '@PostMapping(value = "/buy-land")'), classMap, c(CTRL, 45, '@GetMapping')])
    expect(routes.map(r => r && routeWords(r))).toEqual(['POST /kingdom/buy-land', '/kingdom', 'GET /kingdom'])
    expect(under).toEqual([1, null, 1])
  })

  it('says the pair once, as the whole route', () => {
    const near = [c(CLIENT, 198, 'return this.get("/kingdom");')], far = [c(CTRL, 45, '@GetMapping()'), classMap]
    const [u] = pairCites(near, far), rs = { near: routesOf(near).routes, far: routesOf(far).routes }
    expect(unitRoute(rs.near[u.near!], rs.far[u.far!])).toBe('GET /kingdom')
  })

  it('keeps a class mapping a unit of its own where no mapping of its file sits below it, and composes nothing across files or upward', () => {
    expect(show([c(CLIENT, 198, 'return this.get("/kingdom");')], [classMap])).toEqual(['0>0 route'])
    expect(routesOf([c('other/Api.java', 59, '@PostMapping("/build")'), classMap]).under).toEqual([null, null])
    expect(routesOf([c(CTRL, 20, '@PostMapping("/build")'), classMap]).under).toEqual([null, null])
    // A method-level mapping that names its method is no class prefix.
    expect(routesOf([c(CTRL, 34, '@RequestMapping(value = "/kingdom", method = RequestMethod.GET)'), c(CTRL, 59, '@PostMapping("/build")')]).under).toEqual([null, null])
  })

  it('reads the other frameworks’ class-level prefixes the same way: ASP.NET [Route], JAX-RS @Path, NestJS @Controller', () => {
    const words = (lines: [number, string][]) => routesOf(lines.map(([l, code]) => c('Api.cs', l, code))).routes.map(r => r && routeWords(r))
    expect(words([[10, '[Route("api/orders")]'], [20, '[HttpGet("{id}")]']])).toEqual(['/api/orders', 'GET /api/orders/*'])
    expect(words([[10, '@Path("/orders")'], [20, '@GET'], [21, '@Path("{id}")']])).toEqual(['/orders', null, '/orders/*'])
    expect(words([[10, "@Controller('cats')"], [20, "@Get(':id')"]])).toEqual(['/cats', 'GET /cats/*'])
  })
})

describe('how sure a pair is: matched, possible, or in conflict', () => {
  const how = (near: string[], far: string[]) => pairUp(near.map(routeOf), far.map(routeOf)).map(u => `${u.near ?? '-'}>${u.far ?? '-'} ${u.how}${u.why ? ` (${u.why})` : ''}`)

  it('reads a fetch that sets no method as the GET it sends, and one whose options run on as unknown', () => {
    expect(r("fetch('/orders')")).toEqual({ method: 'GET', implied: true, segs: ['orders'], mount: false, rooted: true, role: 'call' })
    expect(r("const res = await fetch(`/orders/${id}`, { headers })").method).toBe('GET')
    expect(r("fetch('/orders', { method: 'POST' })").method).toBe('POST')
    expect(r("const res = await fetch('/orders', {").method).toBe(null)
    expect(r("new EventSource('/events')").method).toBe('GET')
  })

  it('says a request and a handler whose known methods differ are in conflict, never matched, where neither has a partner that agrees', () => {
    expect(how(["fetch('/orders')"], ['@app.post("/orders")'])).toEqual(['0>0 conflict'])
    // A GET with its GET handler pairs; the POST handler beside it is only unmatched, not in conflict with it.
    expect(how(["fetch('/orders')"], ['@app.get("/orders")', '@app.post("/orders")'])).toEqual(['0>0 route', '->1 unmatched'])
  })

  it('says a pair is possible, not matched, where a prefix or a method stays unresolved', () => {
    expect(how(["fetch('/admin/health')"], ['@app.get("/health")'])).toEqual(['0>0 possible (prefix)'])
    expect(how(["fetch('/health')"], ['@app.get("/admin/health")'])).toEqual(['0>0 possible (prefix)'])
    expect(how(["const res = await fetch('/orders', {"], ['@app.post("/orders")'])).toEqual(['0>0 possible (method)'])
  })

  it('keeps the established ones matched: the same whole route, a mounted prefix, a handler that takes any method', () => {
    expect(how(["fetch('/info')"], ['@app.get("/info")'])).toEqual(['0>0 route'])
    expect(how(['fetch(`/maps/${a}.json`)'], ["server.middlewares.use('/maps', h)"])).toEqual(['0>0 route'])
    expect(how(["const res = await fetch('/orders', {"], ["app.all('/orders', h)"])).toEqual(['0>0 route'])
  })
})

describe('pairUp: a strand’s evidence as matched pairs', () => {
  const requests = ["res = await fetch(new URL('/upload', service), { method: 'POST' })", 'res = await fetch(new URL(`/maps/${encodeURIComponent(a)}.json`, service))', 'const p = await fetch(new URL(`/published/${encodeURIComponent(a)}.json`, service))']
  const handlers = ["server.middlewares.use('/upload', (req, res, next) => {", "server.middlewares.use('/maps', (req, res, next) => {", "server.middlewares.use('/published', (req, res, next) => {"]

  it('pairs each request with the handler of its route, whatever order the handlers are cited in', () => {
    expect(units(requests, handlers)).toEqual(['0>0 route', '1>1 route', '2>2 route'])
    expect(units(requests, [...handlers].reverse())).toEqual(['0>2 route', '1>1 route', '2>0 route'])
  })

  it('pairs a write with the read of the same artifact, not one of another file the same folder holds', () => {
    const writes = ["writeAtomic(at(root, 'public/models', `${name}.json`), models.architecture)", "writeAtomic(at(root, 'public/models', 'index.json'), JSON.stringify(entries))"]
    const reads = ['const res = await fetch(`${import.meta.env.BASE_URL}models/${modelFile}.json`)', 'const index = await (await fetch(`${import.meta.env.BASE_URL}models/index.json`)).json()']
    expect(units(writes, reads)).toEqual(['0>0 route', '1>1 route'])
  })

  it('makes a pair of each request one handler serves (many to one), and of each handler one request may reach', () => {
    expect(units(["fetch('/maps/a.json')", "fetch('/maps/b.json')", "fetch(`/maps/${x}.json`)"], ["server.middlewares.use('/maps', h)"])).toEqual(['0>0 route', '1>0 route', '2>0 route'])
    expect(units(["fetch('/items/7')"], ["app.get('/items/:id', a)", "app.all('/items/:id', b)"])).toEqual(['0>0 route', '0>1 route'])
  })

  it('keeps a line nothing on the other end matches, alone and unmatched, after the pairs', () => {
    expect(units(["fetch('/examples')"], ['@app.get("/different")'])).toEqual(['0>- unmatched', '->0 unmatched'])
    expect(units([requests[0], "fetch('/elsewhere')"], handlers)).toEqual(['0>0 route', '1>- unmatched', '->1 unmatched', '->2 unmatched'])
  })

  it('takes the one line on each end as the link’s claim where either names no route, and never where both name different ones', () => {
    expect(units(['fetch(url)'], ["server.middlewares.use('/source', h)"])).toEqual(['0>0 only'])
    expect(units(['fetch(url)', 'fetch(other)'], ["server.middlewares.use('/source', h)"])).toEqual(['0>- unmatched', '1>- unmatched', '->0 unmatched'])
  })

  it('gives an end that cites nothing no unit, the other end’s lines each its own; nothing at all is one empty unit', () => {
    expect(units(["fetch('/a')", "fetch('/b')"], [])).toEqual(['0>- end', '1>- end'])
    expect(units([], ['@app.get("/a")'])).toEqual(['->0 end'])
    expect(units([], [])).toEqual(['->- end'])
  })

  it('says what a pair names once, the more specific of its two routes with the method either names', () => {
    const near: Route = r(requests[0]), far: Route = r(handlers[0])
    expect(unitRoute(near, far)).toBe('POST /upload')
    expect(unitRoute(r('fetch(`/maps/${a}.json`)'), r(handlers[1]))).toBe('/maps/*.json')
    expect(unitRoute(null, far)).toBe('/upload')
    expect(unitRoute(null, null)).toBe('')
  })
})
