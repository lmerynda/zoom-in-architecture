import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson, type RelKind } from './model'
import { COUPLING_MIN, findProblem, findProblems, isEntry, judgedRelations, MAX_COUPLINGS, namedLayer, problemFromWords, problemKey, problemLine, problemMarks, problemWords, problemsAt, ringCuts, sccs, strandCounts, uncounted, wayCounts, whatIf, whatIfText, entryFiles } from './problems'

/** A part (with children) or a file (with a path), titled by the last word of its id unless given. */
const part = (id: string, title?: string, extra = {}) => ({ id, parent: id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : null, title: title ?? id.split('.').pop()!, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle', ...extra })
const file = (id: string, title?: string) => part(id, title, { kind: 'code', metadata: { path: `src/${id.replace(/\./g, '/')}.ts` } })
/** n relations from a to b, of a kind; each a distinct pair of files when the ends hold several. */
const uses = (a: string, b: string, n = 1, kind: RelKind = 'code') => Array.from({ length: n }, () => ({ source: a, target: b, title: b.split('.').pop()!, kind }))
const build = (elements: ReturnType<typeof part>[], relations: ReturnType<typeof uses>) => new Tree({ name: 'm', elements, relations } as ModelJson)
const titles = (t: Tree, r: ReturnType<typeof findProblems>) => r.list.map(p => `${p.kind}:${p.title}`)

/** Two sibling parts under an app, each with one file. */
const pair = (aTitle = 'Billing', bTitle = 'Orders') => [part('app'), part('app.a', aTitle), file('app.a.x', 'X'), part('app.b', bTitle), file('app.b.y', 'Y')]

describe('findProblems: cycles', () => {
  it('finds nothing on an empty map, or one with no relations', () => {
    expect(findProblems(build([], [])).list).toEqual([])
    expect(findProblems(build(pair(), [])).list).toEqual([])
  })

  it('names the lighter way of two parts using each other as the one to cut', () => {
    const t = build(pair(), [...uses('app.a.x', 'app.b.y', 9), ...uses('app.b.y', 'app.a.x', 1)])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['cycle:Orders → Billing'])
    const p = r.list[0]
    expect([p.a, p.b]).toEqual([t.byId.get('app.b'), t.byId.get('app.a')])
    expect(p.rels).toHaveLength(1)
    expect(p.level).toBe(t.byId.get('app'))
    expect(p.why).toContain('1 use this way against 9 the other')
  })

  it('calls two parts using each other about equally a tangle, both ways suspect', () => {
    const t = build(pair(), [...uses('app.a.x', 'app.b.y', 3), ...uses('app.b.y', 'app.a.x', 2)])
    const r = findProblems(t)
    expect(r.list).toHaveLength(1)
    expect(r.list[0].title).toBe('Billing ↔ Orders')
    expect(r.list[0].rels).toHaveLength(5)
    expect(r.list[0].why).toContain('tangle')
  })

  it('leaves files of one part using each other alone: that is the part holding together', () => {
    const t = build([part('app'), file('app.x'), file('app.y')], [...uses('app.x', 'app.y'), ...uses('app.y', 'app.x')])
    expect(findProblems(t).list).toEqual([])
  })

  it('finds a ring of three and the use that closes it, with the ring in order', () => {
    const els = [part('app'), ...['a', 'b', 'c'].flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `${k}F`)])]
    const t = build(els, [...uses('app.a.f', 'app.b.f', 5), ...uses('app.b.f', 'app.c.f', 5), ...uses('app.c.f', 'app.a.f', 1)])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['cycle:C → A'])
    expect(r.list[0].ring!.map(i => t.els[i].title)).toEqual(['C', 'A', 'B', 'C'])
    expect(r.list[0].why).toContain('ring of 3')
    expect(problemLine(t, r.list[0], t.byId.get('app')!)).toBe('Cycle · ring of 3 · 1 use')
  })

  it('does not judge an entry file’s wiring, calls at runtime or type-only imports', () => {
    const els = [part('app'), part('app.shell', 'Shell'), file('app.shell.main', 'main'), file('app.shell.errors', 'Errors'), part('app.cmd', 'Commands'), file('app.cmd.run', 'Run')]
    const wiring = build(els, [...uses('app.shell.main', 'app.cmd.run'), ...uses('app.cmd.run', 'app.shell.errors', 4)])
    expect(findProblems(wiring).list).toEqual([])
    const runtime = build(pair(), [...uses('app.a.x', 'app.b.y', 4), ...uses('app.b.y', 'app.a.x', 1, 'runtime')])
    expect(findProblems(runtime).list).toEqual([])
    const typed = new Tree({ name: 'm', elements: pair(), relations: [...uses('app.a.x', 'app.b.y', 4), ...uses('app.b.y', 'app.a.x', 1, 'types')] } as ModelJson, { types: true })
    expect(findProblems(typed).list).toEqual([])
  })

  it('names a problem in words an address can carry, and finds it by them again', () => {
    const t = build(pair(), [...uses('app.a.x', 'app.b.y', 9), ...uses('app.b.y', 'app.a.x', 1)])
    const r = findProblems(t)
    expect(problemWords(t, r.list[0])).toBe('cycle~app.a~app.b')
    expect(problemFromWords(t, r, 'cycle~app.a~app.b')).toBe(0)
    expect(problemFromWords(t, r, 'grain~app.a~app.b')).toBe(-1)
    expect(problemFromWords(t, r, '')).toBe(-1)
    // A tangle whose ends swap as its counts change keeps its words.
    const tangle = (n: number) => build(pair(), [...uses('app.a.x', 'app.b.y', n), ...uses('app.b.y', 'app.a.x', 5 - n)])
    expect(problemWords(tangle(3), findProblems(tangle(3)).list[0])).toBe(problemWords(tangle(2), findProblems(tangle(2)).list[0]))
    // A ring of three carries its ring in order, from the part whose use closes it.
    const els = [part('app'), ...['a', 'b', 'c'].flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `${k}F`)])]
    const ring = build(els, [...uses('app.a.f', 'app.b.f', 5), ...uses('app.b.f', 'app.c.f', 5), ...uses('app.c.f', 'app.a.f', 1)])
    expect(problemWords(ring, findProblems(ring).list[0])).toBe('cycle~app.a~app.c~app.c>app.a>app.b>app.c')
  })

  it('lists the clearest cycles first: a few uses against many before an even pair', () => {
    const els = [part('app'), ...['a', 'b', 'c', 'd'].flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `${k}F`)])]
    const t = build(els, [
      ...uses('app.a.f', 'app.b.f', 3), ...uses('app.b.f', 'app.a.f', 1),
      ...uses('app.c.f', 'app.d.f', 12), ...uses('app.d.f', 'app.c.f', 1),
    ])
    expect(titles(t, findProblems(t))).toEqual(['cycle:D → C', 'cycle:B → A'])
  })
})

