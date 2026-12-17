/**
 * Which binding a name in JS/TS or Python code reaches: the one the file imports, one an inner scope
 * binds again (a parameter, a local declaration, a loop, catch or comprehension variable), or one the
 * scan cannot settle. One tokenizer pass and one scope pass per file; every name is then resolved by
 * walking out from the innermost scope that holds it, as the language does.
 *
 * The input is code with strings and comments already blanked (graph.mjs `codeOnly`), so offsets
 * and lines match the source.
 */

/** A character that can continue an identifier, in any script (\w is ASCII only). */
const ID_CHAR = /[\p{L}\p{N}_$‌‍]/u
const ID_START = /[\p{L}_$]/u
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '//=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '@=', '**', '<<', '>>', ':=', '->', '//']
const OPEN = Object.assign(Object.create(null), { '(': ')', '[': ']', '{': '}' })
const CLOSE = new Set([')', ']', '}'])

/**
 * Tokens of code: { t: text, i: offset, nl: a line break stands before it, id: an identifier }.
 */
export function tokenize(code) {
  const out = []
  let nl = true
  for (let i = 0, n = code.length; i < n;) {
    const c = code[i]
    if (c === '\n') { nl = true; i++; continue }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; continue }
    let j = i + 1, id = false
    if (ID_START.test(c)) { while (j < n && ID_CHAR.test(code[j])) j++; id = true }
    else if (c >= '0' && c <= '9') { while (j < n && (ID_CHAR.test(code[j]) || code[j] === '.')) j++ }
    else { const p = PUNCT.find(q => code.startsWith(q, i)); if (p) j = i + p.length }
    out.push({ t: code.slice(i, j), i, nl, id })
    nl = false
    i = j
  }
  return out
}

/** For each bracket token, the index of its partner; null when the brackets do not balance. */
function pairs(toks) {
  const m = new Array(toks.length).fill(-1), stack = []
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k].t
    if (OPEN[t]) stack.push(k)
    else if (CLOSE.has(t)) {
      const o = stack.pop()
      if (o === undefined || OPEN[toks[o].t] !== t) return null
      m[o] = k; m[k] = o
    }
  }
  return stack.length ? null : m
}

/**
 * A scope: [start, end) offsets, its kind, the names it binds and (Python) declares global or
 * nonlocal. `doubt`: a name reaching through it cannot be settled (a JS `with` body).
 */
const scope = (start, end, kind) => ({ start, end, kind, binds: new Set(), globals: new Set(), nonlocals: new Set(), parent: null, kids: [], doubt: false })

/** Nest scopes by their ranges under `root`. */
function nest(root, list) {
  list.sort((a, b) => a.start - b.start || b.end - a.end)
  const stack = [root]
  for (const s of list) {
    while (stack.length > 1 && s.start >= stack.at(-1).end) stack.pop()
    s.parent = stack.at(-1); s.parent.kids.push(s); stack.push(s)
  }
}

/** The innermost scope holding offset `at`. */
function innermost(root, at) {
  let s = root
  for (;;) {
    let lo = 0, hi = s.kids.length - 1, hit = null
    while (lo <= hi) { const m = (lo + hi) >> 1, k = s.kids[m]; if (at < k.start) hi = m - 1; else if (at >= k.end) lo = m + 1; else { hit = k; break } }
    if (!hit) return s
    s = hit
  }
}

