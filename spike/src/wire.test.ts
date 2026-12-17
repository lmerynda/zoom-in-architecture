import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from './model'
import { relWord } from './model'
import { chosenOf, citeFromWords, citeKey, citeWords, declLine, endOf, endWord, findCite, findStrand, goneNote, lineMark, matchNames, nameList, provenanceOf, provenanceWords, publishedRows, readsName, resolveUse, returnStrand, strands, strandsWord, strandWords, telling, travel, unitNamed, unitWords, type CiteKey } from './wire'

const el = (id: string, parent: string | null, extra = {}) => ({ id, parent, title: id.split('.').pop()!, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle', ...extra })
const model: ModelJson = {
  name: 'm',
  elements: [
    el('web', null), el('web.code', 'web', { metadata: { path: 'web/code.ts' } }), el('web.main', 'web', { metadata: { path: 'web/main.ts' } }),
    el('api', null), el('api.store', 'api', { metadata: { path: 'api/store.mjs' } }), el('api.types', 'api', { metadata: { path: 'api/types.ts' } }),
  ],
  relations: [
    // The call and the route that answers it; the route is in a file the map shows nowhere.
    { source: 'web.code', target: 'api.store', title: 'reads source (/source)', kind: 'runtime', via: 'HTTP', evidence: [{ at: 'web/code.ts:230', line: 230, code: 'fetch(`/source`)' }, { at: 'server/config.ts:107', line: 107, code: "server.middlewares.use('/source', (req, res) => {" }] },
    // A hand-off: the store writes the models the page fetches later, both ends cited, more lines than the call.
    { source: 'api.store', target: 'web.main', title: 'keeps models', kind: 'runtime', via: 'HTTP', through: 'models/*.json', seen: 3, seenOf: 'requests', evidence: [{ at: 'web/main.ts:61', line: 61, code: 'fetch(models)' }, { at: 'api/store.mjs:39', line: 39, code: 'writeAtomic(…)' }, { at: 'api/store.mjs:52', line: 52, code: 'writeAtomic(index)' }] },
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
    expect(keeps.near.map(c => `${c.path}:${c.line}`)).toEqual(['api/store.mjs:39', 'api/store.mjs:52'])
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

  it('marks the lines the scan could not settle, and only those', () => {
    const t = new Tree({ ...model, relations: [{ source: 'web.main', target: 'api.types', title: 'match', kind: 'code', names: ['match'], lines: [4, 7, 1], unsure: [4] }] })
    const [use] = strands(t, t.byId.get('web')!, t.byId.get('api')!, [0])
    expect(use.near).toEqual([{ path: 'web/main.ts', line: 4, unsure: true }, { path: 'web/main.ts', line: 7 }, { path: 'web/main.ts', line: 1 }])
  })
})

describe('a hand-off is not a call', () => {
  const list = strands(tree, id('web'), id('api'), all)
  const call = list.find(x => x.title.startsWith('reads'))!, keeps = list.find(x => x.title === 'keeps models')!

  it('lists the call and what answers it before a hand-off cited on more lines', () => {
    expect(list.map(x => x.title)).toEqual(['reads source (/source)', 'keeps models', 'Model, Ünïcode, Kind +1'])
    expect(keeps.near.length + keeps.far.length).toBeGreaterThan(call.near.length + call.far.length)
  })

  it('says a hand-off’s ends as a writer and a reader, a call’s as a caller and what it reaches', () => {
    expect(keeps.through).toBe('models/*.json')
    expect([endWord(keeps, 'near'), endWord(keeps, 'far')]).toEqual(['Writes', 'Reads'])
    expect([endWord(call, 'near'), endWord(call, 'far')]).toEqual(['Calls from', 'Reaches'])
    expect(call.through).toBe('')
  })

  it('travels as what it passes on, then how it is read; a call as its transport', () => {
    expect(travel(keeps)).toBe('models/*.json, read over HTTP')
    expect(travel({ ...keeps, via: '' })).toBe('models/*.json')
    expect(travel(call)).toBe('HTTP')
    expect(travel({ ...call, via: '' })).toBe('call at runtime')
  })

  it('is named in a word apart from a call at runtime', () => {
    expect(relWord(tree, keeps.k)).toBe('written, then read')
    expect(relWord(tree, call.k)).toBe('call at runtime')
  })

  it('is no hand-off on a use in code, whatever the model says', () => {
    const t = new Tree({ ...model, relations: [{ source: 'web.main', target: 'api.types', title: 'Model', kind: 'code', through: 'x.json', names: ['Model'] }] })
    expect(t.relThrough).toEqual([''])
  })
})

describe('strandsWord', () => {
  const list = strands(tree, id('web'), id('api'), all)
  const call = list.find(x => x.title.startsWith('reads'))!, keeps = list.find(x => x.title === 'keeps models')!, use = list.find(x => x.kind === 'code')!

  it('counts an arrow’s strands by what each is: calls, hand-offs, uses in code, in that order', () => {
    expect(strandsWord(list)).toBe('1 call, 1 hand-off and 1 use in code')
    expect(strandsWord([keeps, call])).toBe('1 call and 1 hand-off')
    expect(strandsWord([use, keeps, keeps])).toBe('2 hand-offs and 1 use in code')
  })

  it('says one kind alone, plural past one, multi-digit counts whole; and nothing as no strands', () => {
    expect(strandsWord([call])).toBe('1 call')
    expect(strandsWord(Array(12).fill(call))).toBe('12 calls')
    expect(strandsWord(Array(10).fill(use))).toBe('10 uses in code')
    expect(strandsWord([])).toBe('no strands')
  })
})

describe('publishedRows', () => {
  it('numbers each published line from the cited one, the first marked', () => {
    expect(publishedRows({ path: 'vite.config.ts', line: 107, code: "use('/source', (req, res) => {\n  const url = new URL(req.url)\n  res.end(text)" })).toEqual([
      { n: 107, text: "use('/source', (req, res) => {", at: true }, { n: 108, text: '  const url = new URL(req.url)', at: false }, { n: 109, text: '  res.end(text)', at: false },
    ])
  })

  it('leaves the cut-off note unnumbered, past line 9 into two digits', () => {
    expect(publishedRows({ path: 'a.ts', line: 9, code: 'a\nb\n… 4 more lines' })).toEqual([{ n: 9, text: 'a', at: true }, { n: 10, text: 'b', at: false }, { n: 0, text: '… 4 more lines', at: false }])
  })

  it('shows one line, even an empty or unread one, as the cited line', () => {
    expect(publishedRows({ path: 'a.ts', line: 1, code: 'ünï' })).toEqual([{ n: 1, text: 'ünï', at: true }])
    expect(publishedRows({ path: 'a.ts', line: 3, code: '' })).toEqual([{ n: 3, text: '', at: true }])
    expect(publishedRows({ path: 'a.ts', line: 3 })).toEqual([{ n: 3, text: '', at: true }])
    // A line that only reads like the note, as the first line, is code.
    expect(publishedRows({ path: 'a.ts', line: 3, code: '… 4 more lines' })).toEqual([{ n: 3, text: '… 4 more lines', at: true }])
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
    expect(resolveUse('function row(c: ChangeItem) {', names, 'a.ts')).toEqual({ to: 'name', name: 'ChangeItem' })
    expect(resolveUse('  const items = changeItems(tree)', names, 'a.ts')).toEqual({ to: 'name', name: 'changeItems' })
    expect(resolveUse('  pairs = ghostPairs(a, b)', names, 'a.ts')).toEqual({ to: 'name', name: 'ghostPairs' })
  })
  it('establishes nothing for a line that uses several of the names, and offers those', () => {
    expect(resolveUse("import { ChangeItem, changeItems, ghostPairs } from './changes'", names, 'a.ts')).toEqual({ to: 'unknown', why: 'several', names: ['changeItems', 'ghostPairs', 'ChangeItem'] })
  })
  it('establishes nothing for a line that uses none of them, nor for a longer name that starts with one, and offers them all', () => {
    expect(resolveUse('const changeItemsCount = 0', names, 'a.ts')).toEqual({ to: 'unknown', why: 'none', names })
    expect(resolveUse('', names, 'a.ts')).toEqual({ to: 'unknown', why: 'none', names })
  })
  it('establishes nothing for a line it could not read, unless the use imports one name only', () => {
    expect(resolveUse(null, names, 'a.ts')).toEqual({ to: 'unknown', why: 'unread', names })
    expect(resolveUse(null, ['View'], 'a.ts')).toEqual({ to: 'name', name: 'View' })
  })
  it('establishes nothing for a line the scan could not settle, offering the names it reads there', () => {
    expect(resolveUse('    return match(1)', ['match'], 'web/ui.js', true)).toEqual({ to: 'unknown', why: 'unsure', names: ['match'] })
    expect(resolveUse('  x = match(fuzzy)', names.concat('match', 'fuzzy'), 'a.ts', true)).toEqual({ to: 'unknown', why: 'unsure', names: ['match', 'fuzzy'] })
    expect(resolveUse(null, ['View'], 'a.ts', true)).toEqual({ to: 'unknown', why: 'unsure', names: ['View'] })
    expect(resolveUse('', ['View'], 'a.ts', true)).toEqual({ to: 'unknown', why: 'unsure', names: ['View'] })
  })
  it('offers nothing to choose for a use that names nothing', () => {
    expect(resolveUse('x()', [], 'a.ts')).toEqual({ to: 'unknown', why: 'none', names: [] })
  })
  it('reads non-ASCII names and $ as part of a name', () => {
    expect(resolveUse('let a = Ünïcodeß + Ünïcode', ['Ünïcode', 'Model'], 'a.ts')).toEqual({ to: 'name', name: 'Ünïcode' })
    expect(resolveUse('read($state)', ['$state', 'state'], 'a.ts')).toEqual({ to: 'name', name: '$state' })
  })
  // The false citation the fifth review found: ui.ts's String.prototype.match tied to logic.ts's match.
  it('establishes no name from a line that only calls a string’s own match, even where the use imports one name', () => {
    const line = '    const number = e.metadata?.step ?? e.title.match(/^(\\d+) · /)?.[1]'
    expect(resolveUse(line, ['fuzzy', 'match', 'searchMap'], 'spike/src/controls/ui.ts')).toEqual({ to: 'unknown', why: 'none', names: ['fuzzy', 'match', 'searchMap'] })
    expect(resolveUse(line, ['match'], 'spike/src/controls/ui.ts')).toEqual({ to: 'unknown', why: 'none', names: ['match'] })
    expect(resolveUse('    const s = Math.max(match(q, ep.title), match(q, ep.route))', ['fuzzy', 'match', 'searchMap'], 'ui.ts')).toEqual({ to: 'name', name: 'match' })
  })
  it('reads no name that is a member, a key, a target, or in a string or comment; reads a spread, a shorthand and a bare call', () => {
    const no = ['x.match(y)', 'x?.match(y)', 'x\n.match', '{ match: 1 }', 'a, match: 1', 'match: 1,', 'match?: Ref', 'match = 1', 'match => 1', "'match'", '"use match here"', '`match`', 'f() // match', '/* match */ f()', 'matchéd()', 'ématch()']
    for (const line of no) expect(readsName(line, 'match', 'a.ts'), line).toBe(false)
    const yes = ['match(q, w)', 'match(q)?.x', '[...match]', '{ match }', 'c ? match : b', 'a = match', '`${match(q)} found`', "f('x', match)", 'return match', 'x: Match', 'match == 1']
    for (const line of yes) expect(readsName(line, line.includes('Match') ? 'Match' : 'match', 'a.ts'), line).toBe(true)
  })
  it('reads Python the same way, and any other language’s whole word as a use (Go’s store.Open, a C# type)', () => {
    expect(readsName('m = re.match(p, s)', 'match', 'a.py')).toBe(false)
    expect(readsName('f(match=1)  # match', 'match', 'a.py')).toBe(false)
    expect(readsName('return match(p, s)', 'match', 'a.py')).toBe(true)
    expect(readsName('store.Open(path)', 'Open', 'a.go')).toBe(true)
    expect(readsName('var c = new Shop.Cart();', 'Cart', 'A.cs')).toBe(true)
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
  const K = (line: number, mark: string | null = null): CiteKey => ({ line, mark })
  const P = (near: CiteKey | null, far: CiteKey | null, name: string | null = null) => ({ near, far, name })
  it('names each side by its line and what it says, - for a side that names none, and nothing for nothing', () => {
    expect(citeWords(P(null, null))).toBeNull()
    expect(citeWords(P(K(118, 'k3f9'), null))).toBe('118.k3f9~-')
    expect(citeWords(P(null, K(7, '0a0z')))).toBe('-~7.0a0z')
    expect(citeWords(P(K(5), K(1, 'abcd')))).toBe('5~1.abcd')
  })
  it('adds the chosen name, on a call whose lines name nothing too', () => {
    expect(citeWords(P(null, null, 'ChangeItem'))).toBe('-~-~ChangeItem')
    expect(citeWords(P(K(12, 'x7k2'), null, 'clientParts'))).toBe('12.x7k2~-~clientParts')
  })
  it('reads back what it wrote, multi-digit lines, $ and non-ASCII names included', () => {
    for (const p of [P(K(1, 'aaaa'), null), P(null, K(9999999, 'zzzz')), P(K(120), K(9)), P(null, null, 'ChangeItem'), P(K(12, '0000'), K(3), '$state'), P(K(1, 'q1w2'), null, 'größe'), P(null, null, '名前')]) expect(citeFromWords(citeWords(p))).toEqual(p)
  })
  it('reads a side it cannot read as naming no line, and a name it cannot read as no name', () => {
    for (const w of [null, '', '-~-', '0~0', '-3~2.abcd', 'x~y', 'é~2', '10000000~1', '1.ABCD~1', '1.abc~1', '1.abcde~1', '1~1~', '1~1~a b', '1~1~a.b', '1~1~<x>']) {
      const p = citeFromWords(w)
      expect(p.name).toBeNull()
      for (const k of [p.near, p.far]) if (k) expect(k.line).toBeGreaterThanOrEqual(1)
    }
    expect(citeFromWords(null)).toEqual(P(null, null))
    expect(citeFromWords('0~0')).toEqual(P(null, null))
    expect(citeFromWords('-3~2.abcd')).toEqual(P(null, K(2, 'abcd')))
    expect(citeFromWords('1.ABCD~1')).toEqual(P(null, K(1)))
    expect(citeFromWords('10000000~3')).toEqual(P(null, K(3)))
    expect(citeFromWords('5')).toEqual(P(K(5), null))
    expect(citeFromWords('x~y~Mark')).toEqual(P(null, null, 'Mark'))
    expect(citeFromWords(`1~1~${'a'.repeat(121)}`).name).toBeNull()
  })
})

describe('a cited line by what it says', () => {
  const K = (line: number): CiteKey => ({ line, mark: null })
  const at = (line: number, text: string | null) => ({ line, text })
  it('fingerprints a line in four base-36 characters, its spacing aside, any script', () => {
    for (const t of ['', 'x', 'const r = rival(t, i)', '  größe(名前)  ', 'a'.repeat(5000)]) expect(lineMark(t)).toMatch(/^[0-9a-z]{4}$/)
    expect(lineMark('  const r =\trival(t, i) ')).toBe(lineMark('const r = rival(t, i)'))
    expect(lineMark('const r = rival(t, i)')).not.toBe(lineMark('const r = rival(t, j)'))
    expect(lineMark('größe(名前)')).not.toBe(lineMark('grosse(名前)'))
  })
  it('finds the line a link named after the citations were reordered and the line moved', () => {
    const rival = 'const r = rival(t, i)', imp = "import { rival } from './rank'"
    const key = citeKey(40, rival)
    // Then: the import first, rival's call second (cite=40…). Now: rival's call first, moved down to line 52.
    expect(findCite([at(52, rival), at(3, imp)], key)).toBe(0)
    expect(findCite([at(3, imp), at(52, rival), at(90, '')], key)).toBe(1)
  })
  it('takes the nearest of several lines saying the same', () => {
    const same = 'go(i)'
    expect(findCite([at(10, same), at(44, same), at(100, same)], citeKey(50, same))).toBe(1)
    expect(findCite([at(10, same), at(44, same)], citeKey(1, same))).toBe(0)
  })
  it('finds none once the line says something else, or there are no lines, or none could be read', () => {
    expect(findCite([at(40, 'const r = rival(t, j)')], citeKey(40, 'const r = rival(t, i)'))).toBe(-1)
    expect(findCite([], citeKey(1, 'x'))).toBe(-1)
    expect(findCite([at(40, null)], citeKey(40, 'x'))).toBe(-1)
  })
  it('with no fingerprint, names the line at its number only', () => {
    expect(findCite([at(7, null), at(40, 'y')], K(40))).toBe(1)
    expect(findCite([at(7, null)], K(8))).toBe(-1)
  })
})

describe('a chosen name, against what the caller line leaves open', () => {
  const open = resolveUse("import { ChangeItem, changeItems, sinceText, ghostPairs } from '../changes'", ['ChangeItem', 'changeItems', 'sinceText', 'ghostPairs'], 'a.ts')
  it('keeps a choice that is one of the names left open', () => {
    expect(chosenOf(open, 'ChangeItem')).toBe('ChangeItem')
    expect(chosenOf(resolveUse(null, ['a', 'b'], 'a.ts'), 'b')).toBe('b')
    expect(chosenOf(resolveUse('nothing here', ['a', 'b'], 'a.ts'), 'a')).toBe('a')
  })
  it('drops a choice the line no longer offers, one of another case, or none at all', () => {
    expect(chosenOf(open, 'Gone')).toBeNull()
    expect(chosenOf(open, 'changeitem')).toBeNull()
    expect(chosenOf(open, null)).toBeNull()
    expect(chosenOf(open, '')).toBeNull()
  })
  it('drops a choice where the line establishes its name itself', () => {
    expect(chosenOf(resolveUse('const xs: ChangeItem[] = []', ['ChangeItem', 'changeItems'], 'a.ts'), 'changeItems')).toBeNull()
    expect(chosenOf(resolveUse('only()', ['only'], 'a.ts'), 'only')).toBeNull()
  })
  it('keeps only one of the several a line uses', () => {
    const several = resolveUse('a(b)', ['a', 'b', 'c'], 'a.ts')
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

describe('returnStrand', () => {
  const list = (s: number, t: number) => ({ s, t, call: null })
  it('returns to the call just left when its list comes back', () => {
    expect(returnStrand({ s: 3, t: 9, call: 6 }, list(3, 9))).toBe(6)
    expect(returnStrand({ s: 3, t: 9, call: 0 }, list(3, 9))).toBe(0)
    expect(returnStrand({ s: 3, t: 9, call: 12 }, list(3, 9))).toBe(12)
  })
  it('starts a fresh list at its first strand', () => {
    expect(returnStrand(null, list(3, 9))).toBeNull()
    expect(returnStrand(list(3, 9), list(3, 9))).toBeNull()
    expect(returnStrand({ s: 3, t: 8, call: 6 }, list(3, 9))).toBeNull()
    expect(returnStrand({ s: 9, t: 3, call: 6 }, list(3, 9))).toBeNull()
  })
  it('has no strand to return to while a call is open', () => {
    expect(returnStrand({ s: 3, t: 9, call: null }, { s: 3, t: 9, call: 6 })).toBeNull()
    expect(returnStrand({ s: 3, t: 9, call: 5 }, { s: 3, t: 9, call: 6 })).toBeNull()
  })
})

describe('a runtime strand steps through matched pairs', () => {
  const ev = (at: string, code: string) => ({ at, line: Number(at.split(':').pop()), code })
  // The mapper's three requests, the dev server's three handlers in a config the map shows nowhere,
  // and the store's two writes with the page's three reads: the self-map's own evidence, lines as they read.
  const m = new Tree({
    name: 'm',
    elements: [el('cli', null), el('cli.zoom', 'cli', { metadata: { path: 'cli/zoom.mjs' } }), el('svc', null), el('svc.store', 'svc', { metadata: { path: 'svc/store.mjs' } }), el('web', null), el('web.main', 'web', { metadata: { path: 'web/main.ts' } })],
    relations: [
      { source: 'cli.zoom', target: 'svc.store', title: 'uploads, pulls', kind: 'runtime', via: 'HTTP', evidence: [
        ev('cli/zoom.mjs:65', "res = await fetch(new URL('/upload', service), { method: 'POST' })"),
        ev('cli/zoom.mjs:267', 'try { res = await fetch(new URL(`/maps/${encodeURIComponent(a)}.json`, service)) } catch {}'),
        ev('cli/zoom.mjs:271', 'const p = await fetch(new URL(`/published/${encodeURIComponent(a)}.json`, service))'),
        ev('vite.config.ts:55', "server.middlewares.use('/upload', (req, res, next) => {"),
        ev('vite.config.ts:81', "server.middlewares.use('/maps', (req, res, next) => {"),
        ev('vite.config.ts:90', "server.middlewares.use('/published', (req, res, next) => {"),
      ] },
      { source: 'svc.store', target: 'web.main', title: 'keeps models', kind: 'runtime', via: 'HTTP', through: 'models/*.json', evidence: [
        ev('svc/store.mjs:114', "writeAtomic(at(root, 'public/models', `${name}.json`), models.architecture)"),
        ev('svc/store.mjs:52', "writeAtomic(at(root, 'public/models', 'index.json'), JSON.stringify(entries))"),
        ev('web/main.ts:69', 'const res = await fetch(`${import.meta.env.BASE_URL}models/${modelFile}.json`)'),
        ev('web/main.ts:169', 'const index = await (await fetch(`${import.meta.env.BASE_URL}models/index.json`)).json()'),
        ev('web/main.ts:2114', 'const res = await fetch(`${import.meta.env.BASE_URL}models/${name}.json?v=${Date.now()}`)'),
      ] },
      { source: 'cli.zoom', target: 'svc.store', title: 'pulls one', kind: 'runtime', via: 'HTTP', evidence: [ev('cli/zoom.mjs:300', "fetch('/examples')"), ev('vite.config.ts:9', 'app.get("/different", h)')] },
    ],
  })
  const across = (a: string, b: string, k: number) => strands(m, m.byId.get(a)!, m.byId.get(b)!, [k])[0]
  const [up, keeps, odd] = [across('cli', 'svc', 0), across('svc', 'web', 1), across('cli', 'svc', 2)]
  const lines = (x: typeof up) => x.units.map(u => `${u.near == null ? '-' : x.near[u.near].line}>${u.far == null ? '-' : x.far[u.far].line}`)

  it('puts the server’s own handler registrations on the end it reaches, never the caller’s', () => {
    expect(up.near.map(c => c.path)).toEqual(['cli/zoom.mjs', 'cli/zoom.mjs', 'cli/zoom.mjs'])
    expect(up.far.map(c => `${c.path}:${c.line}`)).toEqual(['vite.config.ts:55', 'vite.config.ts:81', 'vite.config.ts:90'])
  })

  it('pairs each request with the handler of its route, and each write with the read of its artifact', () => {
    expect(lines(up)).toEqual(['65>55', '267>81', '271>90'])
    expect(lines(keeps)).toEqual(['114>69', '114>2114', '52>169'])
    expect(up.units.map(u => unitWords(up, u).said)).toEqual(['Matched · POST /upload', 'Matched · /maps/*.json', 'Matched · /published/*.json'])
    expect(unitWords(up, up.units[0]).full).toBe('The request and the handler both name POST /upload')
    expect(unitWords(keeps, keeps.units[2])).toEqual({ said: 'Matched · public/models/index.json', full: 'The write and the read both name public/models/index.json' })
  })

  it('shows a request no cited handler serves alone, its other end saying so', () => {
    expect(lines(odd)).toEqual(['300>-', '->9'])
    expect(odd.units.map(u => unitWords(odd, u).said)).toEqual(['Unmatched · no cited handler serves /examples', 'Unmatched · no cited request asks for GET /different'])
    expect(endOf(m, odd, 'far', odd.units[0].far)).toEqual({ show: 'file', path: 'svc/store.mjs', why: 'Unmatched: no handler cited on this end serves the other end’s request.' })
    expect(endOf(m, odd, 'near', odd.units[1].near)).toEqual({ show: 'file', path: 'cli/zoom.mjs', why: 'Unmatched: no request cited on this end asks for the route the other end serves.' })
  })

  it('says nothing of a use’s own lines: they are one end, not pairs', () => {
    const use = strands(tree, id('web'), id('api'), all).find(x => x.kind === 'code')!
    expect(use.units).toEqual([{ near: 0, far: null, how: 'end' }, { near: 1, far: null, how: 'end' }])
    expect(unitWords(use, use.units[0])).toEqual({ said: '', full: '' })
  })

  it('finds the unit a link names by its two lines; a pair the code no longer makes gives way to its line’s pair now', () => {
    const u = keeps.units
    expect(unitNamed(u, null, null)).toBe(0)
    expect(unitNamed(u, 0, 2)).toBe(1)
    expect(unitNamed(u, 1, 1)).toBe(2)
    // Write 114 with the index read was never a pair: the write's own first pair stands in.
    expect(unitNamed(u, 0, 1)).toBe(0)
    // The far line alone named, or one no longer cited on the near end.
    expect(unitNamed(u, null, 2)).toBe(1)
    expect(unitNamed(u, -1, 1)).toBe(2)
    expect(unitNamed(u, -1, -1)).toBe(0)
    expect(unitNamed([], 3, 3)).toBe(0)
  })
})

describe('a request into an endpoint, from a caller drawn as one card (the Requests view)', () => {
  // As Knights of Darkness's Requests model has it: the dev tools are one card with no files, the
  // endpoint's first step is its controller, and the link cites the client's calls and the controller's mappings.
  const CTRL = 'backend/web/kingdom/KingdomController.java', CLIENT = 'acceptance/src/api/client.ts'
  const ev = (path: string, line: number, code: string) => ({ at: `${path}:${line}`, line, code })
  const evidence = [
    ev(CLIENT, 198, 'return this.get("/kingdom");'), ev(CLIENT, 219, 'return this.post("/kingdom/build", buildings);'),
    ev(CTRL, 34, '@RequestMapping("/kingdom")'), ev(CTRL, 45, '@GetMapping()'), ev(CTRL, 59, '@PostMapping("/build")'),
  ]
  const endpoint = (k: number, method: string, route: string, line: number) => [
    el(`backend.kingdom.e${k}`, 'backend.kingdom', { title: `${method} ${route}`, metadata: { method, route } }),
    el(`backend.kingdom.e${k}.s1`, `backend.kingdom.e${k}`, { title: '1 · handler()', kind: 'code', metadata: { path: CTRL, role: 'step', step: '1', marks: `${line}:route 34:route` } }),
  ]
  const t = new Tree({
    name: 'r',
    elements: [el('devtools', null, { kind: 'system' }), el('backend', null), el('backend.kingdom', 'backend', { title: '/kingdom' }), ...endpoint(1, 'GET', '/kingdom', 45), ...endpoint(2, 'POST', '/kingdom/build', 59)],
    relations: [
      { source: 'devtools', target: 'backend.kingdom.e1.s1', title: 'plays kingdoms', kind: 'runtime', via: 'HTTP', evidence },
      { source: 'devtools', target: 'backend.kingdom.e2.s1', title: 'plays kingdoms', kind: 'runtime', via: 'HTTP', evidence },
    ],
  })
  const into = (k: number) => strands(t, t.byId.get('devtools')!, t.byId.get(`backend.kingdom.e${k}.s1`)!, [k - 1])[0]
  const at = (cs: { path: string; line: number }[]) => cs.map(c => `${c.path.split('/').pop()}:${c.line}`)

  it('shows the client’s call on the caller’s end, whatever its receiver, and the controller’s mappings on the endpoint’s', () => {
    const build = into(2)
    expect(at(build.near)).toEqual(['client.ts:219'])
    expect(at(build.far)).toEqual(['KingdomController.java:59', 'KingdomController.java:34'])
  })

  it('pairs the call with the method’s mapping read under its class mapping, one route: the class line is context, never unmatched', () => {
    for (const [k, words] of [[1, 'Matched · GET /kingdom'], [2, 'Matched · POST /kingdom/build']] as const) {
      const x = into(k)
      expect(x.units).toHaveLength(1)
      const u = x.units[0]
      expect([x.near[u.near!].line, x.far[u.far!].line, u.under && x[u.under.side][u.under.at].line]).toEqual([k === 1 ? 198 : 219, k === 1 ? 45 : 59, 34])
      expect(unitWords(x, u).said).toBe(words)
    }
    expect(unitWords(into(1), into(1).units[0]).full).toBe('The request and the handler both name GET /kingdom: the handler’s mapping under its class’s, @RequestMapping("/kingdom") (line 34)')
  })
})

describe('a pair says how sure it is', () => {
  // The seventh review's routes fixture: a client in web/, a server in app/, three requests and their handlers.
  const ev = (at: string, code: string) => ({ at, line: Number(at.split(':').pop()), code })
  const json: ModelJson = {
    name: 'routes',
    elements: [el('web', null), el('web.main', 'web', { metadata: { path: 'web/main.js' } }), el('app', null), el('app.server', 'app', { metadata: { path: 'app/server.py' } })],
    relations: [{ source: 'web.main', target: 'app.server', title: 'calls the app', kind: 'runtime', via: 'HTTP', evidence: [
      ev('web/main.js:2', "fetch('/orders')"), ev('web/main.js:3', "fetch('/admin/health')"), ev('web/main.js:4', "fetch('/info')"),
      ev('app/server.py:5', '@app.post("/orders")'), ev('app/server.py:9', '@app.get("/health")'), ev('app/server.py:13', '@app.get("/info")'),
    ] }],
  }
  const t = new Tree(json)
  const x = strands(t, t.byId.get('web')!, t.byId.get('app')!, [0])[0]

  it('never matches a default GET with a POST handler: a conflict, both methods said', () => {
    expect(unitWords(x, x.units[0])).toEqual({ said: 'Conflict · request GET /orders, handler POST /orders', full: 'The request sends GET (a fetch that sets no method) and the handler serves POST: the same path, a different method' })
  })

  it('calls a request under a prefix nothing cited establishes a possible match, saying which part is unexplained', () => {
    expect(unitWords(x, x.units[1])).toEqual({ said: 'Possible match · GET /admin/health', full: 'The request asks for GET /admin/health and the handler serves GET /health: no cited line mounts it under /admin' })
  })

  it('keeps a whole route with agreeing methods matched', () => {
    expect(unitWords(x, x.units[2]).said).toBe('Matched · GET /info')
  })

  it('says a method it could not read leaves the pair possible', () => {
    const one = new Tree({ ...json, relations: [{ ...json.relations[0], evidence: [ev('web/main.js:2', "const res = await fetch('/orders', {"), ev('app/server.py:5', '@app.post("/orders")')] }] })
    const y = strands(one, one.byId.get('web')!, one.byId.get('app')!, [0])[0]
    expect(unitWords(y, y.units[0])).toEqual({ said: 'Possible match · POST /orders', full: 'The request names /orders and the handler serves POST /orders: the request’s method is not on its line' })
  })
})

describe('a caller the map links to a request with no cited call of it', () => {
  // Knights of Darkness's dev tools on GET /auth/account: their client cites sign-in and registration only.
  const AUTH = 'backend/web/user/AuthController.java'
  const ev = (at: string, code: string) => ({ at, line: Number(at.split(':').pop()), code })
  const t = new Tree({
    name: 'r',
    elements: [el('devtools', null, { kind: 'system' }), el('backend', null), el('backend.auth', 'backend', { title: '/auth' }),
      el('backend.auth.e1', 'backend.auth', { title: 'GET /auth/account', metadata: { method: 'GET', route: '/auth/account' } }),
      el('backend.auth.e1.s1', 'backend.auth.e1', { title: '1 · account()', kind: 'code', metadata: { path: AUTH, role: 'step', step: '1', marks: '110:route 55:route' } })],
    relations: [{ source: 'devtools', target: 'backend.auth.e1.s1', title: 'signs in', kind: 'runtime', via: 'HTTP', evidence: [
      ev('acceptance/src/api/client.ts:40', 'return this.post("/auth/register", body);'), ev(`${AUTH}:55`, '@PostMapping("/auth/register")'), ev(`${AUTH}:110`, '@GetMapping("/auth/account")'),
    ] }],
  })
  const x = strands(t, t.byId.get('devtools')!, t.byId.get('backend.auth.e1.s1')!, [0])[0]

  it('shows only the handler’s line, and says the request is unsupported: no cited line of the caller makes it', () => {
    expect([x.near.length, x.far.map(c => c.line)]).toEqual([0, [110]])
    expect(unitWords(x, x.units[0])).toEqual({ said: 'Unsupported · no cited request', full: 'The map links this caller to the handler, and none of its cited lines makes this request' })
    expect(endOf(t, x, 'near', x.units[0].near)).toEqual({ show: 'nothing', why: 'No cited line on this end makes this request: the map links the two, and only the handler’s line is cited.' })
  })
})

describe('strand words', () => {
  // Between one pair: two calls made for different reasons, a use in code, and twelve twins (one title, one kind).
  const rel = (source: string, target: string, title: string, kind: 'code' | 'runtime' = 'runtime') => ({ source, target, title, kind, ...(kind === 'runtime' ? { evidence: [{ at: `${source}.ts:1`, line: 1, code: "call()" }] } : {}) })
  const pairModel = (titles: string[], twins = 12): ModelJson => ({
    name: 'p',
    elements: [el('a', null), el('b', null), el('c', null)],
    relations: [
      ...titles.map(t => rel('a', 'b', t)),
      rel('a', 'b', 'imports Thing', 'code'),
      ...Array.from({ length: twins }, () => rel('b', 'c', 'polls')),
      rel('c', 'a', 'Grüße ~ 100% ✓'),
    ],
  })
  const titles = ['sign in, register', 'renew a trial session, refresh the token', 'Grüße ~ 100% ✓ 東京']
  const t1 = new Tree(pairModel(titles))
  const ks = (t: Tree) => Array.from({ length: t.rels.length / 2 }, (_, k) => k)

  it('names a strand by its ends and kind alone while that is unique', () => {
    const k = ks(t1).find(k => t1.relTitles[k] === 'imports Thing')!
    expect(strandWords(t1, k)).toBe('a~b~code')
    const c = ks(t1).find(k => t1.relTitles[k] === 'Grüße ~ 100% ✓')!
    expect(strandWords(t1, c)).toBe('c~a~runtime')
    expect(findStrand(t1, 'c~a~runtime')).toEqual({ k: c })
  })

  it('tells calls between the same pair apart by their title, in any script, tildes and percents kept', () => {
    const words = titles.map(t => strandWords(t1, ks(t1).find(k => t1.relTitles[k] === t)!))
    expect(words).toEqual(['a~b~runtime~sign in, register', 'a~b~runtime~renew a trial session, refresh the token', 'a~b~runtime~Grüße %7E 100%25 ✓ 東京'])
    expect(new Set(words).size).toBe(3)
    for (const [j, w] of words.entries()) expect(t1.relTitles[(findStrand(t1, w) as { k: number }).k]).toBe(titles[j])
  })

  it('finds the same strand in another version of the map, wherever it now stands in the list', () => {
    const t2 = new Tree(pairModel([titles[2], titles[0], titles[1]]))
    const w = strandWords(t1, ks(t1).find(k => t1.relTitles[k] === titles[1])!)
    const k2 = (findStrand(t2, w) as { k: number }).k
    expect(t2.relTitles[k2]).toBe(titles[1])
    expect(k2).not.toBe(ks(t1).find(k => t1.relTitles[k] === titles[1]))
  })

  it('numbers true twins only, from 1, in the map order: the tenth and later after the ninth', () => {
    const twins = ks(t1).filter(k => t1.relTitles[k] === 'polls')
    const words = twins.map(k => strandWords(t1, k))
    expect(words.slice(0, 3)).toEqual(['b~c~runtime~polls~1', 'b~c~runtime~polls~2', 'b~c~runtime~polls~3'])
    expect(words[9]).toBe('b~c~runtime~polls~10')
    expect(words[11]).toBe('b~c~runtime~polls~12')
    expect(words.map(w => (findStrand(t1, w) as { k: number }).k)).toEqual(twins)
  })

  it('says a strand that is gone, and one its words no longer tell apart, never another in its place', () => {
    const t2 = new Tree(pairModel(['sign in, register', 'renew a trial session, refresh the token'], 3))
    expect(findStrand(t2, 'a~b~runtime~Grüße %7E 100%25 ✓ 東京')).toEqual({ missing: 'gone', title: 'Grüße ~ 100% ✓ 東京' })
    expect(findStrand(t2, 'b~c~runtime~polls~10')).toEqual({ missing: 'unclear', title: 'polls' })
    expect(findStrand(t2, 'b~c~runtime~polls~0')).toEqual({ missing: 'unclear', title: 'polls' })
    expect(findStrand(t2, 'b~c~runtime~polls~x')).toEqual({ missing: 'unclear', title: 'polls' })
    // Words made while a pair had one call, read once it has several: which one is not known.
    expect(findStrand(t2, 'a~b~runtime')).toEqual({ missing: 'unclear', title: null })
    expect(findStrand(t2, 'a~b~types')).toEqual({ missing: 'gone', title: null })
    expect(findStrand(t2, 'a~nowhere~runtime')).toEqual({ missing: 'gone', title: null })
    expect(findStrand(t2, '')).toEqual({ missing: 'gone', title: null })
  })

  it('says which strand is missing, separately from changed evidence', () => {
    const g = { words: 'a~b~runtime~x', missing: 'gone' as const, title: 'renew a trial session' }
    expect(goneNote(g, 'Browser', 'Auth', 2)).toBe('The strand this link named, “renew a trial session”, is no longer between Browser and Auth. No other strand was opened in its place: pick one of the 2 here.')
    expect(goneNote({ ...g, title: null }, 'A', 'B', 1)).toBe('The strand this link named is no longer between A and B. No other strand was opened in its place: the one here is another.')
    expect(goneNote({ ...g, missing: 'unclear', title: 'polls' }, 'B', 'C', 3)).toBe('The strand this link named, “polls”, can no longer be told apart: several strands between B and C match it now. No other strand was opened in its place: pick one of the 3 here.')
    expect(goneNote(g, 'A', 'B', 0)).not.toMatch(/pick|changed/)
  })
})