describe('findProblems: against the grain', () => {
  const layered = [part('app'), part('app.store', 'Kingdom state and storage'), file('app.store.e', 'KingdomEntity'), file('app.store.t', 'KingdomTurn'),
    part('app.war', 'War'), file('app.war.svc', 'ArmyService'), file('app.war.kind', 'AttackType'), part('app.api', 'Kingdom API'), file('app.api.c', 'KingdomController')]

  it('flags a store reaching into a feature that names itself, said once between the two parts', () => {
    const t = build(layered, [...uses('app.store.e', 'app.war.svc', 2), ...uses('app.store.t', 'app.war.svc')])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['grain:Kingdom state and storage → War'])
    expect(r.list[0].rels).toHaveLength(3)
    expect(r.list[0].why).toBe('A model or store using a feature: 3 uses against the grain.')
  })

  it('does not guess: a target whose file and parts name no layer is not judged', () => {
    expect(findProblems(build(layered, uses('app.store.e', 'app.war.kind', 3))).list).toEqual([])
  })

  it('judges a feature using the front only where a part names the front', () => {
    const els = [...layered, part('app.game', 'Game loop'), file('app.game.c', 'SessionController')]
    expect(findProblems(build(els, uses('app.war.svc', 'app.game.c'))).list).toEqual([])
    const t = build(els, uses('app.war.svc', 'app.api.c'))
    expect(findProblems(t).list.map(p => p.why)).toEqual(['A feature using the API or UI in front: 1 use against the grain.'])
  })

  it('gives each reason when one pair holds uses of two kinds', () => {
    const els = [part('app'), part('app.low', 'Low'), file('app.low.h', 'MathHelpers'), file('app.low.s', 'OrderStore'), part('app.up', 'Up'), file('app.up.svc', 'OrderService'), file('app.up.c', 'OrderController')]
    const mixed = build(els, [...uses('app.low.h', 'app.up.svc'), ...uses('app.low.s', 'app.up.c')])
    expect(findProblems(mixed).list.map(p => p.why)).toEqual(['A shared part using a feature (1), a model or store using the API or UI in front (1): 2 uses against the grain.'])
  })

  it('flags a store using the API in front of it', () => {
    const t = build(layered, uses('app.store.e', 'app.api.c'))
    expect(titles(t, findProblems(t))).toEqual(['grain:Kingdom state and storage → Kingdom API'])
  })

  it('does not take an unnamed file for a feature: a DTO naming an enum beside it is fine', () => {
    const t = build([part('app'), part('app.war', 'War'), file('app.war.dto', 'AttackDto'), file('app.war.kind', 'AttackType'), file('app.war.svc', 'AttackService')],
      uses('app.war.dto', 'app.war.kind'))
    expect(findProblems(t).list).toEqual([])
    // A file that names its layer is judged against one that names a higher one.
    const up = build([part('app'), part('app.war', 'War'), file('app.war.dto', 'AttackDto'), file('app.war.svc', 'AttackService')], uses('app.war.dto', 'app.war.svc'))
    expect(titles(up, findProblems(up))).toEqual(['grain:AttackDto → AttackService'])
  })

  it('keeps shared parts and models one band: a config naming a DTO is not against the grain', () => {
    const t = build([part('app'), part('app.cfg', 'Balance config'), file('app.cfg.c', 'Costs'), part('app.m', 'Shared model'), file('app.m.d', 'UnitsDto')], uses('app.cfg.c', 'app.m.d'))
    expect(findProblems(t).list).toEqual([])
  })

  it('says a use against the grain that closes a cycle once, on the cycle', () => {
    const t = build(layered, [...uses('app.war.svc', 'app.store.e', 6), ...uses('app.store.e', 'app.war.svc')])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['cycle:Kingdom state and storage → War'])
    expect(r.list[0].why).toContain('It also runs against the grain: a model or store using a feature.')
  })

  it('counts the parts whose names say a layer and those that do not', () => {
    const r = findProblems(build(layered, []))
    // app and War name none; the store and the API do.
    expect([r.layered, r.unlayered]).toEqual([2, 2])
  })
})