const JS_NOT_A_HEAD = new Set(['if', 'for', 'while', 'switch', 'with', 'return', 'typeof', 'await', 'yield', 'new', 'delete', 'void', 'throw', 'case', 'in', 'of', 'instanceof', 'else', 'do'])
const JS_MODIFIERS = new Set(['public', 'private', 'protected', 'readonly', 'override'])
// After these a `function` or `class` is an expression, not a declaration.
const JS_EXPR_BEFORE = new Set(['=', '(', ',', ':', '?', '[', '!', '&&', '||', '??', '=>', 'return', 'yield', 'await', '+', '-', '*', '/', '%', '|', '&', '^', '~', '<', '>', '==', '===', '!=', '!==', 'typeof', 'void', 'new', '+=', '-=', '||=', '&&=', '??=', '...'])
// A line break does not end an expression after these, nor before those.
const JS_GOES_ON_AFTER = new Set(['=', '=>', '.', '?.', ',', '?', ':', '(', '[', '{', '+', '-', '*', '/', '%', '**', '|', '&', '^', '||', '&&', '??', '<', '>', '<=', '>=', '==', '===', '!=', '!==', '<<', '>>', '>>>', '!', '~', 'in', 'of', 'instanceof', 'new', 'typeof', 'await', 'yield', 'void', 'delete', '...'])
const JS_GOES_ON_BEFORE = new Set(['.', '?.', '?', ':', '=>', '+', '*', '/', '%', '**', '|', '&', '^', '||', '&&', '??', '<', '>', '<=', '>=', '==', '===', '!=', '!==', '<<', '>>', '>>>', '=', 'in', 'of', 'instanceof', 'as', 'satisfies'])

/**
 * The scopes of JS/TS code and the offsets where a name is bound (not read).
 * @returns {{ root, sites: Set<number>, sure: boolean }}
 */
