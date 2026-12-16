import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from '../model'
import { countText, fuzzy, match, nearness, same, searchMap, words } from './logic'

const el = (id: string, parent: string | null) => ({ id, parent, title: id, kind: 'k', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle' })
// web → api → db, and ops → api (so db reaches ops only against direction).
const model: ModelJson = {
  name: 'm',
  elements: [el('web', null), el('svc', null), el('svc.api', 'svc'), el('svc.db', 'svc'), el('ops', null), el('lone', null)],
  relations: [
    { source: 'web', target: 'svc.api', title: 'calls' },
    { source: 'svc.api', target: 'svc.db', title: 'queries' },
    { source: 'ops', target: 'svc.api', title: 'deploys' },
  ],
}
const tree = new Tree(model)
const id = (s: string) => tree.byId.get(s)!

describe('same', () => {
  it('reads views close together as one place', () => {
    expect(same({ x: 0, y: 0, z: 1, selected: null }, { x: 10, y: 0, z: 1.05, selected: null }, 1000)).toBe(true)
    expect(same({ x: 0, y: 0, z: 1, selected: null }, { x: 5000, y: 0, z: 1, selected: null }, 1000)).toBe(false)
    expect(same({ x: 0, y: 0, z: 1, selected: 'a' }, { x: 0, y: 0, z: 1, selected: null }, 1000)).toBe(false)
    // Opening a card's Why or its comparison where you stand is another place, for Back to return from.
    expect(same({ x: 0, y: 0, z: 1, selected: 'a', rank: 'compare' }, { x: 0, y: 0, z: 1, selected: 'a', rank: 'why' }, 1000)).toBe(false)
    expect(same({ x: 0, y: 0, z: 1, selected: 'a', rank: null }, { x: 0, y: 0, z: 1, selected: 'a' }, 1000)).toBe(true)
    // A caller's stop followed for one request is another place than the same stop followed for another.
    expect(same({ x: 0, y: 0, z: 1, selected: 'browser', req: 'backend.kingdom.e1' }, { x: 0, y: 0, z: 1, selected: 'browser', req: 'backend.alliance.e1' }, 1000)).toBe(false)
    expect(same({ x: 0, y: 0, z: 1, selected: 'browser', req: null }, { x: 0, y: 0, z: 1, selected: 'browser' }, 1000)).toBe(true)
  })
  it('reads a file opened in the reader as a place of its own, whichever line it is scrolled to', () => {
    const v = { x: 0, y: 0, z: 1, selected: null }
    // Opening the reader where you stand is a place Back returns from; another file is another place.
    expect(same(v, { ...v, read: { path: 'src/leaf.ts', line: 37 } }, 1000)).toBe(false)
    expect(same({ ...v, read: { path: 'src/leaf.ts', line: 1 } }, { ...v, read: { path: 'src/wire.ts', line: 1 } }, 1000)).toBe(false)
    // Scrolling the file is the same place; no file read is none, however it is said.
    expect(same({ ...v, read: { path: 'src/leaf.ts', line: 1 } }, { ...v, read: { path: 'src/leaf.ts', line: 900 } }, 1000)).toBe(true)
    expect(same({ ...v, read: null }, v, 1000)).toBe(true)
    // Non-ASCII paths compare as written.
    expect(same({ ...v, read: { path: 'src/ünï.ts', line: 2 } }, { ...v, read: { path: 'src/ünï.ts', line: 3 } }, 1000)).toBe(true)
  })
})

describe('fuzzy', () => {
  it('needs every character in order', () => {
    expect(fuzzy('srt', 'SectorRuntime')).toBeGreaterThan(0)
    expect(fuzzy('xyz', 'SectorRuntime')).toBe(-1)
  })

  it('reads a space as any separator, or none', () => {
    expect(fuzzy('sign in', 'Accounts and sign-in')).toBeGreaterThan(0)
    expect(fuzzy('sign in', 'SignInPage')).toBeGreaterThan(0)
  })

  it('prefers word starts and runs', () => {
    expect(fuzzy('sr', 'SectorRuntime')).toBeGreaterThan(fuzzy('sr', 'Snapshot Broadcaster Rx'))
    expect(fuzzy('sector', 'SectorRuntime')).toBeGreaterThan(fuzzy('sector', 'SnapshotEncoderTor'))
  })

})

describe('searchMap', () => {
  const el = (id: string, title: string, extra = {}) => ({ id, title, ...extra })
  const els = [
    el('', 'root'),
    el('backend.military.intel', 'Intel', { features: ['Spies'] }),
    el('backend.military', 'War'),
    el('backend.misc.spyglass', 'Spyglass helpers'),
    el('backend.misc.sp', 'StepPolicy'),
    el('backend.k.reports', 'SpyReportDto', { metadata: { path: 'backend/src/intel/SpyReportDto.java' } }),
    el('web.x', 'index', { metadata: { path: 'web/src/pages/index.ts' }, features: ['Spies'] }),
    el('docs', 'Docs', { description: 'How sign-in works.' }),
  ]
  it('ranks whole names, then starts, then word starts, then letters in order', () => {
    expect(match('war', 'War')).toBe(100)
    expect(match('spy', 'Spies and reports')).toBeGreaterThanOrEqual(80)
    expect(match('report', 'Spies and reports')).toBeGreaterThanOrEqual(60)
    expect(match('spy', 'StepPolicy')).toBeLessThan(20)
    expect(match('xyz', 'War')).toBe(-1)
  })
  it('folds plurals and separators', () => {
    expect(match('spies', 'Spy')).toBe(100)
    expect(match('sign in', 'SignInPage')).toBeGreaterThanOrEqual(80)
  })
  it('puts a feature and a named part above a loose match', () => {
    const f = searchMap(els, 'spy')
    expect(f.features.map(x => x.name)).toEqual(['Spies'])
    expect(f.parts[0].i).toBe(3)
    expect(f.parts.at(-1)?.i).toBe(4)
  })
  it('lets an exact file path win', () => {
    expect(searchMap(els, 'web/src/pages/index.ts').files[0]).toEqual({ i: 6, score: 110, same: [6] })
    expect(searchMap(els, 'pages/index.ts').files[0].i).toBe(6)
  })
  it('finds a description last, and never the landscape', () => {
    expect(searchMap(els, 'sign-in').parts).toEqual([{ i: 7, score: 5 }])
    expect(searchMap(els, 'root').parts).toEqual([])
  })
})

describe('searchMap among identical names', () => {
  // Two places hold a Routing Handler with a Search Module inside; Pricing holds another directly.
  const rows: [string, string, number][] = [
    ['', 'root', -1],
    ['orders', 'Orders Area', 0], // 1
    ['orders.routing', 'Routing Handler', 1], // 2
    ['orders.routing.search', 'Search Module', 2], // 3
    ['pricing', 'Pricing Domain', 0], // 4
    ['pricing.routing', 'Routing Handler', 4], // 5
    ['pricing.routing.search', 'Search Module', 5], // 6
    ['pricing.s2', 'Search Module', 4], // 7
    ['pricing.idx', 'Search Modules Index', 4], // 8: starts with it
    ['pricing.hub', 'Global Search Module Hub', 4], // 9: its words start it
    ['pricing.re', 'Researchmodule', 4], // 10: inside it
    ['uni', 'Ünïcode Straße', 0], // 11
    ['orders.routing.handler', 'Handler', 2], // 12
  ]
  const els = rows.map(([id, title]) => ({ id, title }))
  const parent = rows.map(r => r[2])
  const parts = (q: string, here = 0) => searchMap(els, q, { parent, here }).parts.map(p => p.i)

  it('ranks a whole name, then its start, then its words, then inside it; equal ones in map order', () => {
    expect(parts('Search Module')).toEqual([3, 6, 7, 8, 9, 10])
    // The same query twice gives the same order.
    expect(parts('Search Module')).toEqual(parts('search module'))
  })
  it('ranks the place you are in first, then its neighbours, among equal matches only', () => {
    expect(parts('Search Module', 5)).toEqual([6, 7, 3, 8, 9, 10])
    expect(parts('Search Module', 3)).toEqual([3, 6, 7, 8, 9, 10])
    // Inside Pricing, its own Search Modules first; a prefix match nearby still follows every exact one far away.
    expect(parts('Search Module', 4)).toEqual([6, 7, 3, 8, 9, 10])
    expect(parts('Search Module', 1).slice(0, 3)).toEqual([3, 6, 7])
  })
  it('measures nearness up the tree, the whole map near everything', () => {
    const d = nearness(parent, 5)
    expect([6, 5, 7, 4, 3, 0].map(d)).toEqual([0, 0, 1, 1, 2, 2])
    expect([3, 6, 11].map(nearness(parent, 0))).toEqual([0, 0, 0])
  })
  it('finds a whole id first, and an id by its last parts', () => {
    const f = searchMap(els, 'pricing.routing.search', { parent, here: 0 })
    expect(f.parts[0]).toEqual({ i: 6, score: 120 })
    expect(parts('PRICING.S2')[0]).toBe(7)
    expect(parts('routing.search').slice(0, 2)).toEqual([3, 6])
    expect(parts('routing.search', 5).slice(0, 2)).toEqual([6, 3])
    // Without the map's parents, ids still qualify.
    expect(searchMap(els, 'orders.routing.search').parts[0].i).toBe(3)
  })
  it('lets ancestors\' words qualify a name, before it or marked with › or >', () => {
    expect(parts('pricing search module').slice(0, 2)).toEqual([6, 7])
    expect(parts('pricing search module')).not.toContain(3)
    expect(parts('Routing Handler › Search Module').slice(0, 2)).toEqual([3, 6])
    expect(parts('Orders › Search Module')[0]).toBe(3)
    expect(parts('Pricing > Routing > Search Module')[0]).toBe(6)
    expect(parts('pri rout search module')[0]).toBe(6)
    // A marked part names one ancestor: "Routing Handler" is not "Routing Hub" above "Catalog Handler".
    const spread = [...els, { id: 'hub', title: 'Routing Hub' }, { id: 'hub.cat', title: 'Catalog Handler' }, { id: 'hub.cat.s', title: 'Search Module' }]
    const sp = [...parent, 0, 13, 14]
    const near = (q: string, here: number) => searchMap(spread, q, { parent: sp, here }).parts.map(p => p.i)
    expect(near('Routing Handler › Search Module', 14)).not.toContain(15)
    expect(near('Routing Handler › Search Module', 14).slice(0, 2)).toEqual([3, 6])
    // Unmarked words may start words of different ancestors.
    expect(near('routing catalog search module', 0)[0]).toBe(15)
    // A marked qualifier no ancestor carries finds nothing by name.
    expect(parts('Billing › Search Module')).not.toContain(3)
    // Without parents, no qualification.
    expect(searchMap(els, 'pricing search module').parts.map(p => p.i)).not.toContain(6)
  })
  it('never lets a qualified name outrank one named whole', () => {
    // "routing handler": both Routing Handlers, before the Handler inside a Routing Handler.
    expect(parts('routing handler').slice(0, 3)).toEqual([2, 5, 12])
  })
  it('reads names in any script', () => {
    expect(words('Ünïcode Straße')).toEqual(['ünïcode', 'straße'])
    expect(parts('straße')).toEqual([11])
    expect(parts('ünï')).toEqual([11])
    expect(match('Straße', 'Ünïcode Straße')).toBeGreaterThanOrEqual(60)
  })
  it('finds nothing for an empty query or a word nothing carries', () => {
    for (const q of ['', '   ', 'zzqx']) expect(searchMap(els, q, { parent, here: 5 })).toEqual({ features: [], parts: [], files: [] })
  })
  it('returns every match, however many: the caller shows some and counts the rest', () => {
    const many = [{ id: '', title: 'root' }, ...Array.from({ length: 1500 }, (_, k) => ({ id: `m${k}`, title: 'Search Module' }))]
    const f = searchMap(many, 'search module', { parent: [-1, ...many.slice(1).map(() => 0)], here: 0 })
    expect(f.parts.length).toBe(1500)
    expect(f.parts.slice(0, 3).map(p => p.i)).toEqual([1, 2, 3])
    expect(countText(12, f.parts.length)).toBe('12 of 1,500')
  })
})

describe('countText', () => {
  it('says how many show of how many match, thousands grouped', () => {
    expect(countText(12, 44)).toBe('12 of 44')
    expect(countText(44, 44)).toBe('44')
    expect(countText(0, 0)).toBe('0')
    expect(countText(1, 1)).toBe('1')
    expect(countText(999, 1000)).toBe('999 of 1,000')
    expect(countText(1200, 9446)).toBe('1,200 of 9,446')
  })
})