describe('findProblems: heaviest couplings', () => {
  const many = (k: number) => [part('app'), ...Array.from({ length: k }, (_, j) => [part(`app.p${j}`, `Part ${j}`), file(`app.p${j}.f`, `F${j}`)]).flat()]

  it(`lists a pair from ${COUPLING_MIN} uses, not below, heaviest first by count (12 before 10)`, () => {
    const t = build(many(4), [...uses('app.p0.f', 'app.p1.f', COUPLING_MIN - 1), ...uses('app.p2.f', 'app.p3.f', COUPLING_MIN), ...uses('app.p1.f', 'app.p2.f', 12)])
    expect(titles(t, findProblems(t))).toEqual(['coupling:Part 1 → Part 2', 'coupling:Part 2 → Part 3'])
  })

  it(`lists at most ${MAX_COUPLINGS}`, () => {
    const rels = Array.from({ length: 7 }, (_, j) => uses(`app.p${j}.f`, `app.p${j + 1}.f`, 20 + j)).flat()
    expect(findProblems(build(many(8), rels)).list.filter(p => p.kind === 'coupling')).toHaveLength(MAX_COUPLINGS)
  })

  it('leaves a pair to the nested pair that carries most of it', () => {
    const els = [part('app'), part('app.a', 'A'), part('app.a.in', 'A inner'), file('app.a.in.f', 'Af'), part('app.b', 'B'), part('app.b.in', 'B inner'), file('app.b.in.f', 'Bf')]
    const t = build(els, uses('app.a.in.f', 'app.b.in.f', 15))
    // The rolled-up pair A → B carries the same 15 as A inner → B inner, which is not siblings: A → B stays.
    expect(titles(t, findProblems(t))).toEqual(['coupling:A → B'])
  })

  it('says a coupling that is also a cycle on the cycle’s row', () => {
    const t = build(pair(), [...uses('app.a.x', 'app.b.y', 30), ...uses('app.b.y', 'app.a.x', 2)])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['cycle:Orders → Billing'])
    expect(r.list[0].why).toContain('One of the 5 heaviest couplings: 32 uses in all.')
  })
})

