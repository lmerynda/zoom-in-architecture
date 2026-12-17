import { describe, expect, it } from 'vitest'
import { requestRoute, routeWalk, UNMARKED_ROUTE, type RouteStop } from './endpoints'
import { importance, rankKey, rankLine, rankParts, ranks, siblingPartners } from './layout'
import { Tree, type ModelJson } from './model'
import { stopOf } from './investigate'
import { offsetPath, revealed } from './overlay'
import { compareWords, rankWords, rival } from './rank'
import type { RankParts } from './layout'

const el = (id: string, parent: string | null, extra: Record<string, unknown> = {}) => ({ id, parent, title: id.split('.').pop()!, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle', ...extra })
const rel = (source: string, target: string, n = 1, extra: Record<string, unknown> = {}) => Array.from({ length: n }, () => ({ source, target, title: '', kind: 'code', ...extra }))

describe('why a card ranks where it does', () => {
  // A hub reaching all three peers lightly; a library a single peer uses heavily.
  const t = new Tree({
    name: 'm',
    elements: [el('hub', null), el('lib', null), el('a', null), el('b', null)].map(e => ({ ...e, parent: null })),
    relations: [...rel('hub', 'a'), ...rel('hub', 'b'), ...rel('hub', 'lib'), ...rel('a', 'lib', 40)],
  } as ModelJson)
  const id = (s: string) => t.byId.get(s)!
  it('splits rankKey into breadth and volume, and they add up to it', () => {
    const key = rankKey(t), rank = ranks(t, key)
    for (const s of ['hub', 'lib', 'a', 'b']) {
      const p = rankParts(t, id(s))
      expect(p.breadth + p.volume).toBeCloseTo(key[id(s)], 12)
      expect(p.partners.length).toBe(siblingPartners(t)[id(s)])
      expect(p.relations).toBe(importance(t)[id(s)])
      expect(p.rank).toBe(rank[id(s)])
    }
    const lib = rankParts(t, id('lib'))
    // The strongest relationship leads its partners.
    expect(lib.partners.map(q => [t.els[q.sibling].title, q.count])).toEqual([['a', 40], ['hub', 1]])
    expect(rankParts(t, id('b')).partners).toHaveLength(1)
  })

  it('compares #1 with #2, and any other with the one ranked just above it', () => {
    const rank = ranks(t, rankKey(t)), order = [...t.children[0]].sort((x, y) => rank[x] - rank[y])
    expect(rival(t, order[0], rank)).toBe(order[1])
    expect(rival(t, order[2], rank)).toBe(order[1])
  })

  it('says the parts in words: breadth as siblings reached, volume against the busiest sibling', () => {
    const w = rankWords(t, rankParts(t, id('hub')))
    expect(w.breadth).toBe('Breadth 1.00: reaches 3 of 3 siblings')
    expect(w.volume).toMatch(/^Volume 0\.\d\d: 3 relations across its edge, half weight on a log scale against the busiest sibling's 41$/)
    expect(w.score).toMatch(/^Rank score 1\.\d\d = breadth 1\.00 \+ volume 0\.\d\d, of at most 1\.50$/)
  })
})

describe("a request's route", () => {
  const model = (traced: boolean): ModelJson => ({
    name: 'shop · requests',
    ...(traced ? { published: { at: '2026-12-01T00:00:00Z', traced: { at: '', command: '', exit: 0, seen: 1, total: 1 } } } : {}),
    elements: [
      el('web', null, { title: 'Storefront' }), el('db', null, { kind: 'database', title: 'PostgreSQL' }), el('api', null),
      el('api.e1', 'api', { title: 'GET /api/orders', metadata: { method: 'GET', route: '/api/orders' } }),
      el('api.e1.s2', 'api.e1', { title: '2 · OrderRepository', metadata: { role: 'step', step: '2', path: 'Repo.java', span: '5-5' } }),
      el('api.e1.s1', 'api.e1', { title: '1 · all()', technology: 'OrderController', metadata: { role: 'step', step: '1', path: 'Ctl.java', span: '12-14', seen: '3' } }),
      el('api.e1.t1', 'api.e1', { title: 'Order', metadata: { role: 'type', path: 'Order.java' } }),
      el('api.e1.response', 'api.e1', { title: '3 · Response', metadata: { role: 'response', model: 'List<Order>' } }),
    ],
    relations: [...rel('web', 'api.e1.s1', 1, { kind: 'runtime' }), ...rel('api.e1.s1', 'api.e1.s2'), ...rel('api.e1.s2', 'db', 1, { kind: 'runtime', title: 'orders' })],
  } as ModelJson)

  it('runs caller, numbered steps in order with line and stores, then the answer; types are not stops', () => {
    const r = requestRoute(model(true), 'api.e1')!
    expect(r.title).toBe('GET /api/orders')
    expect([...r.callers, ...r.path].map(s => [s.kind, s.label, s.line, s.stores.join(), s.seen])).toEqual([
      ['caller', 'Storefront', 0, '', null],
      ['step', 'OrderController.all', 12, '', true],
      ['step', 'OrderRepository', 5, 'PostgreSQL · orders', false],
      ['response', 'Response · List<Order>', 0, '', null],
    ])
  })

  it('has no gap when its steps are marked', () => {
    expect(requestRoute(model(true), 'api.e1')!.gap).toBe(null)
  })

  it('says an upload without step marks has no route, and that publishing again fixes it', () => {
    const old = model(false)
    old.elements = old.elements.map(e => (e.metadata?.role ? { ...e, metadata: Object.fromEntries(Object.entries(e.metadata).filter(([k]) => k !== 'role' && k !== 'step')) } : e))
    const r = requestRoute(old, 'api.e1')!
    expect(r.path.filter(s => s.kind === 'step')).toEqual([])
    expect(r.gap).toBe(UNMARKED_ROUTE)
    expect(r.gap).toMatch(/older version of the tool.*Publishing the map again/)
  })

  it('says a marked upload whose request shows none of its files has nothing to follow', () => {
    const m = model(false)
    m.elements = m.elements.filter(e => e.metadata?.role !== 'step')
    expect(requestRoute(m, 'api.e1')!.gap).toMatch(/none of the code files/)
  })

  it('says which callers a cited line shows making this request, and which the map links here with none (Knights’ dev tools on GET /auth/account)', () => {
    const AUTH = 'backend/web/user/AuthController.java'
    const ev = (at: string, code: string) => ({ at, line: Number(at.split(':').pop()), code })
    const m = {
      name: 'k · requests',
      elements: [el('browser', null, { title: 'Game client' }), el('devtools', null, { title: 'Development tools' }), el('cli', null, { title: 'Ops script' }), el('api', null),
        el('api.e1', 'api', { title: 'GET /auth/account', metadata: { method: 'GET', route: '/auth/account' } }),
        el('api.e2', 'api', { title: 'POST /auth/register', metadata: { method: 'POST', route: '/auth/register' } }),
        el('api.e1.s1', 'api.e1', { title: '1 · account()', metadata: { role: 'step', step: '1', path: AUTH, span: '110-117', marks: '110:route 55:route' } })],
      relations: [
        { source: 'browser', target: 'api.e1.s1', title: 'account', kind: 'runtime', evidence: [ev('browser/src/api/endpoints.ts:71', 'account: () => get("/auth/account"),'), ev(`${AUTH}:110`, '@GetMapping("/auth/account")')] },
        // Its client registers and signs in; only the handler's own mapping is this request's.
        { source: 'devtools', target: 'api.e1.s1', title: 'signs in', kind: 'runtime', evidence: [ev('acceptance/src/api/client.ts:40', 'return this.post("/auth/register", body);'), ev(`${AUTH}:55`, '@PostMapping("/auth/register")'), ev(`${AUTH}:110`, '@GetMapping("/auth/account")')] },
        // A link with no cited line at all.
        { source: 'cli', target: 'api.e1.s1', title: 'checks', kind: 'runtime' },
      ],
    } as ModelJson
    const r = requestRoute(m, 'api.e1')!
    expect(r.callers.map(c => [c.label, !c.uncited])).toEqual([['Game client', true], ['Development tools', false], ['Ops script', false]])
    // On the bar: a caller with a cited call "calls it"; the others are mapped only, and say so.
    expect(stopOf(r.callers[0])).toMatchObject({ sub: 'calls it', tone: 'plain' })
    expect(stopOf(r.callers[1])).toEqual({ label: 'Development tools', sub: 'mapped · no cited call', tone: 'unsupported', title: 'Development tools · mapped as a caller of this request, and none of its cited lines makes it' })
  })

  it('says nothing of what ran on a map not traced, and nothing for an id that is no endpoint', () => {
    const plain = requestRoute(model(false), 'api.e1')!
    expect([...plain.callers, ...plain.path].map(s => s.seen)).toEqual([null, null, null, null])
    expect(requestRoute(model(true), 'api.e1.s1')).toBe(null)
    expect(requestRoute(model(true), 'nope')).toBe(null)
  })
})

describe("a request's callers as a fork", () => {
  const stop = (id: string, kind: RouteStop['kind'] = 'caller'): RouteStop => ({ id, kind, label: id, path: null, line: 0, stores: [], seen: null })
  const path = [stop('api.e1.s1', 'step'), stop('api.e1.s2', 'step'), stop('api.e1.response', 'response')]
  const ids = (s: RouteStop[]) => s.map(x => x.id)

  it('walks one caller straight into the path, with no fork', () => {
    const w = routeWalk({ callers: [stop('web')], path }, null)
    expect(ids(w.stops)).toEqual(['web', 'api.e1.s1', 'api.e1.s2', 'api.e1.response'])
    expect(w.fork).toBe(null)
  })

  it('takes one of two callers at a time: the chosen one then the shared path, the other only offered beside it', () => {
    const callers = [stop('browser'), stop('devtools')]
    const first = routeWalk({ callers, path }, null)
    // Never one caller after the other: the walk counts the chosen caller plus the path.
    expect(ids(first.stops)).toEqual(['browser', 'api.e1.s1', 'api.e1.s2', 'api.e1.response'])
    expect(first.fork).toEqual({ options: callers, chosen: 0 })
    const dev = routeWalk({ callers, path }, 'devtools')
    expect(ids(dev.stops)).toEqual(['devtools', 'api.e1.s1', 'api.e1.s2', 'api.e1.response'])
    expect(dev.fork?.chosen).toBe(1)
    // A caller this request does not have (one chosen on another request) falls back to the first.
    expect(ids(routeWalk({ callers, path }, 'cli').stops)[0]).toBe('browser')
  })

  it('walks the path alone when nothing calls it, and an empty route as nothing', () => {
    expect(routeWalk({ callers: [], path }, 'devtools')).toEqual({ stops: path, fork: null })
    expect(routeWalk({ callers: [], path: [] }, null)).toEqual({ stops: [], fork: null })
  })

  it('reads two callers of one endpoint from the model as alternatives, not consecutive stops', () => {
    const m = {
      name: 'k · requests',
      elements: [el('browser', null, { title: 'Game client' }), el('devtools', null, { title: 'Development tools' }), el('api', null),
        el('api.e1', 'api', { title: 'GET /kingdom', metadata: { method: 'GET', route: '/kingdom' } }),
        el('api.e1.s1', 'api.e1', { title: '1 · getKingdom()', metadata: { role: 'step', step: '1', path: 'K.java', span: '46-50' } })],
      relations: [...rel('browser', 'api.e1.s1', 1, { kind: 'runtime' }), ...rel('devtools', 'api.e1.s1', 1, { kind: 'runtime' })],
    } as ModelJson
    const r = requestRoute(m, 'api.e1')!
    expect(r.callers.map(c => c.label)).toEqual(['Game client', 'Development tools'])
    expect(r.path.map(s => s.label)).toEqual(['getKingdom'])
    expect(routeWalk(r, 'devtools').stops.map(s => s.label)).toEqual(['Development tools', 'getKingdom'])
  })
})

describe('overlay geometry', () => {
  it('reveals a polyline by length, from its start', () => {
    const p = [0, 0, 10, 0, 10, 10]
    expect(revealed(p, 0)).toEqual([])
    expect(revealed(p, 1)).toBe(p)
    expect(revealed(p, 0.25)).toEqual([0, 0, 5, 0])
    expect(revealed(p, 0.75)).toEqual([0, 0, 10, 0, 10, 5])
  })

  it('moves a route to the right of its travel, corners kept square', () => {
    expect(offsetPath([0, 0, 10, 0], 2)).toEqual([0, 2, 10, 2])
    // Going right then down, "right of travel" is below, then left: the corner moves to (8, 2).
    const o = offsetPath([0, 0, 10, 0, 10, 10], 2)
    expect(o.map(v => Math.round(v * 1000) / 1000)).toEqual([0, 2, 8, 2, 8, 10])
    expect(offsetPath([0, 0, 10, 0], 0)).toEqual([0, 0, 10, 0])
  })
})

describe('comparing two ranks says what decides, and a tie as a tie', () => {
  // Two people using one bank: each reaches its one sibling with the same seven relations.
  const tie = new Tree({
    name: 'bank',
    elements: [el('customer', null, { title: 'Personal Banking Customer' }), el('bank', null, { title: 'Big Bank plc' })],
    relations: [...rel('customer', 'bank', 4), ...rel('bank', 'customer', 3)],
  } as ModelJson)

  it('says an exact tie is one, and that the map’s order puts the first first', () => {
    const key = rankKey(tie), rank = ranks(tie, key)
    const [c, b] = [tie.byId.get('customer')!, tie.byId.get('bank')!]
    const pc = rankParts(tie, c, undefined, key, rank), pb = rankParts(tie, b, undefined, key, rank)
    expect([pc.score, pc.relations, pc.partners.length]).toEqual([pb.score, pb.relations, pb.partners.length])
    const words = 'Both reach 1 of 1 sibling and have 7 relations. Their coupling scores are equal; original map order puts Personal Banking Customer first.'
    expect(compareWords(tie, pc, c, pb, b)).toBe(words)
    // The same from the second card's Why.
    expect(compareWords(tie, pb, b, pc, c)).toBe(words)
    expect(compareWords(tie, pc, c, pb, b)).not.toMatch(/decides/)
  })

  // Parts as rankParts returns them, for the cases a small map cannot set exactly.
  const parts = (rank: number, reached: number, relations: number, breadth: number, volume: number, peers = 5): RankParts =>
    ({ rank, peers, partners: Array.from({ length: reached }, (_, j) => ({ sibling: j + 1, count: 1 })), breadth, relations, volume, busiest: 100, score: breadth + volume })
  const [i, j] = [tie.byId.get('customer')!, tie.byId.get('bank')!]

  it('says breadth decides, and whether volume agreed, was equal or was outweighed', () => {
    expect(compareWords(tie, parts(1, 3, 9, 0.75, 0.3), i, parts(2, 2, 7, 0.5, 0.2), j)).toBe('#1 Personal Banking Customer reaches more of its siblings (3 of 4 siblings against 2) and has more relations (9 relations against 7).')
    expect(compareWords(tie, parts(1, 3, 7, 0.75, 0.2), i, parts(2, 2, 7, 0.5, 0.2), j)).toBe('#1 Personal Banking Customer reaches more of its siblings (3 of 4 siblings against 2), with 7 relations each.')
    expect(compareWords(tie, parts(1, 3, 1, 0.75, 0.05), i, parts(2, 2, 40, 0.5, 0.25), j)).toBe("#1 Personal Banking Customer reaches more of its siblings (3 of 4 siblings against 2), which outweighs #2 Big Bank plc's larger volume (1 relation against 40).")
  })

  it('says when volume outweighs breadth: the first reaches fewer siblings', () => {
    expect(compareWords(tie, parts(2, 3, 3, 0.75, 0.15), j, parts(1, 2, 100, 0.5, 0.5), i)).toBe('#1 Personal Banking Customer reaches fewer of its siblings (2 of 4 siblings against 3), but its larger volume outweighs that (100 relations against 3).')
  })

  it('says volume decides only when breadth is equal and the volumes differ', () => {
    expect(compareWords(tie, parts(1, 2, 9, 0.5, 0.3), i, parts(2, 2, 7, 0.5, 0.2), j)).toBe('Both reach 2 of 4 siblings; volume decides: 9 relations against 7.')
  })

  it('says a tie of unequal parts is still a tie, and a difference only past two decimals', () => {
    expect(compareWords(tie, parts(1, 3, 1, 0.75, 0), i, parts(2, 2, 40, 0.5, 0.25), j)).toBe('Personal Banking Customer reaches 3 of 4 siblings and Big Bank plc 2 of 4 siblings, with 1 relation against 40, and they weigh the same. Their coupling scores are equal; original map order puts Personal Banking Customer first.')
    expect(compareWords(tie, parts(1, 2, 9, 0.5, 0.204), i, parts(2, 2, 8, 0.5, 0.201), j)).toBe('Both reach 2 of 4 siblings; volume decides: 9 relations against 8. Their scores differ only past two decimals: 0.704 against 0.701.')
  })

  it('says nothing is reached when neither reaches a sibling, and still calls the tie', () => {
    expect(compareWords(tie, parts(1, 0, 0, 0, 0, 1), i, parts(2, 0, 0, 0, 0, 1), j)).toBe('Both reach 0 of 0 siblings and have 0 relations. Their coupling scores are equal; original map order puts Personal Banking Customer first.')
  })
})

describe("a card's rank line", () => {
  it('counts relations and siblings in the singular and the plural, and leaves siblings out with none', () => {
    expect(rankLine(2, 7, 1, 1)).toBe('#2 · 7 relations · 1 of 1 sibling')
    expect(rankLine(null, 1, 2, 12)).toBe('1 relation · 2 of 12 siblings')
    expect(rankLine(1, 0, 0, 0)).toBe('#1 · 0 relations')
    expect(rankLine(10, 1234, 0, 3)).toBe('#10 · 1234 relations · 0 of 3 siblings')
  })
})