function scopeJs(code, toks, m, skip, lineOf) {
  const root = scope(0, code.length + 1, 'module')
  const list = [], sites = new Set()
  const end = k => (k < toks.length ? toks[k].i : code.length)
  const tEnd = k => toks[k].i + toks[k].t.length
  // A binding of tokens[k] into `into`: a scope, or { kind: 'block' | 'fn', at } resolved once scopes nest.
  const binds = []
  const bind = (k, into) => { if (skip.has(lineOf(toks[k].i) + 1)) return; sites.add(toks[k].i); binds.push({ name: toks[k].t, at: toks[k].i, into }) }
  // Type arguments opened by the `<` at k, written against a name (`new Map<K, V[]>(`): the index of their `>`, or -1.
  const generic = k => {
    if (!toks[k - 1]?.id || toks[k].i !== tEnd(k - 1)) return -1
    for (let j = k + 1, angle = 1; j < toks.length; j++) {
      const t = toks[j].t
      if (OPEN[t]) { j = m[j]; continue }
      if (t === '<') angle++
      else if (t === '>' || t === '>>') { angle -= t.length; if (angle <= 0) return j }
      else if (!toks[j].id && !/^\d/.test(t) && ![',', '.', '|', '&', '?', ':', '=>', '...', '-'].includes(t)) return -1
    }
    return -1
  }
  // Where an expression from k ends: a comma, semicolon or closing bracket at its level, or a line break that ends the statement.
  const exprEnd = k => {
    for (let s = k; k < toks.length; k++) {
      const t = toks[k].t
      if (k > s && toks[k].nl && !JS_GOES_ON_AFTER.has(toks[k - 1].t) && !JS_GOES_ON_BEFORE.has(t)) return k
      if (OPEN[t]) { k = m[k]; continue }
      if (t === '<') { const g = generic(k); if (g > 0) { k = g; continue } }
      if (CLOSE.has(t) || t === ',' || t === ';') return k
    }
    return toks.length
  }
  // Past a TS type from k: to the first of `stops` at its level (angle brackets counted).
  const typeEnd = (k, stops) => {
    let angle = 0
    const from = k
    for (; k < toks.length; k++) {
      const t = toks[k].t
      if (OPEN[t]) { if (t === '{' && angle === 0 && stops.has('{')) return k; k = m[k]; continue }
      if (CLOSE.has(t)) return k
      if (t === '<') angle++
      else if (t === '>' && angle) angle--
      else if (t === '>>' && angle) angle = Math.max(0, angle - 2)
      else if (angle === 0 && (stops.has(t) || (t === '=>' && stops.has('=>')))) return k
      else if (angle === 0 && k > from && toks[k].nl && !JS_GOES_ON_AFTER.has(toks[k - 1].t) && !['|', '&', '.'].includes(t)) return k
    }
    return toks.length
  }
  // The names a pattern from k binds (an identifier, `{…}` or `[…]`), into `into`; the index after it.
  const pattern = (k, into) => {
    const t = toks[k]
    if (!t) return k
    if (t.id) { bind(k, into); return k + 1 }
    if (t.t !== '{' && t.t !== '[') return k
    const close = m[k]
    for (let e = k + 1; e < close;) {
      let stop = e
      while (stop < close && toks[stop].t !== ',') stop = OPEN[toks[stop].t] ? m[stop] + 1 : stop + 1
      let a = e
      if (toks[a]?.t === '...') pattern(a + 1, into)
      else if (t.t === '[') pattern(a, into)
      else {
        // `key: pattern`, `key = default` or `key`; a computed key `[k]: pattern`.
        let colon = -1
        for (let q = a; q < stop; q = OPEN[toks[q].t] ? m[q] + 1 : q + 1) if (toks[q].t === ':') { colon = q; break }
        if (colon >= 0) pattern(colon + 1, into)
        else if (toks[a]?.id) bind(a, into)
      }
      e = stop + 1
    }
    return close + 1
  }
  // Parameters in the group (o, e): each element's pattern, past modifiers, decorators and a rest.
  const params = (o, e, into) => {
    for (let a = o + 1; a < e;) {
      let stop = a, angle = 0
      while (stop < e && !(toks[stop].t === ',' && angle === 0)) {
        const t = toks[stop].t
        if (t === '<') angle++; else if (t === '>' && angle) angle--
        stop = OPEN[t] ? m[stop] + 1 : stop + 1
      }
      let k = a
      for (;;) {
        if (toks[k]?.t === '@') { k++; while (toks[k] && (toks[k].id || toks[k].t === '.')) k++; if (toks[k]?.t === '(') k = m[k] + 1; continue }
        if (toks[k]?.id && JS_MODIFIERS.has(toks[k].t) && k + 1 < stop && (toks[k + 1].id || OPEN[toks[k + 1].t])) { k++; continue }
        break
      }
      if (toks[k]?.t === '...') k++
      if (k < stop) pattern(k, into)
      a = stop + 1
    }
  }
  // Whether element starts in the group (o, e) carry a type annotation: `x: T`, `x?: T`.
  const annotated = (o, e) => {
    for (let a = o + 1; a < e;) {
      let k = a
      while (toks[k]?.id && JS_MODIFIERS.has(toks[k].t)) k++
      if (toks[k]?.t === '...') k++
      if (toks[k]?.id && (toks[k + 1]?.t === ':' || (toks[k + 1]?.t === '?' && toks[k + 2]?.t === ':'))) return true
      while (a < e && toks[a].t !== ',') a = OPEN[toks[a].t] ? m[a] + 1 : a + 1
      a++
    }
    return false
  }
  // A function whose parameters are the group at o and body starts at b (a `{` or an arrow's expression).
  const fn = (start, o, b, name = -1) => {
    const close = toks[b]?.t === '{' ? m[b] : exprEnd(b) - 1
    const s = scope(start, close >= b ? tEnd(close) : end(b), 'fn')
    list.push(s)
    if (o >= 0) params(o, m[o], s)
    if (name >= 0) bind(name, s)
    return s
  }
  const claimed = new Set()
  for (let k = 0; k < toks.length; k++) {
    const { t, id } = toks[k], prev = toks[k - 1]
    if (prev && (prev.t === '.' || prev.t === '?.')) continue
    if (id && (t === 'const' || t === 'let' || t === 'var') && toks[k + 1] && (toks[k + 1].id || toks[k + 1].t === '{' || toks[k + 1].t === '[')) {
      const into = { kind: t === 'var' ? 'fn' : 'block', at: toks[k].i }
      for (let d = k + 1; ;) {
        d = pattern(d, into)
        if (toks[d]?.t === '!') d++
        if (toks[d]?.t === ':') d = typeEnd(d + 1, new Set(['=', ',', ';', 'of', 'in']))
        if (toks[d]?.t === '=') d = exprEnd(d + 1)
        if (toks[d]?.t !== ',') break
        d++
      }
      continue
    }
    if (id && (t === 'function' || t === 'class')) {
      const expr = !!prev && JS_EXPR_BEFORE.has(prev.t)
      let n = k + 1
      if (toks[n]?.t === '*') n++
      const named = toks[n]?.id && !(t === 'class' && (toks[n].t === 'extends' || toks[n].t === 'implements')) ? n : -1
      if (t === 'function') {
        let o = named >= 0 ? named + 1 : n
        if (toks[o]?.t === '<') { while (o < toks.length && toks[o].t !== '(') o++ }
        if (toks[o]?.t !== '(') continue
        const b = toks[m[o] + 1]?.t === ':' ? typeEnd(m[o] + 2, new Set(['{'])) : m[o] + 1
        if (toks[b]?.t !== '{') continue
        fn(toks[o].i, o, b, expr ? named : -1)
        if (!expr && named >= 0) bind(named, { kind: 'block', at: toks[k].i })
        claimed.add(o)
      } else if (named >= 0) {
        let b = named + 1
        while (b < toks.length && toks[b].t !== '{' && toks[b].t !== ';') b = toks[b].t === '(' || toks[b].t === '[' ? m[b] + 1 : b + 1
        if (toks[b]?.t !== '{') continue
        if (expr) { const s = scope(toks[b].i, tEnd(m[b]), 'block'); list.push(s); bind(named, s) } else bind(named, { kind: 'block', at: toks[k].i })
      }
      continue
    }
    if (t === '(') {
      if (claimed.has(k)) continue
      const e = m[k]
      const after = toks[e + 1]?.t
      // An arrow's parameters: `(…) =>`, `(…): T =>`.
      let arrow = after === '=>' ? e + 1 : -1
      let body = -1
      if (after === ':') {
        const r = typeEnd(e + 2, new Set(['=>', '{', ';', ',', '=']))
        if (toks[r]?.t === '=>') arrow = r
        else if (toks[r]?.t === '{') body = r
      } else if (after === '{') body = e + 1
      if (arrow >= 0) {
        claimed.add(arrow)
        const start = prev?.t === 'async' ? prev.i : toks[k].i
        fn(start, k, arrow + 1)
        continue
      }
      const head = prev?.t
      if (head === 'catch' && body >= 0) { const s = scope(toks[k].i, tEnd(m[body]), 'block'); list.push(s); params(k, e, s); continue }
      if (head === 'for') {
        const b = after === '{' ? e + 1 : -1
        const close = b >= 0 ? tEnd(m[b]) : end(exprEnd(e + 1))
        list.push(scope(toks[k].i, close, 'block'))
        continue
      }
      if (head === 'with') { const close = after === '{' ? tEnd(m[e + 1]) : end(exprEnd(e + 1)); const s = scope(toks[k].i, close, 'block'); s.doubt = true; list.push(s); continue }
      // A method or accessor: `name(…) {`, `[key](…) {`, `name<T>(…): R {`.
      if (body >= 0 && prev && ((prev.id && !JS_NOT_A_HEAD.has(prev.t)) || prev.t === ']' || prev.t === '>' || prev.t === '*')) { fn(toks[k].i, k, body); continue }
      // A signature with no body (an interface's method, an overload): its parameters are names, not reads.
      if (prev?.id && !JS_NOT_A_HEAD.has(prev.t) && annotated(k, e)) { const s = scope(toks[k].i, tEnd(e), 'fn'); list.push(s); params(k, e, s) }
      continue
    }
    if (t === '=>' && !claimed.has(k) && prev?.id) {
      const start = toks[k - 2]?.t === 'async' ? toks[k - 2].i : prev.i
      const s = scope(start, 0, 'fn')
      const close = toks[k + 1]?.t === '{' ? tEnd(m[k + 1]) : end(exprEnd(k + 1))
      s.end = close
      list.push(s)
      bind(k - 1, s)
      continue
    }
    if (t === '{') list.push(scope(toks[k].i, tEnd(m[k]), 'block'))
  }
  nest(root, list)
  for (const b of binds) {
    let s = b.into
    // A declaration binds in the scope its keyword stands in (not a pattern's braces); var in its function's.
    if (!s.binds) {
      const fn = s.kind === 'fn'
      s = innermost(root, s.at)
      if (fn) while (s.kind !== 'fn' && s.kind !== 'module') s = s.parent
    }
    if (s.kind !== 'module') s.binds.add(b.name)
  }
  return { root, sites }
}