describe('layers from names', () => {
  const t = build([
    part('a', 'Kingdom state and storage'), part('a.f', 'x'), part('b', 'API client'), part('b.f', 'x'), part('c', 'Kingdom API'), part('c.f', 'x'),
    part('d', 'Données et état'), part('d.f', 'x'), part('e', 'Data and API'), part('e.f', 'x'), part('g', 'UI kit'), part('g.f', 'x'),
    part('h', 'Game database', { kind: 'database' }), part('h.f', 'x'),
    file('z.KingdomEntity'), file('z.ChatPresentationModel'), file('z.MarketService'), file('z.AuthController'), file('z.AttackType'),
  ].map(e => (e.id.startsWith('z.') ? { ...e, parent: null } : e)), [])
  const at = (id: string) => namedLayer(t, t.byId.get(id)!)

  it('reads a part’s title, its kind, and a file’s last word', () => {
    expect(['a', 'b', 'c', 'g', 'h'].map(at)).toEqual(['data', 'data', 'edge', 'shared', 'data'])
    expect(['z.KingdomEntity', 'z.ChatPresentationModel', 'z.MarketService', 'z.AuthController', 'z.AttackType'].map(at)).toEqual(['data', 'edge', 'feature', 'edge', null])
  })

  it('says nothing for a title in other words, or one naming a low and a high layer', () => {
    expect([at('d'), at('e')]).toEqual([null, null])
  })
})

describe('entry files, order and scope', () => {
  it('knows an entry file by its name', () => {
    const t = build([file('Program'), file('main'), file('index'), file('App'), file('GameApplication'), file('Programs'), file('domain')].map(e => ({ ...e, parent: null })), [])
    // index.ts is a module's front, not a program's start: it is judged like any file.
    expect(t.els.slice(1).map((_, k) => isEntry(t, k + 1))).toEqual([true, true, false, true, true, false, false])
  })

  it('cuts a ring at its lightest use, and two rings sharing a use at that use alone', () => {
    const ring = [new Map([[1, 5]]), new Map([[2, 5]]), new Map([[0, 1]])]
    expect(ringCuts([0, 1, 2], ring)).toEqual([[2, 0]])
    expect(ring[2].get(0)).toBe(1)
    // 0 → 1 → 2 → 0 and 0 → 1 → 3 → 0 share 0 → 1: cutting it (2) beats cutting both ways back (3 + 3).
    const two = [new Map([[1, 2]]), new Map([[2, 9], [3, 9]]), new Map([[0, 3]]), new Map([[0, 3]])]
    expect(ringCuts([0, 1, 2, 3], two)).toEqual([[0, 1]])
  })

  it('finds a problem again by what it is: a tangle either way round, a one-way cycle only its own way', () => {
    const tangle = build(pair(), [...uses('app.a.x', 'app.b.y', 4), ...uses('app.b.y', 'app.a.x', 4)])
    const flipped = build(pair(), [...uses('app.a.x', 'app.b.y', 4), ...uses('app.b.y', 'app.a.x', 5)])
    const key = problemKey(tangle, findProblems(tangle).list[0])
    expect(key.both).toBe(true)
    expect(findProblem(flipped, findProblems(flipped), key)).toBe(0)
    const one = build(pair(), [...uses('app.a.x', 'app.b.y', 9), ...uses('app.b.y', 'app.a.x', 1)])
    const other = build(pair(), [...uses('app.a.x', 'app.b.y', 1), ...uses('app.b.y', 'app.a.x', 9)])
    const k1 = problemKey(one, findProblems(one).list[0])
    expect(findProblem(one, findProblems(one), k1)).toBe(0)
    expect(findProblem(other, findProblems(other), k1)).toBe(-1)
    expect(findProblem(one, findProblems(one), null)).toBe(-1)
  })

  it('does not take a tangle for the ring it replaced between the same two parts', () => {
    const ks = ['a', 'b', 'c']
    const els = [part('app'), ...ks.flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `${k}F`)])]
    const ring = build(els, [...uses('app.a.f', 'app.b.f', 5), ...uses('app.b.f', 'app.c.f', 5), ...uses('app.c.f', 'app.a.f', 2)])
    const key = problemKey(ring, findProblems(ring).list[0])
    expect(key.ring).toBe('app.c>app.a>app.b>app.c')
    // A use back from A to C makes C and A a tangle: the ring is gone, not found as the tangle.
    const tangled = build(els, [...uses('app.a.f', 'app.b.f', 5), ...uses('app.b.f', 'app.c.f', 5), ...uses('app.c.f', 'app.a.f', 2), ...uses('app.a.f', 'app.c.f', 2)])
    expect(findProblems(tangled).list.map(p => p.title)).toEqual(['C ↔ A'])
    expect(findProblem(tangled, findProblems(tangled), key)).toBe(-1)
  })

  it('lists at a place the problems at or under it', () => {
    const els = [part('top'), part('top.app'), part('top.app.a', 'A'), file('top.app.a.f', 'Af'), part('top.app.b', 'B'), file('top.app.b.f', 'Bf'), part('other'), file('other.f', 'Of')]
    const t = build(els, [...uses('top.app.a.f', 'top.app.b.f', 4), ...uses('top.app.b.f', 'top.app.a.f', 1)])
    const r = findProblems(t)
    expect(problemsAt(t, r, 0)).toEqual([0])
    expect(problemsAt(t, r, t.byId.get('top')!)).toEqual([0])
    expect(problemsAt(t, r, t.byId.get('other')!)).toEqual([])
    expect(problemLine(t, r.list[0], 0)).toBe('Cycle · 1 use · in app')
  })
})

