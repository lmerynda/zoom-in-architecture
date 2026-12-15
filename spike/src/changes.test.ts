import { describe, expect, it } from 'vitest'
import { changeCount, changeCounts, changeItems, changeLens, ghostPairs, parseChanges, sinceText, type Changes } from './changes'
import { aggregateEdges, Tree, type ElementJson, type ModelJson } from './model'

const el = (id: string, parent: string | null, path?: string): ElementJson => ({ id, parent, title: id, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle', ...(path ? { metadata: { path } } : {}) })
const none = { added: [], removed: [] }
const model = (changed?: Changes): ModelJson => ({
  name: 'shop',
  elements: [el('web', null), el('web.pages', 'web'), el('web.pages.home', 'web.pages', 'web/home.ts'), el('api', null), el('api.orders', 'api'), el('api.orders.ctl', 'api.orders', 'api/Ctl.java'), el('api.store', 'api'), el('api.store.repo', 'api.store', 'api/Repo.java'), el('db', null)],
  relations: [
    { source: 'web.pages.home', target: 'api.orders.ctl', title: 'GET /orders', kind: 'runtime' },
    { source: 'api.orders.ctl', target: 'api.store.repo', title: '', kind: 'code' },
    { source: 'api.store.repo', target: 'db', title: 'JPA', kind: 'runtime' },
  ],
  ...(changed ? { changed } : {}),
})
const changed: Changes = {
  since: { commit: 'abcdef0123', dirty: true, at: '2026-11-20T00:00:00.000Z' },
  endpoints: { added: [{ title: 'DELETE /orders/{id}', at: 'api.orders.ctl' }], removed: [{ title: 'GET /old' }] },
  crossings: { added: [], removed: [{ from: 'web', to: 'db', title: 'web → db' }] },
  dependencies: { added: [{ from: 'api.orders', to: 'api.store', title: 'orders → store' }, { from: 'api.store', to: 'db', title: 'store → db' }], removed: [] },
  parts: none, moved: [],
}

describe('what changed since the upload before', () => {
  it('has no lens and no new arrows on a map with no earlier upload', () => {
    const t = new Tree(model())
    expect(t.changed).toBe(null)
    expect(t.relNew).toEqual([false, false, false])
    expect(changeLens(t)).toBe(null)
    expect(changeCount(null)).toBe(0)
    // A list with nothing in it is no change either.
    expect(changeLens(new Tree(model({ since: null, endpoints: none, crossings: none, dependencies: none, parts: none, moved: [] })))).toBe(null)
  })

  it('marks the arrows that make a new dependency or crossing, and the edges that fold them in', () => {
    const t = new Tree(model(changed))
    expect(t.relNew).toEqual([false, true, true])
    // Rolled up to the top level, api → db carries a new arrow; web → api does not.
    const top = (i: number) => { while (t.depth[i] > 1) i = t.parent[i]; return i }
    const edges = aggregateEdges(t, top).map(e => [t.els[e.s].id, t.els[e.t].id, e.fresh])
    expect(edges).toEqual([['web', 'api', false], ['api', 'db', true]])
  })

  it('counts each change once on every card it touches or sits inside', () => {
    const t = new Tree(model(changed))
    const c = changeCounts(t, changed), at = (id: string) => c[t.byId.get(id)!]
    // api holds the endpoint and both ends of orders → store, and one end of store → db: 3 changes.
    expect([at('api'), at('api.orders'), at('api.orders.ctl'), at('api.store'), at('db'), at('web'), at('web.pages')]).toEqual([3, 2, 1, 2, 2, 1, 0])
    const lens = changeLens(t)!
    expect(lens.name).toBe('changed')
    expect(lens.heat[t.byId.get('web.pages')!]).toBe(0)
    expect(lens.heat[t.byId.get('api.store')!]).toBe(1)
    expect(changeCount(changed)).toBe(5)
  })

  it('names what it compares with by commit and age, or says it does not know', () => {
    const now = Date.parse('2026-11-22T00:00:00.000Z')
    expect(sinceText(changed.since, now)).toBe('abcdef0+ · 2 days ago')
    expect(sinceText({ at: '2026-11-21T23:58:00.000Z' }, now)).toBe('2 min ago')
    expect(sinceText(null, now)).toBe('the upload before')
  })
})

describe('the change list as one sequence, and the ghosts it draws', () => {
  const moved: Changes = {
    ...changed,
    dependencies: { added: [{ from: 'api.orders', to: 'api.store', title: 'orders → store' }], removed: [{ from: 'api.orders', to: 'db', title: 'orders → db' }, { from: 'api.gone', to: 'db', title: 'gone → db' }] },
    parts: { added: [{ id: 'api.store', title: 'Order store' }], removed: [{ id: 'api.gone', title: 'Gone' }] },
    moved: [{ path: 'api/Repo.java', title: 'Repo', from: 'api.orders', fromTitle: 'orders', to: 'api.store', toTitle: 'store' }],
  }
  it('lists every change once, in list order, each at the cards it still has', () => {
    const t = new Tree(model(moved)), id = (i: number) => (i > 0 ? t.els[i].id : null)
    const items = changeItems(t, moved)
    expect(items.map(c => `${c.how} ${c.kind} ${c.title} ${id(c.a)} ${id(c.b)}`)).toEqual([
      'added endpoint DELETE /orders/{id} api.orders.ctl null',
      'removed endpoint GET /old null null',
      'added part Order store api.store null',
      'removed part Gone null null',
      'moved moved Repo: orders → store api.store.repo api.orders',
      'removed crossing web → db web db',
      'added dependency orders → store api.orders api.store',
      'removed dependency orders → db api.orders db',
      'removed dependency gone → db null db',
    ])
    expect(changeCount(moved)).toBe(items.length)
    // A ghost route needs both its ends on the map.
    expect(ghostPairs(items).map(c => c.title)).toEqual(['web → db', 'orders → db'])
    // A move counts at the file and at the part it left; a new part at itself.
    const c = changeCounts(t, moved)
    expect(c[t.byId.get('api.store.repo')!]).toBe(1)
    expect(c[t.byId.get('api.orders')!]).toBe(4)
  })

  it('names each change by words that stay the same in any tree, each one its own', () => {
    const items = changeItems(new Tree(model(moved)), moved)
    expect(items.map(c => c.key)).toEqual([
      'endpoint~DELETE /orders/{id}',
      'endpoint~GET /old',
      'part~api.store',
      'part~api.gone',
      'moved~api/Repo.java',
      'crossing~web~db',
      'dependency~api.orders~api.store',
      'dependency~api.orders~db',
      'dependency~api.gone~db',
    ])
    expect(new Set(items.map(c => c.key)).size).toBe(items.length)
    // The list moving on (fewer changes before it) leaves a change's words, and so finds it at its new place; a gone one is found nowhere.
    const fewer: Changes = { ...moved, endpoints: { added: [], removed: [] } }
    const again = changeItems(new Tree(model(fewer)), fewer)
    expect(again.findIndex(c => c.key === 'dependency~api.orders~api.store')).toBe(4)
    expect(again.findIndex(c => c.key === 'endpoint~GET /old')).toBe(-1)
    // Non-ASCII words are kept as they are.
    const named: Changes = { ...moved, parts: { added: [{ id: 'api.größe', title: '名前' }], removed: [] } }
    expect(changeItems(new Tree(model(named)), named).some(c => c.key === 'part~api.größe')).toBe(true)
  })

  it('refuses a change list from a store that did not tell parts and moved files, whole', () => {
    const { parts: _, moved: __, ...old } = changed
    expect(parseChanges(old)).toBe(null)
    expect(parseChanges(undefined)).toBe(null)
    expect(parseChanges(changed)).toBe(changed)
    expect(new Tree({ ...model(), changed: old as Changes }).changed).toBe(null)
  })
})
