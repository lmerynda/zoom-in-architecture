import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildGraph, readsOf, unsureLines, useLines } from './graph.mjs'

/** The lines that read the import, sure or not, and of those the ones the scan cannot settle. */
const sure = (src, name, lang) => readsOf(src, name, lang).filter(r => r.sure).map(r => r.line)
const unsure = (src, name, lang) => readsOf(src, name, lang).filter(r => !r.sure).map(r => r.line)
const js = (...lines) => lines.join('\n')

describe('a shadowed name is not the import (JS)', () => {
  it('reads the review’s fixture as node runs it: the method parameter and its call are local, line 7 is the import', () => {
    // Verbatim from the review (6.3 r6, finding 3.3): `node ui.js` prints "Imported library 2", "Local callback 1".
    const src = js(
      "import { match } from './logic.js'",
      'class Filter {',
      '  async apply(match) {',
      '    return match(1)',
      '  }',
      '}',
      "console.log('Imported', match(2))",
      "console.log('Local', await new Filter().apply(n => 'callback ' + n))",
    )
    expect(sure(src, 'match', 'js')).toEqual([7])
    expect(unsure(src, 'match', 'js')).toEqual([])
    expect(useLines(src, ['match'], 'logic.js', 'js')).toEqual([7, 1])
  })
  it('keeps a binding to its own function: nested functions, either way round', () => {
    const src = js(
      "import { match } from './logic'",
      'function outer(match) {',
      '  return function inner() { return match(1) }',
      '}',
      'function other() {',
      '  function match() {}',
      '  return match(2)',
      '}',
      'function third() { return () => match(3) }',
    )
    expect(sure(src, 'match', 'js')).toEqual([9])
  })
  it('shadows in one branch only', () => {
    const src = js(
      "import { match } from './logic'",
      'if (a) {',
      '  const match = local',
      '  match(1)',
      '} else {',
      '  match(2)',
      '}',
      '{ let match = 3 }',
      'match(4)',
    )
    expect(sure(src, 'match', 'js')).toEqual([6, 9])
  })
  it('reads arrow parameters, plain, parenthesised, async and typed', () => {
    const src = js(
      "import { match } from './logic'",
      'const a = match => match(1)',
      'const b = async match => match(2)',
      'const c = async (x, match) => match(x)',
      'const d = (match: Fn): number => match(4)',
      'const e = (x: number): Promise<Map<string, number>> => match(x)',
      'const f = { key: match => match, other: match(6) }',
    )
    expect(sure(src, 'match', 'js')).toEqual([6, 7])
  })
  it('reads a default from the enclosing scope unless an earlier parameter binds the name', () => {
    const src = js(
      "import { match } from './logic'",
      'const a = (x = match) => x',
      'function b(x = match(2)) { return x }',
      'const c = (match, y = match) => y',
    )
    expect(sure(src, 'match', 'js')).toEqual([2, 3])
  })
  it('binds destructured parameters and declarations: renamed, nested, defaulted, rest', () => {
    const src = js(
      "import { match } from './logic'",
      'const a = ({ key: match }) => match(1)',
      'const b = ([first, match]) => match(2)',
      'const c = ({ match = 1 }) => match',
      'const d = ({ ...match }) => match',
      'function e({ a: { b: [match] } }) { return match(5) }',
      'const { match: renamed } = obj',
      'renamed(match(7))',
      'const f = ({ match: m = match }) => m',
    )
    expect(sure(src, 'match', 'js')).toEqual([8, 9])
  })
  it('takes no class field or method name for a binding, and reads the import in a field initialiser and a method', () => {
    const src = js(
      "import { match } from './logic'",
      'class A {',
      '  match = 1',
      '  static other = match(3)',
      '  match() { return match(4) }',
      '  run(match: Fn) { return match(5) }',
      '  #own = match',
      '}',
    )
    expect(sure(src, 'match', 'js')).toEqual([4, 5, 7])
  })
  it('names a signature’s parameters without reading them (an interface’s method, an overload)', () => {
    const src = js(
      "import { match } from './logic'",
      'interface Rule { apply(match: string, n?: number): boolean }',
      'declare function run(match: Fn): void',
      'export const r = match(4)',
    )
    expect(sure(src, 'match', 'js')).toEqual([4])
  })
  it('scopes catch, for-of and let to their block, and hoists var and functions to theirs', () => {
    const src = js(
      "import { match } from './logic'",
      'try { go() } catch (match) { match(2) }',
      'for (const match of rules) match(3)',
      'for (let i = 0; i < 2; i++) { match(4) }',
      'function f() {',
      '  match(6)',
      '  var match = 1',
      '}',
      'function g() {',
      '  match(10)',
      '  if (x) { function match() {} }',
      '}',
    )
    expect(sure(src, 'match', 'js')).toEqual([4, 10])
  })
  it('binds a declaration’s shorthand destructuring, past holes and earlier declarators, in its own block', () => {
    const src = js(
      "import { h } from './dom'",
      'function peek(i) {',
      '  const [rx, , rz] = rectOf(i), { w, h } = cam',
      '  const b = h - 16',
      '}',
      "const pill = h('div')",
    )
    expect(sure(src, 'h', 'js')).toEqual([6])
  })
  it('reads names that are Object.prototype keys (constructor, toString) as plain tokens', () => {
    const src = js("import { match } from './logic'", 'class A {', '  constructor(match) { this.m = match }', '  toString() { return match(4) }', '}')
    expect(sure(src, 'match', 'js')).toEqual([4])
  })
  it('reads past type arguments (new Map<K, V[]>()) to the next declarator', () => {
    const src = js("import type { ElementJson } from './model'", 'function f() {', '  const kids = new Map<string, ElementJson[]>(), n = 0', '  return kids as Map<string, ElementJson[]>', '}')
    expect(sure(src, 'ElementJson', 'js')).toEqual([3, 4])
  })
  it('reads TSX: a non-null assertion before a division and a JSX closing tag are no regular expression; the closing tag is no use', () => {
    const src = js(
      "import { Panel, cols } from './parts'",
      'const cell = (k: number) => [slot! % cols, Math.floor(slot! / cols)]',
      'const view = (error: string) => (',
      '  <Panel fallback={error => <Loading error={error} />}>',
      '    <Shell />',
      '  </Panel>',
      ')',
      'const again = (Panel) => Panel',
    )
    expect(sure(src, 'cols', 'js')).toEqual([2])
    expect(sure(src, 'Panel', 'js')).toEqual([4])
    expect(unsure(src, 'Panel', 'js')).toEqual([])
  })
  it('tells non-ASCII names apart, and binds one as a parameter', () => {
    const src = js("import { café, match } from './logic'", 'const a = (café) => café(1)', 'café(2) + ématch(3) + matché(4)', 'match(5)')
    expect(sure(src, 'café', 'js')).toEqual([3])
    expect(sure(src, 'match', 'js')).toEqual([4])
  })
  it('says it cannot tell inside a with, and in a file whose brackets do not balance', () => {
    const src = js("import { match } from './logic'", 'with (rules) { match(2) }', 'match(3)')
    expect(sure(src, 'match', 'js')).toEqual([3])
    expect(unsure(src, 'match', 'js')).toEqual([2])
    const broken = js("import { match } from './logic'", 'function f(match) {', '  return match(3)', 'match(4)')
    expect(sure(broken, 'match', 'js')).toEqual([])
    expect(unsure(broken, 'match', 'js')).toEqual([2, 3, 4])
    expect(unsureLines(broken, ['match'], useLines(broken, ['match'], 'logic.ts', 'js'), 'js')).toEqual([2, 3])
  })
  it('reads nothing in an empty file', () => {
    expect(readsOf('', 'match', 'js')).toEqual([])
    expect(readsOf('', 'match', 'py')).toEqual([])
  })
})