/** Per level, the rings of parts still using each other once every relation a cycle flags is cut. */
function ringsLeft(t: Tree, r: ReturnType<typeof findProblems>): string[] {
  const cut = new Set(r.list.filter(p => p.kind === 'cycle').flatMap(p => p.rels))
  const levels = new Map<number, Map<number, number>[]>()
  for (const k of judgedRelations(t)) {
    if (cut.has(k)) continue
    const s = t.rels[k * 2], u = t.rels[k * 2 + 1], c = t.lca(s, u), kids = t.children[c]
    const a = kids.indexOf(t.childUnder(c, s)), b = kids.indexOf(t.childUnder(c, u))
    if (t.els[kids[a]].metadata?.path || t.els[kids[b]].metadata?.path) continue
    const adj = levels.get(c) ?? kids.map(() => new Map<number, number>())
    levels.set(c, adj)
    adj[a].set(b, 1)
  }
  return [...levels].flatMap(([c, adj]) => sccs(adj.length, adj).map(ring => `${t.els[c].title}: ${ring.map(j => t.els[t.children[c][j]].title).join(', ')}`))
}

describe('findProblems: what the flags leave', () => {
  const parts = (ks: string[]) => [part('app'), ...ks.flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `${k}F`)])]

  it('finds a ring left once a pair’s lighter way is cut', () => {
    const t = build(parts(['a', 'b', 'c']), [...uses('app.a.f', 'app.b.f', 5), ...uses('app.b.f', 'app.a.f', 1), ...uses('app.b.f', 'app.c.f', 5), ...uses('app.c.f', 'app.a.f', 5)])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['cycle:B → A', 'cycle:C → A'])
    expect(ringsLeft(t, r)).toEqual([])
  })

  it('flags one use for a simple ring, however its weights fall', () => {
    const t = build(parts(['a', 'b', 'c', 'd']), [...uses('app.a.f', 'app.b.f', 5), ...uses('app.b.f', 'app.c.f', 9), ...uses('app.c.f', 'app.d.f', 1), ...uses('app.d.f', 'app.a.f', 5)])
    const r = findProblems(t)
    expect(titles(t, r)).toEqual(['cycle:C → D'])
    expect(r.list[0].ring!.map(i => t.els[i].title)).toEqual(['C', 'D', 'A', 'B', 'C'])
  })

  it('leaves no ring on random maps once every flagged use is cut (seeded)', () => {
    let seed = 7
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const ks = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    for (let trial = 0; trial < 40; trial++) {
      const rels = ks.flatMap(x => ks.flatMap(y => (x !== y && rand() < 0.3 ? uses(`app.${x}.f`, `app.${y}.f`, 1 + Math.floor(rand() * 6)) : [])))
      const t = build(parts(ks), rels)
      expect(ringsLeft(t, findProblems(t)), `trial ${trial}`).toEqual([])
    }
  })

  it('opens a map whose parts chain 10,000 deep without overflowing the stack', () => {
    const n = 10_000
    const els = [part('app'), ...Array.from({ length: n }, (_, j) => [part(`app.p${j}`, `P${j}`), file(`app.p${j}.f`, `F${j}`)]).flat()]
    const t = build(els, Array.from({ length: n - 1 }, (_, j) => uses(`app.p${j}.f`, `app.p${j + 1}.f`)).flat())
    expect(findProblems(t).list).toEqual([])
    const adj = Array.from({ length: n }, (_, j) => new Map([[(j + 1) % n, 1]]))
    expect(sccs(n, adj)[0]).toHaveLength(n)
  })

  it('does not judge a link drawn between parts, only a file’s use of a file', () => {
    const t = build([part('app'), part('app.a', 'A'), part('app.b', 'B')], [...uses('app.a', 'app.b', 12), ...uses('app.b', 'app.a', 1)])
    expect(findProblems(t).list).toEqual([])
  })

  it('names the heaviest couplings five at most, counting those said on a cycle', () => {
    const ks = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const rels = ks.slice(0, -1).flatMap((x, j) => uses(`app.${x}.f`, `app.${ks[j + 1]}.f`, 20 + j))
    const r = findProblems(build(parts(ks), [...rels, ...uses('app.g.f', 'app.f.f', 1)]))
    const named = r.list.filter(p => p.kind === 'coupling' || /heaviest couplings/.test(p.why)).length
    expect(named).toBe(MAX_COUPLINGS)
    expect(r.list[0].title).toBe('G → F')
    expect(r.list[0].why).toContain('One of the 5 heaviest couplings: 26 uses in all.')
  })

  it('leaves an entry file’s wiring out of couplings too', () => {
    const els = [part('app'), part('app.shell', 'Shell'), file('app.shell.main', 'main'), part('app.cmd', 'Commands'), file('app.cmd.run', 'Run')]
    expect(findProblems(build(els, uses('app.shell.main', 'app.cmd.run', 30))).list).toEqual([])
  })

  it('takes errors for shared words: a model throwing the shell’s exceptions is not against the grain', () => {
    const els = [part('app'), part('app.shell', 'Command shell'), file('app.shell.x', 'ToolExceptions'), part('app.s', 'Sessions'), file('app.s.m', 'SessionModel')]
    expect(findProblems(build(els, uses('app.s.m', 'app.shell.x'))).list).toEqual([])
  })

  it('cuts a 10,000-part ring and a dense level of 51 parts quickly', () => {
    const n = 10_000
    const ring = Array.from({ length: n }, (_, j) => new Map([[(j + 1) % n, j === 7 ? 1 : 2]]))
    let t0 = performance.now()
    expect(ringCuts(Array.from({ length: n }, (_, j) => j), ring)).toEqual([[7, 8]])
    expect(performance.now() - t0).toBeLessThan(2000)
    // Every pair of 51 parts used one way or the other: 1,275 uses, many rings.
    const ks = Array.from({ length: 51 }, (_, j) => `p${j}`)
    const rels = ks.flatMap((x, i) => ks.slice(i + 1).map((y, j) => ((i + j) % 3 ? uses(`app.${x}.f`, `app.${y}.f`) : uses(`app.${y}.f`, `app.${x}.f`))[0]))
    t0 = performance.now()
    const t = build(parts(ks), rels)
    const r = findProblems(t)
    expect(performance.now() - t0).toBeLessThan(2000)
    expect(ringsLeft(t, r)).toEqual([])
  })
})

