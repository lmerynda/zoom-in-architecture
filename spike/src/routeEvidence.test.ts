import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from './model'
import { endpointEvidence, methodsIn, pathFit, pathsIn, type EndpointRoute } from './routeEvidence'

const CLIENT = 'browser/src/api/endpoints.ts', CTRL = 'backend/web/kingdom/KingdomController.java'
const cite = (path: string, line: number, code: string) => ({ at: `${path}:${line}`, line, code })
// One link between a client and a controller, as Knights of Darkness cites it: every call and every mapping.
const shared = [
  cite(CLIENT, 83, 'kingdom: (): Promise<Kingdom> => get("/kingdom"),'),
  cite(CLIENT, 85, 'passTurn: (p: number): Promise<PassTurnResult> => post("/kingdom/pass-turn", p),'),
  cite(CLIENT, 86, 'build: (b: Partial<Counts<BuildingName>>): Promise<BuildingsResult> => post("/kingdom/build", b),'),
  cite(CLIENT, 95, 'post("/kingdom/build-special-building", { id, buildingPoints }),'),
  cite(CTRL, 34, '@RequestMapping("/kingdom")'),
  cite(CTRL, 45, '@GetMapping()'),
  cite(CTRL, 59, '@PostMapping("/build")'),
  cite(CTRL, 114, '@PostMapping("/build-special-building")'),
]
const ALL = [
  { method: 'GET', route: '/kingdom' }, { method: 'POST', route: '/kingdom/pass-turn' }, { method: 'POST', route: '/kingdom/build' },
  { method: 'POST', route: '/kingdom/build-special-building' },
]
const ep = (method: string, route: string, line = 0): EndpointRoute => ({ method, route, handler: line ? { path: CTRL, line } : null })
const lines = (cs: { at: string }[]) => cs.map(c => c.at.replace(/^.*\//, ''))

describe("an endpoint's own evidence", () => {
  it('is its own call and its own mapping, mapping first, then the class mapping its path sits under; nothing about the other routes', () => {
    expect(lines(endpointEvidence(shared, ep('POST', '/kingdom/build', 59), ALL))).toEqual(['KingdomController.java:59', 'endpoints.ts:86', 'KingdomController.java:34'])
    expect(lines(endpointEvidence(shared, ep('POST', '/kingdom/build-special-building', 114), ALL))).toEqual(['KingdomController.java:114', 'endpoints.ts:95', 'KingdomController.java:34'])
  })

  it('keeps a prefix only as the handler file\'s mapping above the handler: not a client\'s path that only starts the route, nor one below the handler or with no handler known', () => {
    const more = [...shared, cite(CLIENT, 120, 'list: () => load("/kingdom"),'), cite(CTRL, 300, '@RequestMapping("/kingdom")')]
    expect(lines(endpointEvidence(more, ep('POST', '/kingdom/build', 59), ALL))).toEqual(['KingdomController.java:59', 'endpoints.ts:86', 'KingdomController.java:34'])
    expect(lines(endpointEvidence(shared, ep('POST', '/kingdom/build', 0), ALL))).toEqual(['endpoints.ts:86', 'KingdomController.java:59'])
    expect(lines(endpointEvidence([cite(CTRL, 34, '@RequestMapping(value = "/kingdom", method = RequestMethod.GET)'), cite(CTRL, 59, '@PostMapping("/build")')], ep('POST', '/kingdom/build', 59), ALL))).toEqual(['KingdomController.java:59'])
  })

  it('tells methods apart on one path: a GET line is no POST endpoint’s evidence', () => {
    // GET /kingdom: its call, its bare @GetMapping() by the handler's route line, and the class mapping that names its path.
    expect(lines(endpointEvidence(shared, ep('GET', '/kingdom', 45), ALL))).toEqual(['KingdomController.java:45', 'endpoints.ts:83', 'KingdomController.java:34'])
    expect(lines(endpointEvidence(shared, ep('POST', '/kingdom', 0), [...ALL, { method: 'POST', route: '/kingdom' }]))).toEqual(['KingdomController.java:34'])
    expect(methodsIn('@PostMapping(value = "/buy-land")')).toEqual(['POST'])
    expect(methodsIn('[HttpDelete("{id}")]')).toEqual(['DELETE'])
    expect(methodsIn('fetch(url, { method: "PATCH" })')).toEqual(['PATCH'])
    expect(methodsIn('const target = (x) => x')).toEqual([])
  })

  it('matches a path parameter in any style, the closer route winning a literal', () => {
    const market = [
      cite(CLIENT, 118, 'offers: (r: MarketResource) => get(`/market/${r}`),'),
      cite(CLIENT, 120, 'alliesOffers: () => get("/market/allies"),'),
    ]
    const all = [{ method: 'GET', route: '/market/{resource}' }, { method: 'GET', route: '/market/allies' }]
    expect(lines(endpointEvidence(market, ep('GET', '/market/{resource}'), all))).toEqual(['endpoints.ts:118'])
    expect(lines(endpointEvidence(market, ep('GET', '/market/allies'), all))).toEqual(['endpoints.ts:120'])
    for (const route of ['/users/{id}/orders', '/users/:id/orders', '/users/<int:id>/orders']) expect(pathFit('/users/${u.id}/orders', route)?.fit).toBe('exact')
    expect(pathFit('/users/7/orders', '/users/{id}')).toBe(null)
  })

  it('reads a path as a server does: trailing slash, query, host and base URL aside', () => {
    expect(pathFit('/kingdom/build/', '/kingdom/build')?.fit).toBe('exact')
    expect(pathFit('/kingdom/details?weapons=${w}', '/kingdom/details')?.fit).toBe('exact')
    expect(pathFit('https://api.example.com/v1/kingdom', '/kingdom')?.fit).toBe('suffix')
    expect(pathsIn('fetch(`${API}/kingdom/build`, { method: "POST" })')).toEqual(['/kingdom/build'])
    expect(pathsIn('// "//cdn" is no path; "kingdom" neither')).toEqual([])
    expect(pathFit('/', '/')?.fit).toBe('exact')
    expect(pathFit('/', '/kingdom')).toBe(null)
  })

  it('matches a non-ASCII route written plainly or percent-escaped, either Unicode form', () => {
    const cs = [cite(CLIENT, 1, 'get("/página/çà")'), cite(CLIENT, 2, 'get("/p%C3%A1gina/%C3%A7%C3%A0")'), cite(CLIENT, 3, `get("/página/çà")`), cite(CLIENT, 4, 'get("/pagina")')]
    expect(lines(endpointEvidence(cs, ep('GET', '/página/çà'), [{ method: 'GET', route: '/página/çà' }, { method: 'GET', route: '/pagina' }]))).toEqual(['endpoints.ts:1', 'endpoints.ts:2', 'endpoints.ts:3'])
  })

  it('keeps a file that names no route (a call through a wrapper), drops its route-less lines where the file names routes', () => {
    const wrapped = [cite('web/src/ui/cart.ts', 3, 'load().then(items => show(items))'), cite(CLIENT, 7, 'const x = 1'), cite(CLIENT, 8, 'get("/kingdom")')]
    expect(lines(endpointEvidence(wrapped, ep('GET', '/kingdom'), ALL))).toEqual(['endpoints.ts:8', 'cart.ts:3'])
    // Evidence that names no route anywhere says nothing about which endpoint: it stays whole, in its order.
    const queue = [cite('a.ts', 2, 'publish(event)'), cite('b.ts', 9, 'consume(event)')]
    expect(endpointEvidence(queue, ep('POST', '/kingdom/build', 59), ALL)).toEqual(queue)
  })

  it('is empty for no evidence, and for evidence that is all another route’s', () => {
    expect(endpointEvidence([], ep('GET', '/kingdom', 45), ALL)).toEqual([])
    expect(endpointEvidence([cite(CLIENT, 85, 'post("/kingdom/pass-turn", p)')], ep('POST', '/kingdom/build', 59), ALL)).toEqual([])
  })
})

describe('a request relation in the Requests view', () => {
  // An older upload: the client's link carries every line to every endpoint of the controller.
  const el = (id: string, parent: string | null, title: string, metadata?: Record<string, string>) => ({ id, parent, title, kind: 'component', description: '', technology: '', tags: [], color: 'indigo', shape: 'rectangle', ...(metadata ? { metadata } : {}) })
  const model = {
    name: 'k.requests',
    elements: [
      el('browser', null, 'Game client'), el('backend', null, 'Game server'), el('backend.kingdom', 'backend', '/kingdom'),
      el('backend.kingdom.e1', 'backend.kingdom', 'GET /kingdom', { method: 'GET', route: '/kingdom' }),
      el('backend.kingdom.e1.s1', 'backend.kingdom.e1', '1 · getKingdom()', { path: CTRL, role: 'step', step: '1', marks: '45:route 34:route 59:route' }),
      el('backend.kingdom.e2', 'backend.kingdom', 'POST /kingdom/build', { method: 'POST', route: '/kingdom/build' }),
      el('backend.kingdom.e2.s1', 'backend.kingdom.e2', '1 · kingdomBuild()', { path: CTRL, role: 'step', step: '1', marks: '59:route 34:route 45:route' }),
    ],
    relations: [
      { source: 'browser', target: 'backend.kingdom.e1.s1', title: 'kingdom', kind: 'runtime', evidence: shared },
      { source: 'browser', target: 'backend.kingdom.e2.s1', title: 'kingdom', kind: 'runtime', evidence: shared },
    ],
  } as unknown as ModelJson

  it("offers each endpoint only its own call and handler mapping, the mapping by the step's route mark, and the class mapping its route sits under", () => {
    const t = new Tree(model)
    expect(t.relEvidence.map(ev => lines(ev ?? []))).toEqual([
      ['KingdomController.java:45', 'endpoints.ts:83', 'KingdomController.java:34'],
      ['KingdomController.java:59', 'endpoints.ts:86', 'KingdomController.java:34'],
    ])
  })
})