describe('a shadowed name is not the import (Python)', () => {
  it('reads the review’s fixture as python runs it: the comprehension binds its own match, line 5 calls the import', () => {
    // Verbatim from the review (6.3 r6, finding 3.3): `python -B client.py` prints "[11]", "200".
    const src = js(
      'from rules import match',
      'if __name__ == "__main__":',
      '    matchers = [lambda x: x + 10]',
      '    print([match(1) for match in matchers])',
      '    print(match(2))',
    )
    expect(sure(src, 'match', 'py')).toEqual([5])
    expect(useLines(src, ['match'], 'rules.py', 'py')).toEqual([5, 1])
  })
  it('reads a comprehension’s first iterable outside it, nested comprehensions each in their own scope', () => {
    const src = js(
      'from rules import match',
      'a = [y for x in match(2) for y in x]',
      'b = [[m for m in match(r)] for r in rows]',
      'c = [[match(4) for x in r] for match in rows]',
      'd = {k: match(5) for k in keys}',
      'e = [match for match in match(6)]',
    )
    expect(sure(src, 'match', 'py')).toEqual([2, 3, 5, 6])
  })
  it('scopes a generator expression and a lambda the same way', () => {
    const src = js(
      'from rules import match',
      'a = any(match(x) for match in fs)',
      'b = sum(1 for x in match(3))',
      'c = lambda match: match(4)',
      'd = lambda x: match(x)',
      'e = sorted(xs, key=lambda match: match.size), match(6)',
    )
    expect(sure(src, 'match', 'py')).toEqual([3, 5, 6])
  })
  it('makes a name local to a whole def wherever the def binds it, and nested defs see that local', () => {
    const src = js(
      'from rules import match',
      'def f():',
      '    match(3)',
      '    for match in xs:',
      '        pass',
      'def g(match):',
      '    def inner():',
      '        return match(8)',
      '    return inner',
      'def h(x=match):',
      '    with open(x) as match:',
      '        return match',
      'def k():',
      '    try:',
      '        pass',
      '    except E as match:',
      '        match(17)',
      'def m(*, key=None, **match):',
      '    return match',
      'out = match(20)',
    )
    expect(sure(src, 'match', 'py')).toEqual([10, 20])
  })
  it('reads a parameter’s annotation and default as the import, binding only the parameter', () => {
    const src = js(
      'from store import EvidenceStore',
      'class Runner:',
      '    def __init__(self, store: EvidenceStore, other: EvidenceStore | None = None):',
      '        self.store = store or EvidenceStore()',
      'def run(',
      '    EvidenceStore: type,',
      ') -> None:',
      '    return EvidenceStore()',
    )
    expect(sure(src, 'EvidenceStore', 'py')).toEqual([3, 4])
  })
  it('follows global to the import and nonlocal to the enclosing def', () => {
    const src = js(
      'from rules import match',
      'def f():',
      '    global match',
      '    return match(4)',
      'def g():',
      '    match = 1',
      '    def inner():',
      '        nonlocal match',
      '        return match(9)',
    )
    expect(sure(src, 'match', 'py')).toEqual([4])
  })
  it('keeps a class body’s binding out of its methods', () => {
    const src = js(
      'from rules import match',
      'class C:',
      '    match = 1',
      '    other = match',
      '    def run(self):',
      '        return match(6)',
    )
    expect(sure(src, 'match', 'py')).toEqual([6])
  })
  it('tells non-ASCII names apart, and binds one as a parameter', () => {
    const src = js('from rules import café', 'def f(café):', '    return café(1)', 'x = [café(4) for c in cs]', 'cafés(5)')
    expect(sure(src, 'café', 'py')).toEqual([4])
  })
  it('reads the seventh review’s fixture as python runs it: the match statement and a pattern’s capture are no reads, the capture binds, line 10 calls the import', () => {
    // Verbatim from the review (6.3 r7, finding 3.7): `python client.py` prints "Local 11", "Imported 200".
    const src = js(
      'from rules import match',
      '',
      'def apply(options):',
      '    match options:',
      '        case {"callback": match}:',
      '            return match(1)',
      '',
      'if __name__ == "__main__":',
      '    print("Local", apply({"callback": lambda n: n + 10}))',
      '    print("Imported", match(2))',
    )
    expect(readsOf(src, 'match', 'py')).toEqual([{ line: 10, sure: true }])
    expect(useLines(src, ['match'], 'rules.py', 'py')).toEqual([10, 1])
  })
  it('reads a match statement’s subject and a pattern’s value, class and guard as reads; captures, `as`, star and keyword names are not', () => {
    const src = js(
      'from rules import match, Point, Color, limit, x, rest',
      'def f(cmd):',
      '    match match(cmd):',
      '        case Point(y=limit) if limit > 0:',
      '            return limit',
      '        case [Color.RED, *rest]:',
      '            return rest',
      '        case {"k": 1, **rest}:',
      '            pass',
      'def g(v):',
      '    match (v):',
      '        case (Point(x=1) | Color.RED) as limit: return Point(limit)',
      'match(13)',
    )
    // A class pattern's class and a value pattern's name are read where the pattern stands.
    expect(sure(src, 'Point', 'py')).toEqual([4, 12])
    expect(sure(src, 'Color', 'py')).toEqual([6, 12])
    // A capture (`y=limit`), `as limit`, `*rest` and `**rest` bind in the def; a keyword's name (`x=1`) is an attribute.
    expect(readsOf(src, 'limit', 'py')).toEqual([])
    expect(readsOf(src, 'rest', 'py')).toEqual([])
    expect(readsOf(src, 'x', 'py')).toEqual([])
    // The soft keyword `match` is syntax: the subject on line 3 and the call on line 13 read the import.
    expect(readsOf(src, 'match', 'py')).toEqual([{ line: 3, sure: true }, { line: 13, sure: true }])
  })
  it('says it cannot tell where the module binds the name again besides importing it', () => {
    const src = js('from rules import match', 'if debug:', '    match = traced(match)', 'match(4)', 'def f():', '    return match(6)', 'def g(match):', '    return match(8)')
    expect(sure(src, 'match', 'py')).toEqual([])
    expect(unsure(src, 'match', 'py')).toEqual([3, 4, 6])
    expect(unsureLines(src, ['match'], useLines(src, ['match'], 'rules.py', 'py'), 'py')).toEqual([3, 4])
  })
})

describe('the graph of the review’s fixture', () => {
  const g = buildGraph(join(import.meta.dirname, '../test/fixtures/shadowing'))
  const edge = from => g.edges.find(e => e.from === from)
  it('cites the import’s genuine uses and no shadowed one, in both languages', () => {
    expect(edge('web/ui.js')).toEqual({ from: 'web/ui.js', to: 'web/logic.js', names: ['match'], lines: [7, 1] })
    expect(edge('app/client.py')).toEqual({ from: 'app/client.py', to: 'app/rules.py', names: ['match'], lines: [5, 1] })
  })
  it('cites the imported call a match statement’s file makes, not the statement or the capture that binds the name again', () => {
    expect(edge('app/patterns.py')).toEqual({ from: 'app/patterns.py', to: 'app/rules.py', names: ['match'], lines: [10, 1] })
  })
  it('says which cited lines it cannot settle, where the module binds the name again', () => {
    expect(edge('app/traced.py')).toEqual({ from: 'app/traced.py', to: 'app/rules.py', names: ['match'], lines: [4, 7, 1], unsure: [4, 7] })
  })
})