describe('whatIf: the graph without a problem’s uses', () => {
  it('takes a cycle’s flagged way away, and the cycle with it, leaving the map as it was', () => {
    const t = build(pair(), [...uses('app.a.x', 'app.b.y', 9), ...uses('app.b.y', 'app.a.x', 1)])
    const r = findProblems(t)
    const w = whatIf(t, r, 0)
    expect(w.removed).toEqual(r.list[0].rels)
    expect([w.survives, w.cyclesBefore.length, w.cyclesAfter.length, w.before, w.after]).toEqual([false, 1, 0, 1, 0])
    const words = whatIfText(t, r.list[0], w)
    expect(words.verdict).toBe('Without the 1 use from Orders to Billing, this cycle is gone.')
    expect(words.level).toBe('Cycles in app: 1 now, 0 after. Problems on the whole map: 1 now, 0 after.')
    expect(words.caveat).toMatch(/graph only.*cannot say a refactoring/)
    // The map is read, never changed.
    expect(findProblems(t).list).toHaveLength(1)
  })

  it('says what is left at the level: a ring the pair also closed stays', () => {
    const els = [part('app'), ...['a', 'b', 'c'].flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `F${k}`)])]
    const t = build(els, [...uses('app.a.f', 'app.b.f', 1), ...uses('app.b.f', 'app.a.f', 5), ...uses('app.a.f', 'app.c.f', 3), ...uses('app.c.f', 'app.b.f', 3)])
    const r = findProblems(t)
    const k = r.list.findIndex(p => p.title === 'A → B' && p.ring?.length === 3)
    const w = whatIf(t, r, k)
    expect(w.survives).toBe(false)
    expect(w.cyclesBefore.length).toBe(2)
    // B → A → C → B is still a ring without A → B.
    expect(w.cyclesAfter.map(p => p.ring!.map(i => t.els[i].title).join(' → '))).toHaveLength(1)
    expect(whatIfText(t, r.list[k], w).level).toMatch(/^Cycles in app: 2 now, 1 after \(/)
  })

  it('takes every use of a heavy coupling away, both ways', () => {
    const t = build(pair(), [...uses('app.a.x', 'app.b.y', COUPLING_MIN)])
    const r = findProblems(t)
    const w = whatIf(t, r, 0)
    expect(w.removed).toHaveLength(COUPLING_MIN)
    expect(w.survives).toBe(false)
    expect(whatIfText(t, r.list[0], w).verdict).toBe(`Without the ${COUPLING_MIN} uses between Billing and Orders, this coupling is gone.`)
  })
})