const PY_AUGMENTED = new Set(['+=', '-=', '*=', '/=', '//=', '%=', '**=', '>>=', '<<=', '&=', '^=', '|=', '@='])

/**
 * The scopes of Python code (module, def, class, lambda, comprehension) and the offsets where a
 * name is bound. A comprehension's first iterable is a `hole`: it is read in the enclosing scope.
 */
function scopePy(code, toks, m, skip, lineOf) {
  const root = scope(0, code.length + 1, 'module')
  const list = [], sites = new Set()
  const tEnd = k => toks[k].i + toks[k].t.length
  const bind = (k, s) => { if (skip.has(lineOf(toks[k].i) + 1)) return; sites.add(toks[k].i); s.binds.add(toks[k].t) }
  const next = k => (OPEN[toks[k].t] ? m[k] + 1 : k + 1)
  // Logical lines: a line break at bracket level 0, not after a backslash.
  const lines = []
  for (let k = 0; k < toks.length;) {
    let e = next(k)
    while (e < toks.length && !(toks[e].nl && toks[e - 1].t !== '\\')) e = OPEN[toks[e].t] ? m[e] + 1 : e + 1
    // A bracket group spanning lines is skipped whole; a line break after it at level 0 ends the line.
    const nl = code.lastIndexOf('\n', toks[k].i)
    lines.push({ a: k, b: e, indent: toks[k].i - nl - 1 })
    k = e
  }
  const lineEnd = new Int32Array(toks.length)
  for (const l of lines) lineEnd.fill(l.b, l.a, l.b)
  // Names an assignment-like target binds (`a`, `a, b`, `(a, [b, *c])`), not attributes or subscripts.
  const targets = (a, b, s) => {
    for (let k = a; k < b;) {
      const t = toks[k]
      if (t.t === '(' || t.t === '[') {
        const p = toks[k - 1]
        if (k === a || [',', '(', '[', '*'].includes(p?.t) || p?.t === 'for' || p?.t === 'in') { targets(k + 1, m[k], s); k = m[k] + 1; continue }
        k = m[k] + 1; continue
      }
      if (t.id && !['in', 'not', 'and', 'or', 'is', 'if', 'else', 'None', 'True', 'False', 'async', 'await', 'lambda'].includes(t.t) && toks[k - 1]?.t !== '.') {
        const n = toks[k + 1]?.t
        if (n !== '.' && n !== '(' && n !== '[') bind(k, s)
      }
      k++
    }
  }
  // Lambdas and comprehensions anywhere: each its own scope, the comprehension's first iterable a hole.
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k].t
    if (t === 'lambda' && toks[k].id) {
      let colon = k + 1
      while (colon < toks.length && toks[colon].t !== ':') colon = next(colon)
      let e = colon + 1
      while (e < lineEnd[k] && !CLOSE.has(toks[e].t) && toks[e].t !== ',' && !(toks[e].t === 'for' && toks[e].id)) e = next(e)
      const s = scope(toks[k].i, e < toks.length ? toks[e].i : code.length, 'fn')
      list.push(s)
      for (let p = k + 1; p < colon; p = next(p)) if (toks[p].id && ['lambda', ',', '*', '**'].includes(toks[p - 1].t)) bind(p, s)
      continue
    }
    if (!OPEN[t]) continue
    const fors = []
    for (let p = k + 1; p < m[k]; p = next(p)) if (toks[p].t === 'for' && toks[p].id) fors.push(p)
    if (!fors.length) continue
    const s = scope(toks[k].i, tEnd(m[k]), 'comp')
    list.push(s)
    fors.forEach((f, j) => {
      let inn = f + 1
      while (inn < m[k] && toks[inn].t !== 'in') inn = next(inn)
      targets(f + 1, inn, s)
      if (j === 0) {
        let e = inn + 1
        while (e < m[k] && !(toks[e].id && (toks[e].t === 'for' || toks[e].t === 'if'))) e = next(e)
        if (e > inn + 1) list.push(scope(toks[inn + 1].i, tEnd(e - 1), 'hole'))
      }
    })
  }
  // Statements: def and class bodies by indentation, and what each statement binds in its scope.
  const stack = [{ s: root, indent: -1 }]
  const statement = (a, b, s) => {
    let k = a
    if (toks[k]?.t === 'async') k++
    const t = toks[k]?.t
    if (t === 'global' || t === 'nonlocal') { for (let p = k + 1; p < b; p++) if (toks[p].id) { sites.add(toks[p].i); (t === 'global' ? s.globals : s.nonlocals).add(toks[p].t) } return }
    // Walrus targets bind in the scope the statement is in (a comprehension's too).
    for (let p = a + 1; p < b; p++) if (toks[p].t === ':=' && toks[p - 1].id) bind(p - 1, s)
    if (t === 'for') { let inn = k + 1; while (inn < b && toks[inn].t !== 'in') inn = next(inn); targets(k + 1, inn, s); return }
    if (t === 'with' || t === 'except') { for (let p = k + 1; p < b; p = next(p)) if (toks[p].t === 'as' && toks[p + 1]) { if (OPEN[toks[p + 1].t]) targets(p + 2, m[p + 1], s); else if (toks[p + 1].id) bind(p + 1, s) } return }
    if (['if', 'elif', 'while', 'else', 'try', 'finally', 'return', 'del', 'assert', 'raise', 'pass', 'import', 'from', 'yield', 'match', 'case'].includes(t) && toks[k].id && !(['match', 'case'].includes(t) && ['=', '.', '('].includes(toks[k + 1]?.t))) return
    // Targets before each `=`, an annotation's `:`, or an augmented operator, at level 0.
    let from = k
    for (let p = k; p < b; p = next(p)) {
      const q = toks[p].t
      if (q === 'lambda') return
      if (q === '=' || PY_AUGMENTED.has(q)) { targets(from, p, s); from = p + 1; if (q !== '=') return }
      else if (q === ':' && from === k) { targets(k, p, s); return }
    }
  }
  // The `:` ending a compound statement's header (lambdas take their own), or -1.
  const headerColon = (a, b) => {
    let lambdas = 0
    for (let p = a; p < b; p = next(p)) {
      if (toks[p].t === 'lambda') lambdas++
      else if (toks[p].t === ':') { if (lambdas) lambdas--; else return p }
    }
    return -1
  }
  const COMPOUND = new Set(['if', 'elif', 'else', 'while', 'for', 'try', 'except', 'finally', 'with', 'def', 'class', 'async', 'match', 'case'])
  for (let j = 0; j < lines.length; j++) {
    const { a, b, indent } = lines[j]
    while (stack.length > 1 && indent <= stack.at(-1).indent) { const top = stack.pop(); top.s.end = tEnd(lines[j - 1].b - 1) }
    const s = stack.at(-1).s
    let k = a
    if (toks[k].t === '@') continue
    if (toks[k].t === 'async') k++
    const t = toks[k].t
    if ((t === 'def' || t === 'class') && toks[k + 1]?.id) {
      bind(k + 1, s)
      const colon = headerColon(k + 2, b)
      const open = toks[k + 2]?.t === '(' ? k + 2 : -1
      // Defaults, annotations and bases are read where the def or class stands; its scope starts at its colon.
      const inner = scope(toks[Math.max(colon, k + 1)].i, 0, t === 'def' ? 'fn' : 'class')
      list.push(inner)
      if (t === 'def' && open >= 0) for (let p = open + 1; p < m[open]; p = next(p)) if (toks[p].id && ['(', ',', '*', '**'].includes(toks[p - 1].t) && [',', ')', ':', '='].includes(toks[p + 1]?.t)) bind(p, inner)
      if (colon >= 0 && colon + 1 < b) { statement(colon + 1, b, inner); inner.end = tEnd(b - 1) } else stack.push({ s: inner, indent })
      continue
    }
    if ((t === 'match' || t === 'case') && soft(k, b)) {
      // The soft keyword is syntax, never a read of a name it spells; a case's pattern binds its captures.
      sites.add(toks[k].i)
      const colon = headerColon(k + 1, b)
      if (t === 'case') pattern(k + 1, colon, s)
      if (colon + 1 < b) for (const part of split(colon + 1, b)) statement(part[0], part[1], s)
      continue
    }
    if (COMPOUND.has(t) && toks[k].id) {
      const colon = headerColon(k, b)
      statement(a, colon < 0 ? b : colon, s)
      if (colon >= 0 && colon + 1 < b) for (const part of split(colon + 1, b)) statement(part[0], part[1], s)
      continue
    }
    for (const part of split(a, b)) statement(part[0], part[1], s)
  }
  while (stack.length > 1) stack.pop().s.end = code.length
  /**
   * Whether `match` or `case` at token k opens a statement (Python's soft keywords) rather than
   * naming something: a header ending in `:`, not an assignment, annotation, call or attribute of
   * the name. A match block's header is all its line holds; a case may carry its body after the colon.
   */
  function soft(k, b) {
    const n = toks[k + 1]?.t
    if (k + 1 >= b || ['=', '.', ':', ',', ')', ']', '}', ';'].includes(n) || PY_AUGMENTED.has(n)) return false
    const colon = headerColon(k + 1, b)
    if (colon < 0) return false
    // `match(x)` or `match[x]` before a colon with code after it is an annotated target, not a match block.
    return toks[k].t === 'case' || colon === b - 1
  }
  /**
   * A case's pattern, tokens a up to its guard (`if`) or colon c: a bare name is a capture (or the
   * name after `as`, `*` or `**`) and binds in scope s; a class pattern's class and a value pattern's
   * dotted name are read where they stand; a keyword pattern's name (`Point(x=0)`) is an attribute, no read.
   */
  function pattern(a, c, s) {
    let e = a
    while (e < c && !(toks[e].id && toks[e].t === 'if')) e = next(e)
    for (let p = a; p < e; p++) {
      const t = toks[p]
      if (!t.id || ['_', 'None', 'True', 'False', 'as'].includes(t.t) || toks[p - 1]?.t === '.') continue
      const n = toks[p + 1]?.t
      if (n === '.' || n === '(') continue
      if (n === '=') { sites.add(t.i); continue }
      bind(p, s)
    }
  }
  // Statements on one line separated by `;`.
  function split(a, b) {
    const out = []
    let from = a
    for (let p = a; p < b; p = next(p)) if (toks[p].t === ';') { out.push([from, p]); from = p + 1 }
    out.push([from, b])
    return out
  }
  nest(root, list.filter(s => s.end > s.start))
  return { root, sites }
}

