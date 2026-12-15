import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from './model'
import { chosenOf, citeFromWords, citeWords, declLine, endOf, matchNames, nameList, provenanceOf, provenanceWords, resolveUse, strands, telling } from './wire'

const el = (id: string, parent: string | null, extra = {}) => ({ id, parent, title: id.split('.').pop()!, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle', ...extra })
const model: ModelJson = {
  name: 'm',
  elements: [
    el('web', null), el('web.code', 'web', { metadata: { path: 'web/code.ts' } }), el('web.main', 'web', { metadata: { path: 'web/main.ts' } }),
    el('api', null), el('api.store', 'api', { metadata: { path: 'api/store.mjs' } }), el('api.types', 'api', { metadata: { path: 'api/types.ts' } }),
  ],
  relations: [
    // The call and the route that answers it; the route is in a file the map shows nowhere.
    { source: 'web.code', target: 'api.store', title: 'reads source (/source)', kind: 'runtime', via: 'HTTP', evidence: [{ at: 'web/code.ts:230', line: 230, code: 'fetch(`/source`)' }, { at: 'server/config.ts:107', line: 107, code: "use('/source')" }] },
    // Both ends cited, the far end's line in its own card, listed first.
    { source: 'api.store', target: 'web.main', title: 'keeps models', kind: 'runtime', via: 'HTTP', seen: 3, seenOf: 'requests', evidence: [{ at: 'web/main.ts:61', line: 61, code: 'fetch(models)' }, { at: 'api/store.mjs:39', line: 39, code: 'writeAtomic(…)' }] },
    // Its title lists the first few names; `names` holds them all.
    { source: 'web.main', target: 'api.types', title: 'Model, Ünïcode, Kind +1', kind: 'code', names: ['Model', 'Ünïcode', 'Kind', 'helper'], lines: [3, 40] },
  ],
}
const tree = new Tree(model)
const id = (s: string) => tree.byId.get(s)!
const all = Array.from({ length: tree.rels.length / 2 }, (_, k) => k)

describe('strands', () => {
  const list = strands(tree, id('web'), id('api'), all)

  it('lists runtime calls before uses in code, each oriented along the arrow', () => {
    expect(list.map(x => x.kind)).toEqual(['runtime', 'runtime', 'code'])
    const keeps = list.find(x => x.title === 'keeps models')!
    expect(keeps.dir).toBe(-1)
    expect(list.find(x => x.title === 'Model, Ünïcode, Kind +1')!.dir).toBe(1)
  })

  it('splits cited lines by the end they are in, whatever order the evidence lists them', () => {
    const keeps = list.find(x => x.title === 'keeps models')!
    expect(keeps.near.map(c => `${c.path}:${c.line}`)).toEqual(['api/store.mjs:39'])
    expect(keeps.far.map(c => `${c.path}:${c.line}`)).toEqual(['web/main.ts:61'])
  })

  it('gives a line in a file the map shows nowhere to the far end while it cites nothing else', () => {
    const reads = list.find(x => x.via === 'HTTP' && x.title.startsWith('reads'))!
    expect(reads.near.map(c => c.line)).toEqual([230])
    expect(reads.far.map(c => `${c.path}:${c.line}`)).toEqual(['server/config.ts:107'])
  })

  it('keeps a use’s own lines on its near end and every name it imports, past those its title lists', () => {
    const use = list.find(x => x.kind === 'code')!
    expect(use.near.map(c => c.line)).toEqual([3, 40])
    expect(use.far).toEqual([])
    expect(use.names).toEqual(['Model', 'Ünïcode', 'Kind', 'helper'])
  })

  it('carries nothing for an arrow with no relations', () => {
    expect(strands(tree, id('web'), id('api'), [])).toEqual([])
  })
})

describe('provenanceOf', () => {
  const k = (title: string) => all.find(j => tree.relTitles[j] === title)!
  it('says who made a link, that its lines are cited, and what the tests showed', () => {
    expect(provenanceOf(tree, k('keeps models')).map(p => p.key)).toEqual(['mapped', 'cited', 'observed'])
    expect(provenanceOf(tree, k('reads source (/source)')).map(p => p.key)).toEqual(['mapped', 'cited', 'outside'])
    expect(provenanceOf(tree, k('Model, Ünïcode, Kind +1')).map(p => p.key)).toEqual(['scanned', 'cited'])
  })
  it('counts the cited lines', () => {
    expect(provenanceWords(provenanceOf(tree, k('Model, Ünïcode, Kind +1')).find(p => p.key === 'cited')!).label).toBe('Cited · 2 lines')
  })
  it('says a link written by hand in a sample is hand-written, never scanned, and cites nothing', () => {
    const hand = new Tree({ name: 'bank', elements: [el('customer', null), el('bank', null), el('bank.atm', 'bank')], relations: [{ source: 'customer', target: 'bank.atm', title: 'Withdraws cash using' }] })
    expect(provenanceOf(hand, 0)).toEqual([{ key: 'authored' }])
    expect(provenanceWords({ key: 'authored' }).label).toBe('Hand-written')
  })
  it('says a link with no file in a published map is the mapping agent’s', () => {
    const map = new Tree({ name: 'm', published: { at: '2026-12-13T00:00:00Z' }, elements: [el('staff', null), el('app', null)], relations: [{ source: 'staff', target: 'app', title: 'uses the site' }] })
    expect(provenanceOf(map, 0)).toEqual([{ key: 'mapped' }])
  })
})

describe('endOf', () => {
  const ends = (t: Tree, list = strands(t, 1, 2, [0])) => list.map(x => [endOf(t, x, 'near'), endOf(t, x, 'far')])
  it('shows a hand-written link’s own two endpoints, the one inside a card included, not the cards that hold them', () => {
    const hand = new Tree({ name: 'bank', elements: [el('customer', null), el('bank', null), el('bank.atm', 'bank'), el('bank.web', 'bank')], relations: [{ source: 'customer', target: 'bank.atm', title: 'Withdraws cash using' }, { source: 'customer', target: 'bank.web', title: 'Visits the website' }] })
    const [atm, web] = strands(hand, hand.byId.get('customer')!, hand.byId.get('bank')!, [0, 1]).sort((a, b) => a.k - b.k)
    expect(endOf(hand, atm, 'near')).toEqual({ show: 'endpoint', el: hand.byId.get('customer') })
    expect(endOf(hand, atm, 'far')).toEqual({ show: 'endpoint', el: hand.byId.get('bank.atm') })
    expect(endOf(hand, web, 'far')).toEqual({ show: 'endpoint', el: hand.byId.get('bank.web') })
  })
  it('says a trace-only link was observed in tests and that the map has no source location for it, on both ends', () => {
    const t = new Tree({ name: 'm', published: { at: 'x', traced: { at: 'x', command: 'npm test', exit: 0, seen: 1, total: 1 } }, elements: [el('step', null, { metadata: { path: 'Ctl.java' } }), el('db', null)], relations: [{ source: 'step', target: 'db', title: 'reads note', kind: 'runtime', seen: 202, seenOf: 'requests', tables: 'reads note', origin: 'trace' }] })
    const [near, far] = ends(t)[0]
    expect(near).toEqual({ show: 'file', path: 'Ctl.java', why: expect.stringMatching(/observed .*no source location/) })
    expect(far).toEqual({ show: 'nothing', why: 'Tests observed this request\'s store activity (reads note, in 202 requests). The map has no source location for the call.' })
    expect(JSON.stringify([near, far])).not.toMatch(/other end’s line/)
  })
  it('says the other end’s line makes a runtime link only when the other end cites one', () => {
    const t = new Tree({ name: 'm', published: { at: 'x' }, elements: [el('web', null, { metadata: { path: 'web.ts' } }), el('api', null)], relations: [{ source: 'web', target: 'api', title: 'calls', kind: 'runtime', evidence: [{ at: 'web.ts:4', line: 4, code: 'fetch()' }] }] })
    expect(ends(t)[0][1]).toEqual({ show: 'nothing', why: expect.stringMatching(/other end’s line makes it/) })
  })
  it('looks up a scanned use’s far end where its file declares the names, and shows its own cited line', () => {
    const use = strands(tree, id('web'), id('api'), all).find(x => x.kind === 'code')!
    expect(endOf(tree, use, 'near')).toEqual({ show: 'line', cite: { path: 'web/main.ts', line: 3 } })
    expect(endOf(tree, use, 'near', 1)).toEqual({ show: 'line', cite: { path: 'web/main.ts', line: 40 } })
    expect(endOf(tree, use, 'far')).toEqual({ show: 'declaration', path: 'api/types.ts', names: ['Model', 'Ünïcode', 'Kind', 'helper'] })
  })
  it('offers the file of an end with no cited line, and nothing where the end has no file', () => {
    const t = new Tree({ name: 'm', published: { at: 'x' }, elements: [el('web', null, { metadata: { path: 'web.ts' } }), el('db', null)], relations: [{ source: 'web', target: 'db', title: 'stores', kind: 'runtime', evidence: [] }] })
    const [near, far] = ends(t)[0]
    expect(near).toEqual({ show: 'file', path: 'web.ts', why: 'The map names this link without citing a line on either end.' })
    expect(far).toEqual({ show: 'nothing', why: 'The map names this link without citing a line on either end.' })
  })
})

describe('resolveUse', () => {
  const names = ['changeItems', 'ghostPairs', 'sinceText', 'ChangeItem']
  it('reaches the one name a caller line uses, telling names apart by case and by length', () => {
    expect(resolveUse('function row(c: ChangeItem) {', names)).toEqual({ to: 'name', name: 'ChangeItem' })
    expect(resolveUse('  const items = changeItems(tree)', names)).toEqual({ to: 'name', name: 'changeItems' })
    expect(resolveUse('  pairs = ghostPairs(a, b)', names)).toEqual({ to: 'name', name: 'ghostPairs' })
  })
  it('establishes nothing for a line that uses several of the names, and offers those', () => {
    expect(resolveUse("import { ChangeItem, changeItems, ghostPairs } from './changes'", names)).toEqual({ to: 'unknown', why: 'several', names: ['changeItems', 'ghostPairs', 'ChangeItem'] })
  })
  it('establishes nothing for a line that uses none of them, nor for a longer name that starts with one, and offers them all', () => {
    expect(resolveUse('const changeItemsCount = 0', names)).toEqual({ to: 'unknown', why: 'none', names })
    expect(resolveUse('', names)).toEqual({ to: 'unknown', why: 'none', names })
  })
  it('establishes nothing for a line it could not read, unless the use imports one name only', () => {
    expect(resolveUse(null, names)).toEqual({ to: 'unknown', why: 'unread', names })
    expect(resolveUse(null, ['View'])).toEqual({ to: 'name', name: 'View' })
  })
  it('offers nothing to choose for a use that names nothing', () => {
    expect(resolveUse('x()', [])).toEqual({ to: 'unknown', why: 'none', names: [] })
  })
  it('reads non-ASCII names and $ as part of a name', () => {
    expect(resolveUse('let a = Ünïcodeß + Ünïcode', ['Ünïcode', 'Model'])).toEqual({ to: 'name', name: 'Ünïcode' })
    expect(resolveUse('read($state)', ['$state', 'state'])).toEqual({ to: 'name', name: '$state' })
  })
})

describe('declLine', () => {
  const src = ['// Model is used below', 'import { x } from "y"', '', 'export interface Model {', '  a: number', '}', 'export async function load() {}', 'const helper = 1', 'export { helper as Helper }', 'func (r *Repo) Save() {}', 'def run():'].join('\n')
  it('finds the line that declares a name, not one that mentions it', () => {
    expect(declLine(src, 'Model')).toBe(4)
    expect(declLine(src, 'load')).toBe(7)
    expect(declLine(src, 'helper')).toBe(8)
  })
  it('finds re-exports, Go methods and Python defs', () => {
    expect(declLine(src, 'Helper')).toBe(9)
    expect(declLine(src, 'Save')).toBe(10)
    expect(declLine(src, 'run')).toBe(11)
  })
  it('says 0 for a name it does not declare, and for empty source', () => {
    expect(declLine(src, 'Missing')).toBe(0)
    expect(declLine('', 'Model')).toBe(0)
  })
  it('finds non-ASCII names, and not a longer name that starts with one', () => {
    expect(declLine(['const Ünïcodeß = 1', 'const Ünïcode = 2'].join('\n'), 'Ünïcode')).toBe(2)
  })
  it('treats $ in a name as itself', () => {
    expect(declLine('export const $state = 1', '$state')).toBe(1)
  })
  it('reads CRLF sources', () => {
    expect(declLine('a\r\nclass Big {}\r\n', 'Big')).toBe(2)
  })
})

describe('the citation in the address', () => {
  const P = (near: number, far: number, name: string | null = null) => ({ near, far, name })
  it('says nothing for the first of each side and no name, and counts from 1 as the panes do', () => {
    expect(citeWords(P(0, 0))).toBeNull()
    expect(citeWords(P(4, 0))).toBe('5~1')
    expect(citeWords(P(0, 11))).toBe('1~12')
  })
  it('adds the chosen name, on the first citations too', () => {
    expect(citeWords(P(0, 0, 'ChangeItem'))).toBe('1~1~ChangeItem')
    expect(citeWords(P(6, 0, 'clientParts'))).toBe('7~1~clientParts')
  })
  it('reads back what it wrote, multi-digit, $ and non-ASCII names included', () => {
    for (const p of [P(4, 0), P(0, 11), P(120, 9), P(0, 0, 'ChangeItem'), P(12, 3, '$state'), P(1, 0, 'größe'), P(0, 0, '名前')]) expect(citeFromWords(citeWords(p))).toEqual(p)
  })
  it('reads anything else as the first of each, and no name', () => {
    for (const w of [null, '', '0~0', '-3~2', 'x~y', '5', 'é~2', '9999999~1', '1~1~', '1~1~a b', '1~1~a.b', '1~1~<x>']) {
      const p = citeFromWords(w)
      expect(p.near >= 0 && p.far >= 0).toBe(true)
      expect(p.name).toBeNull()
    }
    expect(citeFromWords(null)).toEqual(P(0, 0))
    expect(citeFromWords('0~0')).toEqual(P(0, 0))
    expect(citeFromWords('-3~2')).toEqual(P(0, 1))
    expect(citeFromWords('é~2')).toEqual(P(0, 1))
    expect(citeFromWords('5')).toEqual(P(4, 0))
    expect(citeFromWords('x~y~Mark')).toEqual(P(0, 0, 'Mark'))
    expect(citeFromWords(`1~1~${'a'.repeat(121)}`).name).toBeNull()
  })
})

describe('a chosen name, against what the caller line leaves open', () => {
  const open = resolveUse("import { ChangeItem, changeItems, sinceText, ghostPairs } from '../changes'", ['ChangeItem', 'changeItems', 'sinceText', 'ghostPairs'])
  it('keeps a choice that is one of the names left open', () => {
    expect(chosenOf(open, 'ChangeItem')).toBe('ChangeItem')
    expect(chosenOf(resolveUse(null, ['a', 'b']), 'b')).toBe('b')
    expect(chosenOf(resolveUse('nothing here', ['a', 'b']), 'a')).toBe('a')
  })
  it('drops a choice the line no longer offers, one of another case, or none at all', () => {
    expect(chosenOf(open, 'Gone')).toBeNull()
    expect(chosenOf(open, 'changeitem')).toBeNull()
    expect(chosenOf(open, null)).toBeNull()
    expect(chosenOf(open, '')).toBeNull()
  })
  it('drops a choice where the line establishes its name itself', () => {
    expect(chosenOf(resolveUse('const xs: ChangeItem[] = []', ['ChangeItem', 'changeItems']), 'changeItems')).toBeNull()
    expect(chosenOf(resolveUse('anything', ['only']), 'only')).toBeNull()
  })
  it('keeps only one of the several a line uses', () => {
    const several = resolveUse('a(b)', ['a', 'b', 'c'])
    expect(chosenOf(several, 'b')).toBe('b')
    expect(chosenOf(several, 'c')).toBeNull()
  })
})

describe('a far end’s names to choose from', () => {
  const names = ['clientParts', 'endpointOf', 'featureFacts', 'groupApi', 'Api', 'ApiFilter', 'Mark', 'Marks', 'wordRe']
  it('leaves every name, in order, for an empty or blank filter', () => {
    expect(matchNames(names, '')).toEqual(names)
    expect(matchNames(names, '   ')).toEqual(names)
    expect(matchNames([], 'x')).toEqual([])
  })
  it('leaves the names that hold what is typed, case aside, those starting with it first', () => {
    expect(matchNames(names, 'api')).toEqual(['Api', 'ApiFilter', 'groupApi'])
    expect(matchNames(names, 'MARK')).toEqual(['Mark', 'Marks'])
    expect(matchNames(names, ' of ')).toEqual(['endpointOf'])
    expect(matchNames(names, 'zzz')).toEqual([])
  })
  it('matches names in any script and with $', () => {
    expect(matchNames(['größe', 'Größer', '$state', 'state'], 'grö')).toEqual(['größe', 'Größer'])
    expect(matchNames(['$state', 'state'], '$')).toEqual(['$state'])
  })
  it('says a few names each, and how many of many', () => {
    expect(nameList([])).toBe('')
    expect(nameList(['a', 'b', 'c', 'd'])).toBe('a, b, c, d')
    expect(nameList(names)).toBe('9 of the names it imports')
    expect(nameList(Array.from({ length: 18 }, (_, j) => `n${j}`))).toBe('18 of the names it imports')
  })
})

describe('a wire followed from a problem', () => {
  const k = (title: string) => all.find(j => tree.relTitles[j] === title)!
  it('leads with the flagged call, then those counted, then those left out, each saying so', () => {
    const counts = new Map([
      [k('reads source (/source)'), { role: 'excluded' as const, why: 'Not counted: a call at runtime' }],
      [k('keeps models'), { role: 'counted' as const, why: 'Counted: the way back' }],
      [k('Model, Ünïcode, Kind +1'), { role: 'flagged' as const, why: 'Flagged: the use to cut' }],
    ])
    const list = strands(tree, id('web'), id('api'), all, counts)
    expect(list.map(x => x.count?.role)).toEqual(['flagged', 'counted', 'excluded'])
    expect(list[0].title).toBe('Model, Ünïcode, Kind +1')
    // Without a problem the order is the wire's own, and nothing is marked.
    expect(strands(tree, id('web'), id('api'), all).map(x => [x.kind, x.count])).toEqual([['runtime', null], ['runtime', null], ['code', null]])
  })
})

describe('telling: the cited line that makes a use real', () => {
  const src = [
    "import { same, type RankPlace, type View } from './controls/logic'",
    'export interface Words { rank?: RankPlace | null }',
    'interface Entry extends View { k: number }',
    '    if (this.fresh && same(this.fresh, from)) return',
  ].join('\r\n')
  const cites = (...lines: number[]) => lines.map(line => ({ path: 'src/places.ts', line }))
  const names = ['same', 'RankPlace', 'View']

  it('passes over lines naming types only, and the import itself, for the value it calls', () => {
    expect(telling(src, cites(2, 3, 4, 1), names)).toBe(2)
    expect(telling(src, cites(1, 2, 4), names)).toBe(2)
  })

  it('keeps the first line when no import is marked type-only, or no line uses a value', () => {
    expect(telling(src.replace(/type /g, ''), cites(2, 3, 4), names)).toBe(0)
    expect(telling(src, cites(2, 3), names)).toBe(0)
    expect(telling(src, [], names)).toBe(0)
    expect(telling('', cites(5), names)).toBe(0)
  })

  it('reads names in any script, and a line past the end of the file is passed over', () => {
    const u = "import { Ünïcode, type Kïnd } from './k'\nlet a: Kïnd\nÜnïcode()"
    expect(telling(u, cites(99, 2, 3), ['Ünïcode', 'Kïnd'])).toBe(2)
  })
})