describe('problemMarks: one answer for what the map marks', () => {
  const els = [part('app'), ...['a', 'b', 'c'].flatMap(k => [part(`app.${k}`, k.toUpperCase()), file(`app.${k}.f`, `F${k}`)])]
  const t = build(els, [...uses('app.a.f', 'app.b.f', 1), ...uses('app.b.f', 'app.a.f', 5), ...uses('app.a.f', 'app.c.f', 3), ...uses('app.c.f', 'app.b.f', 3)])
  const r = findProblems(t)
  const k = r.list.findIndex(p => p.title === 'A → B' && p.ring?.length === 3)
  const listed = r.list.map((_, j) => j)
  const sorted = (s: Iterable<number>) => [...new Set(s)].sort((x, y) => x - y)

  it('marks nothing with nothing listed or open', () => {
    expect(problemMarks(r, [], -1, null)).toBeNull()
  })

  it('marks the listed problems faint and the open one strong', () => {
    const m = problemMarks(r, listed, k, null)!
    expect(sorted(m.open)).toEqual(sorted(r.list[k].rels))
    expect(sorted(m.all)).toEqual(sorted(r.list.flatMap(p => p.rels)))
  })

  it('draws the open problem’s preview: its uses lose the strong mark, what is left at its level keeps the faint one', () => {
    const w = whatIf(t, r, k)
    const m = problemMarks(r, listed, k, { k, w })!
    expect(m.open.size).toBe(0)
    for (const rel of w.removed) expect(m.all.has(rel)).toBe(false)
    expect(m.all.size).toBeGreaterThan(0)
    expect(sorted(m.all)).toEqual(sorted(w.report.list.flatMap(p => p.rels)))
  })

  it('ignores a preview of a problem that is not the open one', () => {
    const other = r.list.findIndex((_, j) => j !== k)
    expect(other).toBeGreaterThanOrEqual(0)
    expect(problemMarks(r, listed, other, { k, w: whatIf(t, r, k) })).toEqual(problemMarks(r, listed, other, null))
  })
})