/** The last analysis, for the next name looked up in the same file. */
let last = null

/**
 * The scope analysis of `code` (strings and comments blanked) in `lang` ('js' or 'py'), with lines
 * in `skip` (the imports) binding nothing. `resolve(name, at)` says what a read of `name` at offset
 * `at` reaches: 'import' (the file's own binding of it), 'local' (a scope binds it again), 'site'
 * (it is a binding, not a read) or 'unsure' (the scan cannot settle it: the brackets do not
 * balance, a JS `with`, or a Python module that binds the name again besides importing it).
 */
export function analyze(code, lang, skip, lineOf) {
  if (last && last.code === code && last.lang === lang) return last.out
  const toks = tokenize(code), m = pairs(toks)
  let out
  if (!m) out = { resolve: () => 'unsure' }
  else {
    const { root, sites } = (lang === 'py' ? scopePy : scopeJs)(code, toks, m, skip, lineOf)
    const resolve = (name, at) => {
      if (sites.has(at)) return 'site'
      let s = innermost(root, at), first = true
      while (s) {
        if (s.kind === 'module') return lang === 'py' && s.binds.has(name) ? 'unsure' : 'import'
        if (s.kind === 'hole') { s = s.parent.parent; first = false; continue }
        if (s.kind === 'class' && !first) { s = s.parent; continue }
        if (s.globals.has(name)) return root.binds.has(name) || s.binds.has(name) ? 'unsure' : 'import'
        if (s.binds.has(name) || s.nonlocals.has(name)) return 'local'
        if (s.doubt) return 'unsure'
        s = s.parent; first = false
      }
      return 'import'
    }
    out = { resolve }
  }
  last = { code, lang, out }
  return out
}
