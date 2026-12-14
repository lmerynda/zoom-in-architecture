import { describe, expect, it } from 'vitest'
import { requestRoute, UNMARKED_ROUTE } from './endpoints'
import { importance, rankKey, rankParts, ranks, siblingPartners } from './layout'
import { Tree, type ModelJson } from './model'
import { offsetPath, revealed } from './overlay'
import { rankWords, rival } from './rank'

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
    expect(r.stops.map(s => [s.kind, s.label, s.line, s.stores.join(), s.seen])).toEqual([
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
    expect(r.stops.filter(s => s.kind === 'step')).toEqual([])
    expect(r.gap).toBe(UNMARKED_ROUTE)
    expect(r.gap).toMatch(/older version of the tool.*Publishing the map again/)
  })

  it('says a marked upload whose request shows none of its files has nothing to follow', () => {
    const m = model(false)
    m.elements = m.elements.filter(e => e.metadata?.role !== 'step')
    expect(requestRoute(m, 'api.e1')!.gap).toMatch(/none of the code files/)
  })

  it('says nothing of what ran on a map not traced, and nothing for an id that is no endpoint', () => {
    expect(requestRoute(model(false), 'api.e1')!.stops.map(s => s.seen)).toEqual([null, null, null, null])
    expect(requestRoute(model(true), 'api.e1.s1')).toBe(null)
    expect(requestRoute(model(true), 'nope')).toBe(null)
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