describe('how a cycle counts its uses: flagged, counted, left out', () => {
  // The shell's entry file wires the controls three times; one other shell file uses them once, and
  // the controls use the shell three times. Judged, the shell → controls way carries one use.
  const els = [part('app'), part('app.shell', 'App shell'), file('app.shell.main', 'main'), file('app.shell.places', 'places'), file('app.shell.api', 'api'),
    part('app.ctl', 'Controls'), file('app.ctl.install', 'install'), file('app.ctl.logic', 'logic')]
  const rels = [...uses('app.shell.main', 'app.ctl.install'), ...uses('app.shell.main', 'app.ctl.logic', 2), ...uses('app.shell.places', 'app.ctl.logic'), ...uses('app.ctl.install', 'app.shell.api', 3)]
  const t = build(els, rels)
  const r = findProblems(t)
  const p = r.list[0]
  const across = Array.from({ length: t.relKind.length }, (_, k) => k)
  const id = (s: string) => t.byId.get(s)!
  const from = (k: number) => t.els[t.rels[k * 2]].title

  it('flags the one judged use, though the map holds four that way', () => {
    expect(titles(t, r)).toEqual(['cycle:App shell → Controls'])
    expect(p.rels.map(from)).toEqual(['places'])
    expect(entryFiles(t, across)).toEqual(['main.ts'])
  })

  it('says each relation’s part: the flagged use, the way back counted, the entry file’s wiring left out', () => {
    const c = strandCounts(t, p, across)
    const by = (role: string) => across.filter(k => c.get(k)!.role === role).map(from)
    expect(by('flagged')).toEqual(['places'])
    expect(by('counted')).toEqual(['install', 'install', 'install'])
    expect(by('excluded')).toEqual(['main', 'main', 'main'])
    expect(c.get(across.find(k => from(k) === 'main')!)!.why).toBe('Not counted: main.ts is an entry file')
    expect(c.get(across.find(k => from(k) === 'install')!)!.why).toBe('Counted: the way back')
    expect(c.get(p.rels[0])!.why).toBe('Flagged: the use to cut')
  })

  it('counts each way: all, left out, counted, and after the preview, the flagged way first', () => {
    const [fwd, back] = wayCounts(t, p, across, whatIf(t, r, 0).removed)
    expect([fwd.from, fwd.to]).toEqual([id('app.shell'), id('app.ctl')])
    expect(fwd).toMatchObject({ all: 4, entry: 3, other: 0, counted: 1, after: 0 })
    expect(back).toMatchObject({ all: 3, entry: 0, other: 0, counted: 3, after: 3 })
    // Before any preview nothing is removed: after is what is counted.
    expect(wayCounts(t, p, across, [])[0]).toMatchObject({ counted: 1, after: 1 })
  })

  it('counts nothing for no relations', () => {
    const [fwd, back] = wayCounts(t, p, [], [])
    for (const w of [fwd, back]) expect([w.all, w.entry, w.other, w.counted, w.after]).toEqual([0, 0, 0, 0, 0])
    expect(strandCounts(t, p, []).size).toBe(0)
    expect(entryFiles(t, [])).toEqual([])
  })

  it('leaves out every relation when all are an entry file’s or at runtime: none counted', () => {
    const t2 = build([...els, file('app.shell.Program', 'Program')], [...uses('app.shell.main', 'app.ctl.logic', 2), ...uses('app.shell.Program', 'app.ctl.logic'), ...uses('app.ctl.install', 'app.shell.api', 1, 'runtime')])
    const all = Array.from({ length: t2.relKind.length }, (_, k) => k)
    const q = { ...p, a: t2.byId.get('app.shell')!, b: t2.byId.get('app.ctl')!, rels: [] }
    expect([...strandCounts(t2, q, all).values()].map(c => c.role)).toEqual(['excluded', 'excluded', 'excluded', 'excluded'])
    expect(uncounted(t2, all[3])).toBe('a call at runtime')
    expect(findProblems(t2).list).toEqual([])
    const [fwd, back] = wayCounts(t2, q, all, [])
    expect(fwd).toMatchObject({ all: 3, entry: 3, other: 0, counted: 0, after: 0 })
    expect(back).toMatchObject({ all: 1, entry: 0, other: 1, counted: 0, after: 0 })
    expect(entryFiles(t2, all)).toEqual(['Program.ts', 'main.ts'])
  })

  it('flags both ways of a tangle, and a coupling flags none', () => {
    const tangle = build(pair(), [...uses('app.a.x', 'app.b.y', 3), ...uses('app.b.y', 'app.a.x', 2)])
    const q = findProblems(tangle).list[0]
    const all = Array.from({ length: tangle.relKind.length }, (_, k) => k)
    expect(new Set([...strandCounts(tangle, q, all).values()].map(c => c.why))).toEqual(new Set(['Flagged: one way of the tangle']))
    const heavy = build(pair(), uses('app.a.x', 'app.b.y', COUPLING_MIN))
    const c = findProblems(heavy).list[0]
    expect(new Set([...strandCounts(heavy, c, c.rels).values()].map(x => x.role))).toEqual(new Set(['counted']))
  })
})
