import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from './model'
import { declLine, provenanceOf, strands } from './wire'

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
    { source: 'web.main', target: 'api.types', title: 'Model, Ünïcode, 2bad', kind: 'code', lines: [3, 40] },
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
    expect(list.find(x => x.title === 'Model, Ünïcode, 2bad')!.dir).toBe(1)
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

  it('keeps a use’s own lines on its near end and the identifier names it imports', () => {
    const use = list.find(x => x.kind === 'code')!
    expect(use.near.map(c => c.line)).toEqual([3, 40])
    expect(use.far).toEqual([])
    expect(use.names).toEqual(['Model', 'Ünïcode'])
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
    expect(provenanceOf(tree, k('Model, Ünïcode, 2bad')).map(p => p.key)).toEqual(['scanned', 'cited'])
  })
  it('counts the cited lines', () => {
    expect(provenanceOf(tree, k('Model, Ünïcode, 2bad')).find(p => p.key === 'cited')!.label).toBe('Cited · 2 lines')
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
