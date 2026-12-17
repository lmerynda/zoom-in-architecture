import { relationsAcross } from './details'
import { relWord, type RelKind, type RelOrigin, type Tree } from './model'
import { pairCites, pairUp, routesOf, routeWords, unitRoute, type Route, type Unit } from './pairs'
import type { StrandCount, StrandRole } from './problems'

/**
 * Following a wire: an arrow is a place you can go into. Picked, it splits into the calls it
 * carries (one strand each, between its two cards); a strand picked becomes the two pieces of code
 * that make it, side by side, the wire still drawn between the cited lines. Back folds it up again:
 * strand, then calls, then the arrow on the map, the camera where it was.
 */

/**
 * A line some relation cites: a runtime link's evidence, or a use's own line in its file; `unsure`:
 * the scan could not settle which binding the line's name reaches, so it says where to look only.
 */
export interface Cite { path: string; line: number; code?: string; unsure?: true }

/**
 * One fact about how a call is known, in the order a reviewer weighs them: who says it exists (its
 * origin: written by hand, mapped by the agent, scanned from code, added by the trace), how many
 * lines cite it, and what the project's own tests showed of it.
 */
export type Provenance =
  | { key: RelOrigin }
  | { key: 'cited'; lines: number }
  | { key: 'observed' }
  | { key: 'unconfirmed' }
  | { key: 'outside'; traced: boolean }

/** A provenance fact as its badge and what the badge means. */
export function provenanceWords(p: Provenance): { label: string; title: string } {
  switch (p.key) {
    case 'authored': return { label: 'Hand-written', title: 'Written by hand in the model: no code was read for it, so no line backs it' }
    case 'mapped': return { label: 'Mapped', title: 'A link the mapping agent added; check its cited lines' }
    case 'scanned': return { label: 'Scanned', title: 'Read from the source itself: an import and its uses' }
    case 'trace': return { label: 'Added by the trace', title: 'No link on the map: a tested request touched this store where the code reading found no call' }
    case 'cited': return { label: `Cited · ${p.lines} line${p.lines === 1 ? '' : 's'}`, title: 'The lines that make it are one click away' }
    case 'observed': return { label: 'Observed in tests', title: 'The project\'s own tests ran it (the trace this map was published with)' }
    case 'unconfirmed': return { label: 'Not seen in tests', title: 'The trace watched this code and no test made this call' }
    case 'outside': return { label: 'Execution unconfirmed', title: p.traced ? 'It starts outside what the trace watched, so the run says nothing of it' : 'This map was not traced with the project\'s tests: nothing says whether it runs' }
  }
}

/**
 * What one end of an open call can show: a cited `line`; for a scanned use's far end, the
 * `declaration` of what it imports, looked up in that file's source once the caller's line says which
 * name it uses; a `file` with no line named on this end, and why; for a hand-written link, the
 * `endpoint` it names (the link itself is the evidence); or `nothing`, said at once with why.
 */
export type End =
  | { show: 'line'; cite: Cite }
  | { show: 'declaration'; path: string; names: string[] }
  | { show: 'file'; path: string; why: string }
  | { show: 'endpoint'; el: number }
  | { show: 'nothing'; why: string }

/**
 * Which declaration one cited caller line of a use reaches: the one `name` it uses, or `unknown`
 * with the names to choose from and why no single one is established (the line uses `none` of them
 * by name, uses `several`, could not be `unread`, or the scan was `unsure` the name there is the
 * import and not one the file binds itself). Only a `name` earns a line-to-line wire.
 */
export type Resolution =
  | { to: 'name'; name: string }
  | { to: 'unknown'; why: 'none' | 'several' | 'unread' | 'unsure'; names: string[] }

/** Files whose imported names are bindings: there `x.match` or `{ match: 1 }` is not the import. */
const BOUND = /\.([cm]?[jt]sx?|vue|svelte|py)$/

/**
 * Caller line `line` of file `path` with what is not code blanked: in JS and Python its strings,
 * template text (its `${…}` kept) and comments, so a name standing in them is not read as used.
 */
function codeOfLine(line: string, path: string): string {
  const py = path.endsWith('.py'), out = [...line]
  const blank = (a: number, b: number) => { for (let k = a; k < Math.min(b, out.length); k++) out[k] = ' ' }
  for (let i = 0; i < line.length;) {
    const c = line[i]
    if (py ? c === '#' : c === '/' && line[i + 1] === '/') { blank(i, line.length); break }
    if (!py && c === '/' && line[i + 1] === '*') { const e = line.indexOf('*/', i + 2); const j = e < 0 ? line.length : e + 2; blank(i, j); i = j; continue }
    if (c === '"' || c === "'" || (!py && c === '`')) {
      let j = i + 1, from = i
      while (j < line.length && line[j] !== c) {
        if (line[j] === '\\') { j += 2; continue }
        // A template's `${…}` is code: blank up to it, skip over it, carry on through the text.
        if (c === '`' && line[j] === '$' && line[j + 1] === '{') { blank(from, j + 2); let d = 1; j += 2; while (j < line.length && d) { if (line[j] === '{') d++; else if (line[j] === '}') d--; j++ } from = j - 1; continue }
        j++
      }
      blank(from, j + 1); i = j + 1; continue
    }
    i++
  }
  return out.join('')
}

/**
 * Whether caller line `line` of file `path` reads `name` as the bare name a file imports: in JS and
 * Python not a member (`text.match(`, `x?.match`), a key or label (`{ match: 1 }`), a target
 * (`match = 1`, `match =>`), nor in a string or comment. Elsewhere (Go's `store.Open`, a C# type) a
 * whole word is a use.
 */
export function readsName(line: string, name: string, path: string): boolean {
  const bound = BOUND.test(path), code = bound ? codeOfLine(line, path) : line
  for (const m of code.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/[$]/g, '\\$')}(?![\\p{L}\\p{N}_$])`, 'gu'))) {
    if (!bound) return true
    const pre = code.slice(0, m.index).trimEnd(), post = code.slice(m.index + name.length).trimStart()
    if (pre.endsWith('.') && !pre.endsWith('...')) continue
    if (/(?:^|[{,;])$/.test(pre) && /^\??:(?!:)/.test(post)) continue
    if (/^=(?!=)/.test(post)) continue
    return true
  }
  return false
}

/**
 * The names among `names` that caller line `line` of file `path` reads (null: the line could not be
 * read). A line that reads none of them as the bare name (a string's `.match(`, a key) establishes
 * none, even where the use imports one name: the scan's citation is lexical, and a declaration the
 * line does not reach is offered to pick, never wired as its destination. A line the scan marked
 * `unsure` establishes none either: the name it reads there may be one the file binds itself.
 */
export function resolveUse(line: string | null, names: string[], path: string, unsure = false): Resolution {
  const used = line == null ? [] : names.filter(n => readsName(line, n, path))
  if (unsure) return { to: 'unknown', why: 'unsure', names: used.length ? used : names }
  if (line == null) return names.length === 1 ? { to: 'name', name: names[0] } : { to: 'unknown', why: 'unread', names }
  if (used.length === 1) return { to: 'name', name: used[0] }
  return used.length ? { to: 'unknown', why: 'several', names: used } : { to: 'unknown', why: 'none', names }
}

/**
 * What side `side` of call x shows: its `at`-th cited line; none (null) on an end that cites lines
 * is a unit of one line the other end does not answer, and this end says so.
 */
export function endOf(tree: Tree, x: Strand, side: 'near' | 'far', at: number | null = 0): End {
  const cite = at == null ? undefined : x[side][at]
  if (cite) return { show: 'line', cite }
  const file = tree.els[side === 'near' ? x.from : x.to].metadata?.path
  if (at == null && x[side].length) {
    const why = x.through ? (side === 'near' ? 'Unmatched: no write cited on this end makes what the other end reads.' : 'Unmatched: no read cited on this end takes what the other end writes.')
      : side === 'near' ? 'Unmatched: no request cited on this end asks for the route the other end serves.' : 'Unmatched: no handler cited on this end serves the other end’s request.'
    return file ? { show: 'file', path: file, why } : { show: 'nothing', why }
  }
  if (x.origin === 'authored') return { show: 'endpoint', el: side === 'near' ? x.from : x.to }
  if (file && side === 'far' && x.origin === 'scanned') return { show: 'declaration', path: file, names: x.names }
  const why = x.origin === 'trace' ? observedWhy(tree, x)
    : x.kind !== 'runtime' ? 'The mapping agent drew this link without citing a line on this end.'
      : side === 'near' && !x.through && x.far.length ? 'No cited line on this end makes this request: the map links the two, and only the handler’s line is cited.'
        : x[side === 'near' ? 'far' : 'near'].length ? 'No line is cited on this end: the map names the link, and the other end’s line makes it.'
        : 'The map names this link without citing a line on either end.'
  return file ? { show: 'file', path: file, why } : { show: 'nothing', why }
}

/** A trace-only link's account of itself: what the tests saw, and that no source location makes it. */
function observedWhy(tree: Tree, x: Strand) {
  const what = tree.relTables[x.k] || 'store activity', n = tree.relSeen[x.k]
  return `Tests observed this request's store activity (${what}${n ? `, in ${n} request${n === 1 ? '' : 's'}` : ''}). The map has no source location for the call.`
}

/** One relation an arrow carries, oriented along the arrow: `dir` 1 runs from its first card to its second. */
export interface Strand {
  k: number
  from: number
  to: number
  dir: 1 | -1
  kind: RelKind
  /** Who says it exists, and what it is in a word ("call at runtime", "hand-written link"). */
  origin: RelOrigin
  word: string
  via: string
  /**
   * What a hand-off passes on ("models/*.json"): the near end writes it and the far end reads it
   * later, so its ends are a writer and a reader, not a call and what answers it. '' for a call.
   */
  through: string
  /** What it names or says: the map link's title, or the names a use imports. */
  title: string
  /** Lines cited in the card the call leaves, and in the card it reaches. */
  near: Cite[]
  far: Cite[]
  /**
   * What the reader steps through, one at a time: for a runtime link each request with the handler
   * that serves its route (each write with the read of the same artifact), then each line nothing on
   * the other end matches, alone; for a use, each of its lines (pairUp).
   */
  units: Unit[]
  /** Names a use in code imports, to find where the far file declares them. */
  names: string[]
  provenance: Provenance[]
  /** Followed from an open problem: how its rule counts this call (flagged, counted, left out); null otherwise. */
  count: StrandCount | null
}

const pathOf = (at: string) => at.replace(/:\d+(-\d+)?$/, '')

/** The card under `root` (or root itself) showing file `path`; -1 when none. */
function cardIn(tree: Tree, root: number, path: string): number {
  for (let i = 1; i < tree.size; i++) if (tree.els[i].metadata?.path === path && (i === root || tree.isAncestor(root, i))) return i
  return -1
}

/** A path's first folder ('' for a file at the root). */
const topFolder = (p: string) => (p.includes('/') ? p.slice(0, p.indexOf('/')) : '')

/**
 * Which end a line cited in a file neither end's cards show belongs to, by where the files are: the
 * end whose files share its first folder while the other's do not; where neither's do, the end that
 * shows no file at all (a caller drawn as one card, as the Requests view draws the dev tools), its
 * files being elsewhere. Null when that does not settle it: what the line does decides (strands).
 */
function ownerOf(tree: Tree, path: string, near: number, far: number): 'near' | 'far' | null {
  const top = topFolder(path)
  const files = (root: number) => { const out: string[] = []; for (let i = 1; i < tree.size; i++) { const p = tree.els[i].metadata?.path; if (p && (i === root || tree.isAncestor(root, i))) out.push(p) } return out }
  const a = files(near), b = files(far)
  const shares = (fs: string[]) => fs.some(p => topFolder(p) === top)
  if (shares(a) !== shares(b)) return shares(a) ? 'near' : 'far'
  if (!shares(a) && !a.length !== !b.length) return a.length ? 'far' : 'near'
  return null
}

/** What backs relation k (Provenance): who says it exists, its cited lines, what the tests showed. */
export function provenanceOf(tree: Tree, k: number): Provenance[] {
  const out: Provenance[] = [{ key: tree.relOrigin[k] }]
  const lines = (tree.relEvidence[k] ?? []).filter(ev => ev.code != null).length + tree.relLines[k].length
  if (lines) out.push({ key: 'cited', lines })
  if (tree.relSeen[k]) out.push({ key: 'observed' })
  else if (tree.relTraceable[k]) out.push({ key: 'unconfirmed' })
  else if (tree.relKind[k] === 'runtime') out.push({ key: 'outside', traced: !!tree.traced })
  return out
}

/**
 * The calls an arrow between cards s and t carries, as strands along it: runtime links first (the
 * ones a reviewer checks), then uses in code, heaviest file first; each with its cited lines split
 * by the end they are in. A runtime link cites both ends where its evidence does (the fetch and the
 * route it reaches); a use cites its own lines, and its far end is where the names it imports live.
 * Followed from a problem (`counts`), its flagged calls lead, then those its rule counts, then those it leaves out.
 */
export function strands(tree: Tree, s: number, t: number, rels: number[], counts: ReadonlyMap<number, StrandCount> | null = null): Strand[] {
  const inside = (root: number, n: number) => n === root || tree.isAncestor(root, n)
  const order = { runtime: 0, code: 1, types: 2 }
  const out = rels.map((k): Strand => {
    const a = tree.rels[k * 2], b = tree.rels[k * 2 + 1]
    const dir: 1 | -1 = inside(s, a) ? 1 : -1
    const [nearCard, farCard] = dir === 1 ? [s, t] : [t, s]
    const near: Cite[] = [], far: Cite[] = []
    const fromPath = tree.els[a].metadata?.path
    const unsure = new Set(tree.relUnsure[k])
    if (fromPath) for (const line of tree.relLines[k]) near.push({ path: fromPath, line, ...(unsure.has(line) ? { unsure: true as const } : {}) })
    const kind = tree.relKind[k], loose: Cite[] = []
    for (const ev of tree.relEvidence[k] ?? []) {
      if (ev.code == null) continue
      const path = pathOf(ev.at), cite = { path, line: ev.line, code: ev.code }
      if (cardIn(tree, farCard, path) > 0 && cardIn(tree, nearCard, path) < 0) far.push(cite)
      else if (cardIn(tree, nearCard, path) > 0) near.push(cite)
      else loose.push(cite)
    }
    // A line in a file the map shows nowhere: its side is the end that holds its file, where the files
    // say (ownerOf). Else (the dev server's config) what the line does: the caller's where it makes a
    // request, the far end's where it serves one or says neither.
    const through = tree.relThrough[k]
    for (const c of loose) {
      const side = (kind === 'runtime' ? ownerOf(tree, c.path, nearCard, farCard) : null) ?? (kind === 'runtime' && !through && routesOf([c]).routes[0]?.role !== 'call' ? 'far' : 'near')
      ;(side === 'near' ? near : far).push(c)
    }
    // A runtime link's unit is a matched pair (a request and its handler, a write and its read); a use's, each of its lines.
    const units = kind === 'runtime' ? pairCites(near, far) : pairUp(near.map(() => null), [])
    return { k, from: a, to: b, dir, kind, origin: tree.relOrigin[k], word: relWord(tree, k), via: tree.relVia[k], through, title: tree.relTitles[k] || `${tree.els[a].title} → ${tree.els[b].title}`, near, far, units, names: tree.relNames[k], provenance: provenanceOf(tree, k), count: counts?.get(k) ?? null }
  })
  const role = (x: Strand) => (x.count ? ROLE_ORDER[x.count.role] : 0)
  // A call cited on both ends (what calls and what answers) is the best evidence: it leads its kind.
  // A hand-off comes after the calls: a file written then read is not a request and its answer.
  const both = (x: Strand) => (x.near.length && x.far.length ? 0 : 1)
  return out.sort((x, y) => role(x) - role(y) || order[x.kind] - order[y.kind] || Number(!!x.through) - Number(!!y.through) || both(x) - both(y) || (y.near.length + y.far.length) - (x.near.length + x.far.length) || tree.els[x.from].title.localeCompare(tree.els[y.from].title))
}

const ROLE_ORDER: Record<StrandRole, number> = { flagged: 0, counted: 1, excluded: 2 }

/**
 * Of a use's cited lines in its own file, the one that best shows the dependency is real: the first
 * that uses a name imported as a value, not one imported as `type` only, the import line itself
 * aside (counted from 0). 0 when no line says more, or the source names no type-only import.
 */
export function telling(source: string, cites: readonly Cite[], names: readonly string[]): number {
  const lines = source.replace(/\r/g, '').split('\n')
  const esc = (n: string) => n.replace(/[$]/g, '\\$')
  const typeOnly = new Set(names.filter(n => new RegExp(`[{,]\\s*type\\s+${esc(n)}(?![\\p{L}\\p{N}_$])`, 'u').test(source)))
  if (!typeOnly.size) return 0
  for (const [j, c] of cites.entries()) {
    const text = lines[c.line - 1]
    if (text == null || /^\s*import\b/.test(text)) continue
    const r = resolveUse(text, [...names], c.path, c.unsure)
    if (r.to === 'name' && !typeOnly.has(r.name)) return j
  }
  return 0
}

/**
 * The line in a file's source that declares `name` (1-based), 0 when it says none: a function,
 * class, interface, type, enum, struct, const/let/var, def or fn of that name, exported or not.
 */
export function declLine(source: string, name: string): number {
  // A name ends where an identifier character does not follow, in any script (\b is ASCII-only).
  const n = name.replace(/[$]/g, '\\$'), end = '(?![\\p{L}\\p{N}_$])'
  const decl = new RegExp(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:public\\s+|private\\s+|protected\\s+|internal\\s+|static\\s+|abstract\\s+|sealed\\s+|async\\s+|pub(?:\\([^)]*\\))?\\s+)*(?:function\\*?|class|interface|type|enum|struct|record|trait|const|let|var|def|fn|func|object)\\s+${n}${end}`, 'u')
  const lines = source.replace(/\r/g, '').split('\n')
  for (let i = 0; i < lines.length; i++) if (decl.test(lines[i])) return i + 1
  // `export { a as name }` and Go's `func (r *T) Name(`.
  const loose = new RegExp(`(?:\\bas\\s+${n}${end}|^func\\s+\\([^)]*\\)\\s+${n}\\s*\\()`, 'u')
  for (let i = 0; i < lines.length; i++) if (loose.test(lines[i])) return i + 1
  return 0
}

/**
 * A cited line as a link names it: the evidence itself, not its place in a list. `line` is where it
 * stood when the link was made; `mark` a fingerprint of what it said (lineMark), null where its text
 * was not here to read, so that only its line number names it.
 */
export interface CiteKey { line: number; mark: string | null }

/**
 * Which cited line each side of an open call shows, by the line itself (null: the side's first, or
 * a side that cites none); and `name`, the name the reader chose for the far end to look up where
 * the caller's line does not establish one (null: none chosen).
 */
export interface Pick { near: CiteKey | null; far: CiteKey | null; name: string | null }

/** The first citation of each side, no name chosen. */
export const FIRST: Readonly<Pick> = Object.freeze({ near: null, far: null, name: null })

/**
 * A line's fingerprint: four base-36 characters hashed (FNV-1a) from what it says, its spacing
 * aside, so it survives the line moving or being re-indented, and changes when its code does.
 */
export function lineMark(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim()
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(36).padStart(4, '0').slice(-4)
}

/** A cited line's key: where it stands, and what it says where its text is known. */
export const citeKey = (line: number, text: string | null): CiteKey => ({ line, mark: text == null ? null : lineMark(text) })

/**
 * Which of a side's cited lines (each its line number and text, null where unread) a link's key
 * names: one saying the same thing, the nearest to where it stood when several do; with no
 * fingerprint, the line at the same number. -1 when none is that evidence any more.
 */
export function findCite(cites: { line: number; text: string | null }[], key: CiteKey): number {
  let best = -1
  cites.forEach((c, j) => {
    const same = key.mark == null ? c.line === key.line : c.text != null && lineMark(c.text) === key.mark
    if (same && (best < 0 || Math.abs(c.line - key.line) < Math.abs(cites[best].line - key.line))) best = j
  })
  return best
}

/**
 * The name a far end looks up of those its caller line leaves open: the reader's choice while it is
 * still one of them, else none (a line that establishes its name, or a choice the map no longer offers).
 */
export function chosenOf(r: Resolution, name: string | null): string | null {
  return r.to === 'unknown' && name != null && r.names.includes(name) ? name : null
}

/**
 * The wire view's state, by ids (stable across a live update), for the browser's history: the open
 * strand by its words (strandWords) and the citation it shows.
 */
export interface WireState { s: string; t: string; call: string | null; pick: Pick }

/** A title as a strand's words carry it: its tildes and percents escaped, so the words split on `~`. */
const titleWord = (t: string) => t.replace(/%/g, '%25').replace(/~/g, '%7E')
const titleOf = (w: string) => w.replace(/%7E/gi, '~').replace(/%25/g, '%')

/**
 * Relation k as an address names it, by what it is rather than where it stands in the map's list,
 * so that it is the same strand in another version of the map: `source~target~kind`; with its title
 * after that when another relation has the same two ends and kind (two independently made calls
 * between one pair), and with its ordinal among them, from 1, only when even the title is shared.
 */
export function strandWords(tree: Tree, k: number): string {
  const a = tree.rels[k * 2], b = tree.rels[k * 2 + 1], kind = tree.relKind[k], title = tree.relTitles[k] ?? ''
  const base = `${tree.els[a].id}~${tree.els[b].id}~${kind}`
  const same: number[] = []
  for (let j = 0; j < tree.relKind.length; j++) if (tree.rels[j * 2] === a && tree.rels[j * 2 + 1] === b && tree.relKind[j] === kind) same.push(j)
  if (same.length < 2) return base
  const twins = same.filter(j => (tree.relTitles[j] ?? '') === title)
  return `${base}~${titleWord(title)}${twins.length > 1 ? `~${twins.indexOf(k) + 1}` : ''}`
}

/**
 * The relation an address's strand words name: `k`; or why there is none, `gone` when no relation
 * with those ends, kind (and title) is left, `unclear` when the words no longer tell one of them
 * from the others; with the title the words named, to say what was lost.
 */
export type StrandFound = { k: number } | { missing: 'gone' | 'unclear'; title: string | null }
export function findStrand(tree: Tree, words: string): StrandFound {
  const [a, b, kind, tw, nw] = words.split('~')
  const title = tw == null ? null : titleOf(tw)
  const s = tree.byId.get(a ?? ''), t = tree.byId.get(b ?? '')
  const hits: number[] = []
  if (s != null && t != null) for (let j = 0; j < tree.relKind.length; j++) {
    if (tree.rels[j * 2] === s && tree.rels[j * 2 + 1] === t && tree.relKind[j] === kind && (title == null || (tree.relTitles[j] ?? '') === title)) hits.push(j)
  }
  const missing = (): StrandFound => ({ missing: hits.length ? 'unclear' : 'gone', title })
  if (nw == null) return hits.length === 1 ? { k: hits[0] } : missing()
  const n = /^[1-9]\d{0,5}$/.test(nw) ? Number(nw) : 0
  // Twins (one title, one pair, one kind) told apart by their order in the map.
  return n >= 1 && n <= hits.length ? { k: hits[n - 1] } : missing()
}

/** A strand an address named that the wire does not have: its words, and why it is missing. */
export interface Gone { words: string; missing: 'gone' | 'unclear'; title: string | null }

/**
 * What the list of strands says over itself when the strand a link named is missing: that strand,
 * by its title where the link said it, and that none other was opened in its place. Not the note
 * for changed evidence: this strand itself is what is not here.
 */
export function goneNote(g: Gone, a: string, b: string, n: number): string {
  const named = g.title ? `The strand this link named, “${g.title}”,` : 'The strand this link named'
  const what = g.missing === 'gone' ? `${named} is no longer between ${a} and ${b}.` : `${named} can no longer be told apart: several strands between ${a} and ${b} match it now.`
  return n < 1 ? what : `${what} No other strand was opened in its place: ${n === 1 ? 'the one here is another' : `pick one of the ${n} here`}.`
}

/** A name as an address may carry it: an identifier, in any script. */
const NAME = /^[\p{L}\p{N}_$]{1,120}$/u

/**
 * A pick in the address: `near~far`, each side its cited line as `line.mark` (the line alone where
 * its text was not read, `-` for none), then `~name` when one is chosen; null when it names nothing.
 */
export function citeWords(p: Pick): string | null {
  const side = (k: CiteKey | null) => (k ? `${k.line}${k.mark ? `.${k.mark}` : ''}` : '-')
  return p.near || p.far || p.name ? `${side(p.near)}~${side(p.far)}${p.name ? `~${p.name}` : ''}` : null
}
/** The pick an address's `cite` names: a side it cannot read names no line, a name it cannot read is no name. */
export function citeFromWords(w: string | null): Pick {
  const [a, b, n] = (w ?? '').split('~')
  const key = (x?: string): CiteKey | null => {
    const m = /^(\d{1,7})(?:\.([0-9a-z]{4}))?$/.exec(x ?? '')
    return m && Number(m[1]) >= 1 ? { line: Number(m[1]), mark: m[2] ?? null } : null
  }
  return { near: key(a), far: key(b), name: n && NAME.test(n) ? n : null }
}

export interface WireHost {
  tree: () => Tree
  /** The screen rect the overlay may cover, as [left, top, right, bottom] in client px. */
  frame: () => [number, number, number, number]
  /** Card i's rect on screen now, as [x, y, w, h], to grow from and fold back into. */
  rectOf: (i: number) => [number, number, number, number]
  /** A file's lines as markup (numbers, colours, cited lines), or null when its source is not here. */
  lines: (path: string) => Promise<{ html: string[]; text: string } | null>
  read: (path: string, line: number) => void
  go: (card: number) => void
  /** The state changed by the reader's own pick: the page records it as a place. */
  onChange: (from: WireState | null, to: WireState | null) => void
  /** Another citation of the open call shown: the page's current place says so, without adding one. */
  onCite: () => void
  /** Folded all the way back: the arrow on the map, between cards s and t, is the selection again. */
  onClose: (s: number, t: number) => void
  /** How an open problem between cards s and t counts each of `rels`, when the wire is that problem's; null otherwise. */
  lens?: (s: number, t: number, rels: number[]) => ReadonlyMap<number, StrandCount> | null
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}
const SVG = 'http://www.w3.org/2000/svg'
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
/** How much of a long choice of names shows before it scrolls: about three rows of them. */
const CHOOSE_ROWS = 110

/** Past this many names a far end's choice of them has a filter. */
const FILTER_FROM = 6

/** The names a filter leaves, in their order: those that start with it first, then those that hold it, case aside. */
export function matchNames(names: string[], q: string): string[] {
  const w = q.trim().toLowerCase()
  if (!w) return names
  const at = names.map(n => n.toLowerCase().indexOf(w))
  return [...names.filter((_, j) => at[j] === 0), ...names.filter((_, j) => at[j] > 0)]
}

/** Names as a sentence says them: each of a few, or how many of many. */
export function nameList(names: string[]): string {
  return names.length <= 4 ? names.join(', ') : `${names.length} of the names it imports`
}

/** Lines of code shown around a cited line on each side. */
const CONTEXT = 6

type Shown = { s: number; t: number; call: number | null }
const sameWire = (a: Shown, b: Shown) => a.s === b.s && a.t === b.t

/**
 * The strand keyboard focus returns to when the list of calls is drawn: the call just left, when
 * the list comes back from it on the same wire; none (the first strand) for a fresh list.
 */
export function returnStrand(was: Shown | null, now: Shown): number | null {
  return now.call == null && was && sameWire(was, now) && was.call != null ? was.call : null
}

/**
 * The overlay over the map that holds a followed wire. It covers the free frame (left of a wide
 * screen's panel, above a phone's sheet), grows out of the two cards and folds back into them.
 */
export class WireView {
  readonly root = el('section', 'wire')
  private s = -1
  private t = -1
  private list: Strand[] = []
  private call: number | null = null
  /** The unit of the open call's evidence shown (Strand.units, counted from 0): a matched pair, or one line alone; and the name chosen. */
  private pick: { unit: number; name: string | null } = { unit: 0, name: null }
  /** The cited lines a link or a place names, until the call's source is read to find them (settle). */
  private want: { near: CiteKey | null; far: CiteKey | null } | null = null
  /** A side whose named line is no longer among the call's citations: the key it named, said in its pane and kept in the address. */
  private lost: { near: CiteKey | null; far: CiteKey | null } = { near: null, far: null }
  /** The strand a link or a place named that this map no longer has (or no longer tells apart): its words, said over the list and kept in the address. */
  private gone: Gone | null = null
  /** Each file's lines as read, for what an uncopied cited line says (null: not uploaded); for one model version. */
  private texts = new Map<string, string[] | null>()
  private textsOf: Tree | null = null
  /** The chosen name's chip was pressed: its names are open to choose another. */
  private choosing = false
  private drawn = 0
  /**
   * What was drawn last (which wire, which call) and, while the list of calls was up, how far its
   * scrollers had scrolled: coming back from a call to the list lands on that call's strand, where it was.
   */
  private shown: { s: number; t: number; call: number | null; scroll: number[] } | null = null
  /** Counts folds: a wire opened again while one folds up (Back to it) keeps the fold from hiding it. */
  private folds = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  /** What a first visit's coach says about the step on screen, on a line of the wire's own head: never over the evidence. */
  private lesson: { text: string; key: string } | null = null

  constructor(private host: WireHost) {
    this.root.hidden = true
    // A region, not a dialog: the map's keys (Esc a step back, Backspace, search) still work from inside it.
    this.root.setAttribute('role', 'region')
    document.body.append(this.root)
    // Any press or key ends a transition at once: motion never stands between the reader and the next step.
    for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, () => this.finish(), true)
    addEventListener('resize', () => { if (this.isOpen) this.render(false) })
    // A pane's code scrolled sideways or down moves its cited line: the wire follows it.
    this.root.addEventListener('scroll', () => { if (this.isOpen) this.redraw(this.drawn) }, true)
  }

  get isOpen() { return !this.root.hidden }

  /**
   * Fits the overlay to the map's free frame as it is now (a sheet folded after the wire opened, a
   * panel moved): the same frame however the wire was reached. Redrawn whole only when it changes
   * between side by side and stacked, else its wires are drawn again where the boxes now are.
   */
  place() {
    if (!this.isOpen) return
    const was = this.root.classList.contains('narrow')
    if (this.fit() !== was) return this.render(false)
    this.centre()
    this.redraw(this.drawn)
  }

  /** Sizes the overlay to the free frame; whether that frame is narrow (the ends stack). */
  private fit() {
    const [l, top, r, b] = this.host.frame()
    Object.assign(this.root.style, { left: `${l}px`, top: `${top}px`, width: `${Math.max(240, r - l)}px`, height: `${Math.max(200, b - top)}px` })
    const narrow = r - l < 720
    this.root.classList.toggle('narrow', narrow)
    // A short frame (200% zoom) keeps each pane to its head and code, so both cited lines fit at once.
    this.root.classList.toggle('short', b - top < 480)
    return narrow
  }

  get state(): WireState | null {
    if (!this.isOpen) return null
    const tree = this.host.tree()
    const x = this.call == null ? null : this.list[this.call]
    if (!x) return { s: tree.els[this.s].id, t: tree.els[this.t].id, call: this.gone?.words ?? null, pick: { ...FIRST } }
    // Each side's line by what it says: the one a link names while it is being found, or named and gone, else the one shown.
    const side = (k: 'near' | 'far') => {
      if (this.want) return this.want[k]
      const at = this.unitOf(x)[k], c = at == null ? null : x[k][at]
      return this.lost[k] ?? (c ? citeKey(c.line, this.textOf(c)) : null)
    }
    return { s: tree.els[this.s].id, t: tree.els[this.t].id, call: strandWords(tree, x.k), pick: { near: side('near'), far: side('far'), name: this.pick.name } }
  }

  /** The unit of call x's evidence shown. */
  private unitOf(x: Strand): Unit { return x.units[this.pick.unit] ?? x.units[0] }

  /** What a cited line says: the copy the map holds, else its file's line as read; null while unread or not uploaded. */
  private textOf(c: Cite): string | null {
    return c.code ?? this.texts.get(c.path)?.[c.line - 1] ?? null
  }

  /** Reads the files of call x's cited lines that the map holds no copy of; whether any was new. */
  private async readTexts(x: Strand): Promise<boolean> {
    let fresh = false
    for (const c of [...x.near, ...x.far]) {
      if (c.code != null || this.texts.has(c.path)) continue
      const src = await this.host.lines(c.path)
      this.texts.set(c.path, src ? src.text.replace(/\r/g, '').split('\n') : null)
      fresh = true
    }
    return fresh
  }

  /**
   * Finds the lines a link names among call x's citations, once their source is read: each side
   * shows its line wherever it now stands; one no citation says any more is kept as `lost`, its
   * pane saying the evidence changed and showing the first instead.
   */
  private async settle(x: Strand, gen: number) {
    await this.readTexts(x)
    const want = this.want
    if (gen !== this.drawn || !want || !this.isOpen) return
    const at = { near: -1, far: -1 }
    for (const side of ['near', 'far'] as const) {
      const key = want[side]
      at[side] = key ? findCite(x[side].map(c => ({ line: c.line, text: this.textOf(c) })), key) : -1
      this.lost[side] = key && at[side] < 0 ? key : null
    }
    this.pick.unit = unitNamed(x.units, want.near ? at.near : null, want.far ? at.far : null)
    this.want = null
    this.render(false)
    this.host.onCite()
  }
  /** The two cards of the open wire. */
  get ends(): [number, number] | null { return this.isOpen ? [this.s, this.t] : null }

  /**
   * Opens the wire between cards s and t, carrying `rels`, split into its calls; `call` opens one at
   * once (a relation index), on citations `pick`. `gone`: the strand a link named that is not here,
   * said over the list of strands instead of opening another in its place.
   */
  open(s: number, t: number, rels: number[], call: number | null = null, record = true, pick: Pick = FIRST, gone: Gone | null = null) {
    const before = this.state
    const tree = this.host.tree()
    const grow = !this.isOpen
    this.s = s; this.t = t
    this.list = strands(tree, s, t, rels, this.host.lens?.(s, t, rels) ?? null)
    this.call = call == null ? null : Math.max(0, this.list.findIndex(x => x.k === call))
    if (this.call != null && this.call < 0) this.call = null
    this.choosing = false
    this.gone = this.call == null ? gone : null
    // A wire of one call has nothing to choose between: it opens on its code (not when a link named another).
    if (this.call == null && this.list.length === 1 && !this.gone) this.call = 0
    // Another model version: what its files say is read again.
    if (this.textsOf !== tree) { this.texts.clear(); this.textsOf = tree }
    const x = this.call == null ? null : this.list[this.call]
    // The lines named are found by what they say once the call's source is read (settle); until then each side shows its first.
    // A chosen name the call does not import is no choice; the caller's line, once read, settles the rest (fill).
    this.pick = { unit: 0, name: x && pick.name != null && x.names.includes(pick.name) ? pick.name : null }
    this.want = x && (pick.near || pick.far) ? { near: pick.near, far: pick.far } : null
    this.lost = { near: null, far: null }
    this.folds++
    this.root.classList.remove('closing')
    this.root.hidden = false
    this.render(grow)
    if (record) this.host.onChange(before, this.state)
  }

  /**
   * The open wire's calls read again through the page's problem lens (a problem set back after its
   * wire, or put away): the same calls, ordered and marked as the problem counts them, the open one kept.
   */
  relens() {
    if (!this.isOpen) return
    const rels = this.list.map(x => x.k), counts = this.host.lens?.(this.s, this.t, rels) ?? null
    if (this.list.every(x => (x.count?.role ?? null) === (counts?.get(x.k)?.role ?? null))) return
    const k = this.call == null ? null : this.list[this.call].k
    this.list = strands(this.host.tree(), this.s, this.t, rels, counts)
    if (k != null) this.call = this.list.findIndex(x => x.k === k)
    this.render(false)
  }

  /** One step back: a call to the list of calls (when there is a choice), the list to the map. False when closed. */
  back(record = true): boolean {
    if (!this.isOpen) return false
    const before = this.state
    if (this.call != null && this.list.length > 1) { this.call = null; this.render(false, 'unpair') }
    else this.close(false)
    if (record) this.host.onChange(before, this.state)
    return true
  }

  /** Folds back into the cards and hides; the page's arrow stays picked. */
  close(record = true) {
    if (!this.isOpen) return
    const before = this.state
    const fold = ++this.folds
    const done = () => { if (fold !== this.folds) return; this.root.hidden = true; this.root.replaceChildren(); this.shown = null; this.lesson = null; this.host.onClose(this.s, this.t) }
    const ends = [...this.root.querySelectorAll<HTMLElement>('.w-end, .w-pane')]
    if (this.reduced.matches || !ends.length) done()
    else {
      const [a, b] = [this.host.rectOf(this.s), this.host.rectOf(this.t)]
      const anims = ends.map((e, j) => e.animate([{ transform: 'none', opacity: 1 }, { transform: flip(e.getBoundingClientRect(), j === 0 ? a : b), opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }))
      this.root.querySelector('.w-mid')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' })
      this.root.classList.add('closing')
      void Promise.all(anims.map(x => x.finished.catch(() => {}))).then(() => { if (fold === this.folds) this.root.classList.remove('closing'); done() })
    }
    if (record) this.host.onChange(before, null)
  }

  /** Sets the view to a recorded state (Back and Forward), without recording. */
  restore(st: WireState | null) {
    const tree = this.host.tree()
    if (!st) { if (this.isOpen) this.close(false); return }
    const s = tree.byId.get(st.s) ?? -1, t = tree.byId.get(st.t) ?? -1
    if (s < 0 || t < 0) return
    const rels = relationsAcross(tree, s, t)
    // The strand by what it is, found before its citations are looked for: said when it is not here.
    const found = st.call == null ? null : findStrand(tree, st.call)
    if (found && 'k' in found && rels.includes(found.k)) return this.open(s, t, rels, found.k, false, st.pick)
    this.open(s, t, rels, null, false, FIRST, found && st.call ? { words: st.call, ...('k' in found ? { missing: 'gone' as const, title: tree.relTitles[found.k] ?? null } : found) } : null)
  }

  /**
   * The coach's word on the step shown (a first visit's followed link), said in the wire's head on a
   * line of its own, under the way back and the trail, where it takes room from the panes instead of
   * standing over their highlighted lines; null takes it away. Kept across steps until said again.
   */
  teach(text: string | null, key = '') {
    this.lesson = text ? { text, key } : null
    if (!this.isOpen) return
    const head = this.root.querySelector<HTMLElement>('.w-head')
    head?.querySelector('.w-lesson')?.remove()
    if (this.lesson && head) head.append(this.lessonLine(this.lesson))
    // The panes lost or won room: each cited line is set back in the middle of what shows, the wires drawn again.
    this.centre()
    this.redraw(this.drawn)
  }

  private lessonLine(l: { text: string; key: string }) {
    const p = el('p', 'w-lesson', l.text)
    p.setAttribute('role', 'status')
    if (l.key) p.append(el('span', 'sr-only', '. '), el('kbd', '', l.key))
    return p
  }

  /** Ends every transition under way, landing on its end state. */
  private finish() { for (const a of this.root.getAnimations({ subtree: true })) a.finish() }

  private pickCall(j: number) {
    const before = this.state
    const x = this.list[j]
    const settle = (near: number) => {
      this.call = j
      this.gone = null
      this.pick = { unit: Math.max(0, x.units.findIndex(u => u.near === near)), name: null }
      this.want = null
      this.lost = { near: null, far: null }
      this.choosing = false
      this.render(false, 'pair')
      this.host.onChange(before, this.state)
    }
    // A flagged use opens on the line that makes it real (a value it calls, not a type it names).
    if (x.count?.role !== 'flagged' || x.near.length < 2) return settle(0)
    const list = this.list, path = x.near[0].path
    void this.host.lines(path).then(src => { if (this.list === list && this.isOpen) settle(src ? telling(src.text, x.near, x.names) : 0) })
  }

  private render(grow: boolean, step: 'pair' | 'unpair' | null = null) {
    const tree = this.host.tree()
    const narrow = this.fit()
    const S = tree.els[this.s], T = tree.els[this.t]
    const open = this.call != null ? this.list[this.call] : null
    const now = { s: this.s, t: this.t, call: this.call }
    const was = this.shown && sameWire(this.shown, now) ? this.shown : null
    // Leaving the list for a call keeps where it was scrolled; back from a call, its strand is where focus returns.
    const scroll = !was ? [] : was.call == null ? this.scrollers().map(e => e.scrollTop) : was.scroll
    const from = returnStrand(this.shown, now)
    this.shown = { ...now, scroll }
    const unit = open && this.unitOf(open)
    const ends = open && unit && { near: endOf(tree, open, 'near', unit.near), far: endOf(tree, open, 'far', unit.far) }
    this.root.setAttribute('aria-label', open ? `${open.title}: the code on both ends` : `The ${strandsWord(this.list)} between ${S.title} and ${T.title}`)

    const head = el('header', 'w-head')
    const backBtn = el('button', 'w-back', open && this.list.length > 1 ? `← All ${this.list.length} strands` : '← Back to the map')
    backBtn.onclick = () => this.back()
    const trail = el('div', 'w-trail')
    // The journey across the boundary, as a place: where it leaves, how it travels, where it lands.
    // A hand-written link names its own two ends (the ATM, not the bank that holds it): the trail says those.
    const lead = !open ? [S, T] : open.origin === 'authored' ? [tree.els[open.from], tree.els[open.to]] : open.dir === 1 ? [S, T] : [T, S]
    const via = open ? travel(open) : summaryVia(this.list)
    trail.append(endName(lead[0].title, unit?.near == null ? undefined : open!.near[unit.near]), el('span', 'w-via', `── ${via} ──►`), endName(lead[1].title, unit?.far == null ? undefined : open!.far[unit.far]))
    const close = el('button', 'w-close', '✕')
    close.title = 'Back to the map (Esc until the map)'
    close.setAttribute('aria-label', 'Close: back to the map')
    close.onclick = () => this.close()
    head.append(backBtn, trail, close)
    if (this.lesson) head.append(this.lessonLine(this.lesson))

    const body = el('div', `w-body ${open ? 'paired' : 'split'}`)
    const foot = el('footer', 'w-foot')
    if (!open) {
      body.append(this.endBox(S, this.s, 'w-s'), this.strandList(), this.endBox(T, this.t, 'w-t'))
      foot.textContent = narrow ? 'Tap a strand for the code on both ends' : 'Pick a strand to see the code on both ends · Esc goes back'
    } else {
      const [nearCard, farCard] = open.dir === 1 ? [this.s, this.t] : [this.t, this.s]
      body.append(this.pane(open, 'near', nearCard, ends!.near), el('div', 'w-mid'), this.pane(open, 'far', farCard, ends!.far))
      if (open.count) foot.append(el('span', `w-role r-${open.count.role}`, open.count.why))
      // How the two lines shown correspond: matched on what, the link's only two, or one alone.
      const words = unitWords(open, unit!)
      if (words.said) { const m = el('span', `w-match m-${unit!.how}`, words.said); m.title = words.full; foot.append(m) }
      foot.append(...open.provenance.map(badge))
      const n = open.near.length + open.far.length
      foot.append(el('span', 'w-count', `${n} citation${n === 1 ? '' : 's'}${this.list.length > 1 ? ` · strand ${this.call! + 1} of ${this.list.length}` : ''}`))
      if (this.list.length > 1) {
        const prev = el('button', 'w-step', '‹ Previous strand'), next = el('button', 'w-step', 'Next strand ›')
        prev.onclick = () => this.pickCall((this.call! - 1 + this.list.length) % this.list.length)
        next.onclick = () => this.pickCall((this.call! + 1) % this.list.length)
        foot.append(prev, next)
      }
    }
    const svgEl = svg('svg', { class: 'w-svg', 'aria-hidden': 'true' })
    this.root.replaceChildren(head, body, foot, svgEl)
    const gen = ++this.drawn
    requestAnimationFrame(() => {
      if (gen !== this.drawn || !this.isOpen) return
      this.wires(svgEl, body)
      if (grow) this.growIn()
      if (step === 'pair') this.pairIn()
      if (step === 'unpair') this.splitIn()
      // Focus follows the step: the call come back from (scrolled where the list was left), the first
      // call to choose, or the code just opened (its file once it is known to be there).
      const back = from == null ? null : this.root.querySelectorAll<HTMLElement>('.w-strand')[from]
      if (back) {
        this.scrollers().forEach((e, k) => { if (scroll[k] != null) e.scrollTop = scroll[k] })
        back.focus({ preventScroll: true })
        // A call reached by stepping (Next call) may lie outside the list as it was left: brought into
        // view once the list has its height, never scrolled when it shows already.
        requestAnimationFrame(() => {
          const r = back.getBoundingClientRect()
          if (gen === this.drawn && this.scrollers().some(e => { const b = e.getBoundingClientRect(); return r.top < b.top - 1 || r.bottom > b.bottom + 1 })) back.scrollIntoView({ block: 'nearest' })
        })
        return
      }
      const target = this.root.querySelector<HTMLElement>(open ? '.w-pane .w-read:not([hidden]), .w-pane .w-show' : '.w-strand')
      target?.focus({ preventScroll: true })
    })
    if (open && this.want) {
      // A link's lines are found before any is shown: never another line in their place, even for a moment.
      for (const pre of this.root.querySelectorAll<HTMLElement>('.w-pane .w-code')) { pre.classList.add('w-none'); pre.textContent = 'Finding the line this link cites…' }
      for (const w of this.root.querySelectorAll<HTMLElement>('.w-pane .w-where')) w.textContent = ''
      void this.settle(open, gen)
    } else if (open) {
      void this.fill(open, ends!, gen)
      // The address names each line by what it says: once a line's file is read, it says so.
      void this.readTexts(open).then(fresh => { if (fresh && gen === this.drawn && this.isOpen) this.host.onCite() })
    }
  }

  /** What scrolls in the list of calls: the list itself, and the body round it where the ends stack (a phone, 200%). */
  private scrollers() { return [...this.root.querySelectorAll<HTMLElement>('.w-body, .w-strands')] }

  /** A card at one end of the split: its name and kind, a way to it on the map. */
  private endBox(e: Tree['els'][number], i: number, cls: string) {
    const box = el('div', `w-end ${cls}`)
    const name = el('button', 'w-name', e.title)
    name.title = `Go to ${e.title} on the map`
    name.onclick = () => this.host.go(i)
    box.append(el('span', 'w-kind', [e.kind, e.technology].filter(Boolean).join(' · ')), name)
    if (e.description) box.append(el('p', 'w-desc', e.description))
    return box
  }

  /** The calls, one strand each, heaviest first. */
  private strandList() {
    const ol = el('ol', 'w-mid w-strands')
    if (this.gone) {
      const tree = this.host.tree()
      const note = el('li', 'w-changed w-gone', goneNote(this.gone, tree.els[this.s].title, tree.els[this.t].title, this.list.length))
      note.setAttribute('role', 'status')
      ol.append(note)
    }
    this.list.forEach((x, j) => {
      const li = el('li', `k-${x.kind}${x.count ? ` r-${x.count.role}` : ''}`)
      const b = el('button', 'w-strand')
      b.dataset.dir = String(x.dir)
      if (x.count) b.dataset.role = x.count.role
      const tree = this.host.tree()
      b.append(el('b', '', x.title), el('span', 'w-pair', `${tree.els[x.from].title} → ${tree.els[x.to].title}`))
      const tags = el('span', 'w-tags')
      if (x.count) tags.append(el('span', `w-role r-${x.count.role}`, x.count.why))
      tags.append(el('span', 'w-tag', x.via || x.word), ...(x.through ? [handTag(x)] : []), ...x.provenance.filter(p => p.key !== 'cited').map(badge))
      const n = x.near.length + x.far.length
      if (n) tags.append(el('span', 'w-tag', `${n} line${n === 1 ? '' : 's'}`))
      b.append(tags)
      b.onclick = () => this.pickCall(j)
      b.onkeydown = e => {
        const items = [...this.root.querySelectorAll<HTMLElement>('.w-strand')], at = items.indexOf(b)
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus() }
      }
      li.append(b)
      ol.append(li)
    })
    return ol
  }

  /** One end of an open call: the card, the file and line, the code around it, and ways on. */
  private pane(x: Strand, side: 'near' | 'far', card: number, end: End) {
    const tree = this.host.tree()
    const pane = el('div', `w-pane w-${side}`)
    const cites = x[side]
    const head = el('div', 'w-pane-head')
    const name = el('button', 'w-name', tree.els[card].title)
    name.title = `Go to ${tree.els[card].title} on the map`
    name.onclick = () => this.host.go(card)
    head.append(el('span', 'w-kind', endWord(x, side)), name)
    const where = el('code', 'w-where')
    head.append(where)
    // A handler's mapping read under its class's: the class line is part of the route, said under the file and line.
    const unit = this.unitOf(x), ctx = unit.under?.side === side ? cites[unit.under.at] : null
    if (ctx) {
      const under = el('code', 'w-under', `under line ${ctx.line}: ${(ctx.code ?? '').trim()}`)
      under.title = 'The class-level mapping this handler’s path sits under: the two lines make one route'
      head.append(under)
    }
    // One stepper, on the near end, for the strand's units: a request moves with its handler, a write with its read.
    const units = x.units
    if (side === 'near' && units.length > 1) {
      const nav = el('span', 'w-cites')
      const at = this.pick.unit, paired = x.near.length > 0 && x.far.length > 0
      nav.title = paired ? 'Each request with the handler that serves its route (each write with its read), then any line nothing on the other end matches' : 'Each line this end cites'
      const prev = el('button', '', '‹'), next = el('button', '', '›')
      prev.setAttribute('aria-label', paired ? 'Previous pair' : 'Previous cited line'); next.setAttribute('aria-label', paired ? 'Next pair' : 'Next cited line')
      const step = (by: number) => { this.pick.unit = (at + by + units.length) % units.length; this.pick.name = null; this.lost = { near: null, far: null }; this.choosing = false; this.render(false); this.host.onCite() }
      prev.onclick = () => step(-1)
      next.onclick = () => step(1)
      nav.append(prev, el('span', '', `${at + 1} of ${units.length}`), next)
      head.append(nav)
    }
    const code = el('pre', 'w-code')
    code.setAttribute('aria-live', 'polite')
    const actions = el('div', 'w-actions')
    // Read file is offered only once the file's source is known to be here: it could not succeed otherwise.
    const read = el('button', 'w-read', 'Read file')
    read.hidden = true
    const show = el('button', 'w-show', 'Show on map')
    show.onclick = () => this.host.go(card)
    actions.append(read, show)
    pane.append(head, code, actions)
    // The line a link named says something else now, or is gone: said, never another line shown silently in its place.
    const gone = this.lost[side]
    if (gone) {
      const note = el('p', 'w-changed', `The evidence this link cited (line ${gone.line} then) has changed since it was made. ${cites.length ? `Showing another of its ${cites.length} cited line${cites.length === 1 ? '' : 's'}.` : 'This end cites no line now.'}`)
      note.setAttribute('role', 'status')
      head.append(note)
    }
    const say = (text: string) => { code.classList.add('w-none'); code.textContent = text }
    if (end.show === 'line') { where.textContent = `${end.cite.path}:${end.cite.line}`; code.textContent = end.cite.code ?? '' }
    else if (end.show === 'nothing') say(end.why)
    else if (end.show === 'endpoint') {
      // A hand-written link: the sentence the model says and the very element it names are the evidence.
      const e = tree.els[end.el]
      name.textContent = e.title
      name.title = `Go to ${e.title} on the map`
      name.onclick = () => this.host.go(end.el)
      show.onclick = () => this.host.go(end.el)
      where.textContent = [e.kind, e.technology].filter(Boolean).join(' · ')
      code.classList.add('w-none', 'w-said')
      if (side === 'near') code.append(el('b', 'w-rel', `${e.title} — ${x.title}${x.via ? ` (${x.via})` : ''} → ${tree.els[x.to].title}`), el('span', 'w-note', 'Written by hand in the model: this sentence is the evidence; no code was read for it.'))
      else code.append(el('b', 'w-rel', e.title), el('span', 'w-note', e.description || 'The model says nothing more of it.'))
    } else { where.textContent = end.path; say(end.show === 'declaration' ? 'Finding which name the cited line uses…' : 'Reading its file…') }
    return pane
  }

  /**
   * The names a far end may reach, to choose one from, in the room the code would take: why the
   * choice is open, a filter where the names run long, and the names, scrolling on their own.
   */
  private chooser(names: string[], picked: string | null, file: string, why: string) {
    const box = el('div', 'w-chooser')
    box.setAttribute('role', 'group')
    box.setAttribute('aria-label', `Names ${file} may declare`)
    const list = el('div', 'w-choose-list')
    // A name chosen is part of the place: the address says it, so a reload or a shared link shows it again.
    const choose = (n: string) => { this.pick.name = n; this.choosing = false; this.render(false); this.host.onCite() }
    const fill = (q: string) => {
      const shown = matchNames(names, q)
      list.replaceChildren(...shown.map(n => {
        const b = el('button', 'w-cand', n)
        b.setAttribute('aria-pressed', String(n === picked))
        b.title = `Look up where ${file} declares ${n}`
        b.onclick = () => choose(n)
        return b
      }))
      if (!shown.length) list.append(el('span', 'w-note', `No name has “${q}” in it.`))
    }
    const said = el('p', 'w-choose-why', why)
    said.title = why
    box.append(said)
    if (names.length > FILTER_FROM) {
      const filter = el('input', 'w-filter')
      filter.type = 'search'
      filter.placeholder = `Filter ${names.length} names`
      filter.setAttribute('aria-label', `Filter the ${names.length} names`)
      filter.oninput = () => fill(filter.value)
      // Enter takes the first name left; Down steps into the list.
      filter.onkeydown = e => {
        // Typing is the filter's, not the map's; Esc still steps back.
        if (e.key !== 'Escape') e.stopPropagation()
        const first = list.querySelector<HTMLButtonElement>('.w-cand')
        if (e.key === 'Enter' && first) { e.preventDefault(); first.click() }
        if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus() }
      }
      box.append(filter)
    }
    fill('')
    box.append(list)
    return box
  }

  /** Settles each pane on what its end shows, read from the uploaded source: the code around its line, or why there is none. */
  private async fill(x: Strand, ends: { near: End; far: End }, gen: number) {
    // The caller's cited line as written, read with the near end: it says which name a use reaches.
    let caller: { line: number; text: string | null; path: string; unsure?: true } | null = null
    for (const side of ['near', 'far'] as const) {
      const end = ends[side]
      const pane = this.root.querySelector<HTMLElement>(`.w-${side}`)
      if (!pane || end.show === 'nothing' || end.show === 'endpoint') continue
      const path = end.show === 'line' ? end.cite.path : end.path
      const src = await this.host.lines(path)
      if (gen !== this.drawn) return
      const pre = pane.querySelector<HTMLElement>('.w-code')!, where = pane.querySelector<HTMLElement>('.w-where')!, read = pane.querySelector<HTMLButtonElement>('.w-read')!
      const say = (text: string) => { pre.classList.add('w-none'); pre.textContent = text }
      const offer = (line: number) => { read.onclick = () => this.host.read(path, line); read.hidden = false }
      let cite: Cite
      if (end.show === 'file') {
        say(`${end.why} ${src ? 'Its file is one click away.' : 'Its file was not uploaded with the map.'}`)
        if (src) offer(1)
        continue
      }
      if (end.show === 'declaration') {
        const file = path.split('/').pop()
        const r = resolveUse(caller?.text ?? null, end.names, caller?.path ?? '', caller?.unsure)
        // A chosen name this line does not leave open (a link from before the code moved) is dropped, from the address too.
        const picked = chosenOf(r, this.pick.name)
        if (picked !== this.pick.name) { this.pick.name = picked; this.host.onCite() }
        let name: string
        if (r.to === 'name') name = r.name
        else {
          // Not established by the caller's line: the far end is only a related file, its names to choose from.
          pane.classList.add('w-related')
          if (!picked || this.choosing) {
            where.textContent = `${path} · Related file`
            const list = nameList(r.names), any = r.names.length > 4 ? `the ${r.names.length} names it imports` : list, at = caller ? `Line ${caller.line}` : ''
            const why = !r.names.length ? 'The map lists no names this use imports, so which declaration it reaches is not established.'
              : r.why === 'several' ? `${at} uses ${list}: which one this link follows is not established. Pick one to see where ${file} declares it.`
                : r.why === 'unsure' ? `${at} may read ${r.names.length === 1 ? `a ${r.names[0]}` : 'a name'} the file binds itself, not the import: the scan could not tell which, so the declaration in ${file} it reaches is not established. Pick one to look.`
                : r.why === 'none' ? `${at} uses none of ${any} by name, so which declaration in ${file} it reaches is not established. Pick one to look.`
                  : `${caller ? `${at} could not be read` : 'No caller line is cited'}, so which of ${any} it reaches is not established. Pick one to look.`
            if (r.names.length) pre.replaceWith(this.chooser(r.names, picked, file ?? path, why))
            else say(why)
            if (src) offer(1)
            continue
          }
          name = picked
          // Chosen, the choice folds to one chip: the code below keeps its room, and the chip opens the choice again.
          const chip = el('button', 'w-chip', picked)
          chip.title = `Your pick of ${r.names.length} names: choose another`
          chip.setAttribute('aria-label', `Your pick: ${picked}. Choose another of ${r.names.length} names`)
          chip.onclick = () => { this.choosing = true; this.render(false) }
          where.before(chip)
          // A pick the caller's line names among several is established by it; one it names none of is not.
          if (r.why === 'several') pane.classList.remove('w-related')
        }
        if (!src) { say(`Its file was not uploaded with the map, so where it declares ${name} cannot be shown.`); continue }
        const line = declLine(src.text, name)
        offer(line || 1)
        if (!line) { say(`${file} declares no ${name} itself: it may pass it on from another file.`); continue }
        cite = { path, line }
        where.textContent = `${path}:${line} · declares ${name}${r.to === 'unknown' ? ' · your pick' : ''}`
      } else cite = end.cite
      if (side === 'near') caller = { line: cite.line, path: cite.path, text: cite.code ?? src?.text.replace(/\r/g, '').split('\n')[cite.line - 1] ?? null, ...(cite.unsure ? { unsure: true as const } : {}) }
      // Not uploaded (a file the map shows nowhere): the line the map copied when it was published, and nothing to open.
      if (!src) {
        pre.classList.remove('w-none')
        const rows = publishedRows(cite)
        pre.replaceChildren(...rows.map(r => {
          const row = el('span', r.at ? 'w-at' : '')
          row.append(el('i', '', r.n ? String(r.n).padStart(String(rows.at(-1)!.n || cite.line).length) : ''), r.text)
          return row
        }), el('span', 'w-note', cite.code == null ? 'The file was not uploaded with the map: only its line number is known.'
          : rows.length > 1 ? 'Only these lines were published with the map: the file itself was not uploaded.' : 'Only this line was published with the map: the file itself was not uploaded.'))
        continue
      }
      offer(cite.line)
      const from = Math.max(1, cite.line - CONTEXT), to = Math.min(src.html.length, cite.line + CONTEXT)
      pre.classList.remove('w-none')
      pre.innerHTML = src.html.slice(from - 1, to).map((h, j) => (from + j === cite.line ? h.replace(/^<span( class="[^"]*")?/, (_m, c) => `<span class="${c ? `${c.slice(8, -1)} ` : ''}w-at"`) : h)).join('')
    }
    if (gen !== this.drawn) return
    this.centre()
    if (gen !== this.drawn) return
    // A choice of names stacked below the fold (a phone, 200% zoom) is the next step: the body scrolls it into view.
    const body = this.root.querySelector<HTMLElement>('.w-body'), choose = this.root.querySelector<HTMLElement>('.w-chooser')
    if (body && choose) body.scrollTop += Math.max(0, choose.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + 8)
    // The code just opened takes focus where its file has come to be offered.
    const read = this.root.querySelector<HTMLElement>('.w-pane .w-read:not([hidden])')
    if (read && this.root.contains(document.activeElement) && document.activeElement!.matches('.w-show')) read.focus({ preventScroll: true })
    this.redraw(gen)
  }

  /**
   * Makes each pane's cited line read whole, then scrolls its code so the line stands in the middle
   * of what shows. The line wraps past its number (the number's width measured as the font draws
   * it); stacked, each pane's row is at least as tall as its head, actions and whole cited line
   * (--need-near, --need-far); a line wrapped taller than its code starts at the code's top.
   */
  private centre() {
    const body = this.root.querySelector<HTMLElement>('.w-body')
    const panes = [...this.root.querySelectorAll<HTMLElement>('.w-pane')].flatMap(pane => {
      const pre = pane.querySelector<HTMLElement>('.w-code'), at = pre?.querySelector<HTMLElement>('.w-at')
      return pre && at ? [{ pane, pre, at }] : []
    })
    for (const { pane, pre, at } of panes) {
      const num = at.querySelector('i')
      if (num) at.style.setProperty('--gut', `${num.getBoundingClientRect().width + parseFloat(getComputedStyle(num).marginRight)}px`)
      // Layout sizes, not drawn ones: a pane may be mid-way through unfolding (a transform).
      const cs = getComputedStyle(pre), need = pane.offsetHeight - pre.clientHeight + at.offsetHeight + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
      body?.style.setProperty(pane.classList.contains('w-near') ? '--need-near' : '--need-far', `${Math.ceil(need)}px`)
    }
    // A choice of names stands where the code would: stacked, its row holds the choice's head and a few rows of names.
    for (const pane of this.root.querySelectorAll<HTMLElement>('.w-pane')) {
      const list = pane.querySelector<HTMLElement>('.w-choose-list')
      if (list) body?.style.setProperty(pane.classList.contains('w-near') ? '--need-near' : '--need-far', `${Math.ceil(pane.offsetHeight - list.clientHeight + Math.min(list.scrollHeight, CHOOSE_ROWS))}px`)
    }
    // The code box is the line's offset parent (wire.css): its place in the code, whatever transform the pane is in.
    for (const { pre, at } of panes) pre.scrollTop = at.offsetTop - Math.max(0, (pre.clientHeight - at.offsetHeight) / 2)
  }

  /** Draws the wires again on the settled layout: once the boxes and panes have finished moving, as their rects are measured. */
  private redraw(gen: number) {
    requestAnimationFrame(() => {
      const moving = [...this.root.querySelectorAll('.w-end, .w-pane, .w-strands li')].flatMap(e => e.getAnimations())
      void Promise.all(moving.map(a => a.finished.catch(() => {}))).then(() => { if (gen === this.drawn && this.isOpen) this.wires(this.root.querySelector('.w-svg')!, this.root.querySelector('.w-body')!) })
    })
  }

  /** Draws the strands, or the one wire between the cited lines, over the body. */
  private wires(svgEl: SVGSVGElement, body: HTMLElement) {
    const o = this.root.getBoundingClientRect()
    svgEl.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`)
    svgEl.replaceChildren()
    const defs = svg('defs')
    for (const [id, color] of [['w-arrow-runtime', 'var(--runtime)'], ['w-arrow-code', '#94a3b8'], ['w-arrow-types', '#94a3b8']]) {
      const m = svg('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' })
      m.append(svg('path', { d: 'M0,0 L10,5 L0,10 z', fill: color }))
      defs.append(m)
    }
    svgEl.append(defs)
    const rel = (r: DOMRect) => ({ l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top, cx: r.left - o.left + r.width / 2, cy: r.top - o.top + r.height / 2 })
    const narrow = this.root.classList.contains('narrow')
    const curve = (x0: number, y0: number, x1: number, y1: number, vertical: boolean) => vertical
      ? `M${x0},${y0} C${x0},${(y0 + y1) / 2} ${x1},${(y0 + y1) / 2} ${x1},${y1}`
      : `M${x0},${y0} C${(x0 + x1) / 2},${y0} ${(x0 + x1) / 2},${y1} ${x1},${y1}`
    const sBox = body.querySelector('.w-s'), tBox = body.querySelector('.w-t')
    if (sBox && tBox) {
      const sr = rel(sBox.getBoundingClientRect()), tr = rel(tBox.getBoundingClientRect())
      for (const b of body.querySelectorAll<HTMLElement>('.w-strand')) {
        const r = rel(b.getBoundingClientRect()), kind = [...b.parentElement!.classList].find(c => c.startsWith('k-'))!.slice(2)
        const forward = b.dataset.dir === '1'
        const cls = `w-line k-${kind}${b.dataset.role ? ` r-${b.dataset.role}` : ''}`
        // Each strand leaves one card and reaches the other through its label; the arrowhead says which way.
        if (narrow) {
          // Stacked, a strand runs down a rail beside the list and turns into its label's side, never through the labels above it.
          const list = rel(b.closest('.w-strands')!.getBoundingClientRect()), lx = list.l + 7, rx = list.r - 7
          svgEl.append(svg('path', { class: cls, d: `M${lx},${sr.b} L${lx},${r.cy - 6} Q${lx},${r.cy} ${lx + 6},${r.cy} L${r.l},${r.cy}`, ...(forward ? {} : { 'marker-start': `url(#w-arrow-${kind})` }) }))
          svgEl.append(svg('path', { class: cls, d: `M${r.r},${r.cy} L${rx - 6},${r.cy} Q${rx},${r.cy} ${rx},${r.cy + 6} L${rx},${tr.t}`, ...(forward ? { 'marker-end': `url(#w-arrow-${kind})` } : {}) }))
        } else {
          svgEl.append(svg('path', { class: cls, d: curve(sr.r, sr.cy, r.l, r.cy, false), ...(forward ? {} : { 'marker-start': `url(#w-arrow-${kind})` }) }))
          svgEl.append(svg('path', { class: cls, d: curve(r.r, r.cy, tr.l, tr.cy, false), ...(forward ? { 'marker-end': `url(#w-arrow-${kind})` } : {}) }))
        }
      }
      return
    }
    const near = body.querySelector('.w-near'), far = body.querySelector('.w-far')
    if (!near || !far || this.call == null) return
    const x = this.list[this.call]
    // From the cited line itself, where there is one; else from the pane's edge.
    const at = (pane: Element) => pane.querySelector('.w-at') ?? pane.querySelector('.w-code, .w-chooser')!
    // Side by side, the two cited lines sit on one level: the far pane moves by the difference, as far as the body allows.
    if (!narrow) {
      const fe = far as HTMLElement
      fe.style.position = 'relative'
      fe.style.top = '0px'
      const dy = rel(at(near).getBoundingClientRect()).cy - rel(at(far).getBoundingClientRect()).cy
      const bodyR = rel(body.getBoundingClientRect()), fr = rel(fe.getBoundingClientRect())
      fe.style.top = `${Math.max(bodyR.t + 8 - fr.t, Math.min(bodyR.b - 8 - fr.b, dy))}px`
    }
    const a = rel(at(near).getBoundingClientRect()), b = rel(at(far).getBoundingClientRect())
    const np = rel(near.getBoundingClientRect()), fp = rel(far.getBoundingClientRect())
    const d = narrow ? curve(Math.min(a.r, np.cx), np.b, Math.min(b.l + 40, fp.cx), fp.t, true) : curve(np.r, a.cy, fp.l, b.cy, false)
    // Line to line only where both ends have a line that is established and the two are sure to answer
    // each other; else a loose wire, pane to pane (a possible match, a conflict).
    const how = this.unitOf(x).how
    const firm = how !== 'possible' && how !== 'conflict' && [near, far].every(p => p.querySelector('.w-at') && !p.classList.contains('w-related'))
    const line = svg('path', { class: `w-line ${firm ? 'w-one' : 'w-loose'} k-${x.kind}`, d, 'marker-end': `url(#w-arrow-${x.kind})` })
    svgEl.append(line)
    const mid = narrow ? { x: (np.cx + fp.cx) / 2, y: (np.b + fp.t) / 2 } : { x: (np.r + fp.l) / 2, y: (a.cy + b.cy) / 2 }
    const label = svg('text', { class: 'w-label', x: mid.x, y: mid.y - 8, 'text-anchor': 'middle' })
    // One line alone answers nothing on the other end, two may not answer each other: the loose wire says so, never a transport.
    label.textContent = how === 'unmatched' || how === 'conflict' ? how : how === 'possible' ? 'possible match' : x.through || x.via || x.word
    svgEl.append(label)
    // One pulse along it, from the call to what it reaches: the direction, said once.
    if (!this.reduced.matches) {
      const len = (line as SVGPathElement).getTotalLength?.() ?? 0
      if (len) line.animate([{ strokeDasharray: `${len}`, strokeDashoffset: `${len}` }, { strokeDasharray: `${len}`, strokeDashoffset: '0' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' })
    }
  }

  /** The split grows out of the two cards on the map: each end box from its card, the strands out of the line between. */
  private growIn() {
    if (this.reduced.matches) return
    const ends = [...this.root.querySelectorAll<HTMLElement>('.w-end, .w-pane')]
    const [a, b] = [this.host.rectOf(this.s), this.host.rectOf(this.t)]
    ends.forEach((e, j) => e.animate([{ transform: flip(e.getBoundingClientRect(), j === 0 ? a : b), opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' }))
    for (const [j, s] of [...this.root.querySelectorAll<HTMLElement>('.w-strands li')].entries()) s.animate([{ opacity: 0, transform: 'scaleX(0.2)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 80 + j * 30, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' })
    this.root.querySelector('.w-svg')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 200, fill: 'backwards' })
    this.root.animate([{ backgroundColor: 'rgba(4,6,12,0)' }, { backgroundColor: getComputedStyle(this.root).backgroundColor }], { duration: 300 })
  }
  /** A call opens: its two panes unfold from the end boxes, aligned on their cited lines. */
  private pairIn() {
    if (this.reduced.matches) return
    for (const p of this.root.querySelectorAll<HTMLElement>('.w-pane')) p.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' })
  }
  private splitIn() {
    if (this.reduced.matches) return
    for (const [j, s] of [...this.root.querySelectorAll<HTMLElement>('.w-strands li')].entries()) s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: j * 20, fill: 'backwards' })
  }
}

/** The transform that puts box `r` (as laid out) over screen rect `to`, for growing out of and folding into a card. */
function flip(r: DOMRect, to: [number, number, number, number]) {
  const [x, y, w, h] = to
  if (!(w > 1 && h > 1)) return 'scale(0.8)'
  const sx = Math.max(0.05, Math.min(4, w / Math.max(1, r.width))), sy = Math.max(0.05, Math.min(4, h / Math.max(1, r.height)))
  return `translate(${x + w / 2 - (r.left + r.width / 2)}px, ${y + h / 2 - (r.top + r.height / 2)}px) scale(${sx}, ${sy})`
}

/** A provenance fact as a badge, its meaning on hover. */
function badge(p: Provenance) {
  const { label, title } = provenanceWords(p)
  const c = el('span', `w-prov p-${p.key}`, label)
  c.title = title
  return c
}

/** An end of the trail: the card, then the file and line when one is cited there. */
function endName(title: string, cite?: Cite) {
  const s = el('span', 'w-endname')
  s.append(el('b', '', title))
  if (cite) s.append(el('code', '', ` ${cite.path.split('/').pop()}:${cite.line}`))
  return s
}

/**
 * The rows a cite shows when its file was not uploaded: the lines the map published with it, the
 * cited one first and marked, each numbered from it; a cut-off note ("… 4 more lines") unnumbered.
 */
export function publishedRows(cite: Cite): { n: number; text: string; at: boolean }[] {
  const lines = (cite.code ?? '').split('\n')
  return lines.map((text, j) => (j && j === lines.length - 1 && /^… \d+ more lines?$/.test(text) ? { n: 0, text, at: false } : { n: cite.line + j, text, at: j === 0 }))
}

/** What one end of an open strand is: a call's caller and what it reaches, or a hand-off's writer and reader. */
export function endWord(x: Strand, side: 'near' | 'far'): string {
  return x.through ? (side === 'near' ? 'Writes' : 'Reads') : side === 'near' ? 'Calls from' : 'Reaches'
}

/**
 * Which of a strand's units a link names, by the index of its line on each end (null: the link names
 * none there; -1: it names one no longer cited): the unit of both, else the one of the line still
 * there, else the first. A pair the evidence no longer makes gives way to the pair its line is in now.
 */
export function unitNamed(units: readonly Unit[], near: number | null, far: number | null): number {
  const on = (side: 'near' | 'far', at: number | null) => (u: Unit) => at == null || at < 0 || u[side] === at
  const both = units.findIndex(u => on('near', near)(u) && on('far', far)(u))
  if (both >= 0) return both
  const one = units.findIndex(u => (near != null && near >= 0 && u.near === near) || (far != null && far >= 0 && u.far === far))
  return Math.max(0, one)
}

/**
 * How the two lines of a unit correspond, said beside them in a few words (`said`) and in full
 * (`full`, its hover): matched on the route or artifact both name (a handler's read whole, under the
 * class mapping it sits under, which the hover names); possible, with what is not established (a
 * prefix, the request's method); in conflict, both methods said; the link's only two lines whose
 * routes could not be read; one line nothing answers; a request the map links to a handler with no
 * cited line of the caller making it (unsupported); '' for a strand that cites one end (a use).
 */
export function unitWords(x: Strand, u: Unit): { said: string; full: string } {
  const routes = { near: routesOf(x.near).routes, far: routesOf(x.far).routes }
  const r = (side: 'near' | 'far', at: number | null) => (at == null ? null : routes[side][at] ?? null)
  const what = unitRoute(r('near', u.near), r('far', u.far))
  const [a, b] = x.through ? ['write', 'read'] : ['request', 'handler']
  const ctx = u.under && x[u.under.side][u.under.at]
  const under = ctx ? `: the ${b}’s mapping under its class’s, ${(ctx.code ?? '').trim()} (line ${ctx.line})` : ''
  switch (u.how) {
    case 'route': return { said: `Matched · ${what}`, full: `The ${a} and the ${b} both name ${what}${under}` }
    case 'possible': {
      const q = r('near', u.near)!, h = r('far', u.far)!, said = `Possible match · ${what}`
      if (u.why === 'method') return { said, full: `The ${a} names ${routeWords(q)} and the ${b} serves ${routeWords(h)}${under}: the ${a}’s method is not on its line` }
      const [long, short] = q.segs.length > h.segs.length ? [q, h] : [h, q], extra = routeWords({ ...long, method: null, segs: long.segs.slice(0, long.segs.length - short.segs.length) })
      const words = (x: Route) => routeWords({ ...x, method: x.method ?? (x === q ? h.method : q.method), implied: undefined })
      return { said, full: `The ${a} asks for ${words(q)} and the ${b} serves ${words(h)}${under}: ${long === q ? `no cited line mounts it under ${extra}` : `nothing cited says the ${a} reaches it under ${extra}`}` }
    }
    case 'conflict': {
      const q = r('near', u.near)!, h = r('far', u.far)!, path = (x: Route) => routeWords({ ...x, method: null })
      const why = q.implied ? ` (${/\bfetch\s*\(/.test(x.near[u.near!].code ?? '') ? 'a fetch that sets no method' : 'its only method'})` : ''
      return { said: `Conflict · ${a} ${q.method} ${path(q)}, ${b} ${h.method} ${path(h)}`, full: `The ${a} sends ${q.method}${why} and the ${b} serves ${h.method}${under}: the same path, a different method` }
    }
    case 'only': return { said: 'Only pair · unread', full: `The link’s only ${a} and only ${b}: what they name could not be read to compare` }
    case 'unmatched': {
      const full = u.near != null
        ? `No cited ${b} ${x.through ? 'takes' : 'serves'} ${what || `this ${a}`}`
        : `No cited ${a} ${x.through ? 'makes' : 'asks for'} ${what || `what this ${b} ${x.through ? 'reads' : 'serves'}`}`
      return { said: `Unmatched · ${full.charAt(0).toLowerCase()}${full.slice(1)}`, full }
    }
    case 'end':
      // A request the map links to its handler while no line of the caller is cited for it.
      if (x.kind === 'runtime' && !x.through && !x.near.length && x.far.length) return { said: 'Unsupported · no cited request', full: `The map links this caller to the ${b}, and none of its cited lines makes this ${a}` }
      return { said: '', full: '' }
  }
}

/** How an open strand travels, on its trail: a call's transport; a hand-off's artifact, then how it is read. */
export function travel(x: Strand): string {
  return x.through ? `${x.through}${x.via ? `, read over ${x.via}` : ''}` : x.via || x.word
}

/** A hand-off's tag in the list of strands: what passes, and that it is no request. */
function handTag(x: Strand) {
  const t = el('span', 'w-tag w-hand', `Hand-off · ${x.through}`)
  t.title = `One end writes ${x.through}, the other reads it later: a hand-off, not a request and its answer`
  return t
}

/** How an arrow travels, said once: its one transport ("HTTP ×4"), else its kinds. */
function summaryVia(list: Strand[]) {
  const vias = new Set(list.map(x => x.via || x.word))
  return vias.size === 1 ? `${[...vias][0]} ×${list.length}` : strandsWord(list)
}

/**
 * What an arrow's strands are, counted by what each is: calls at runtime, hand-offs (written, then
 * read), uses in code (type-only imports among them), in that order, the empty kinds left out.
 */
export function strandsWord(list: Strand[]): string {
  const n = (k: number, one: string, many: string) => (k ? [`${k} ${k === 1 ? one : many}`] : [])
  const calls = list.filter(x => x.kind === 'runtime' && !x.through).length, hands = list.filter(x => x.kind === 'runtime' && x.through).length
  const words = [...n(calls, 'call', 'calls'), ...n(hands, 'hand-off', 'hand-offs'), ...n(list.length - calls - hands, 'use in code', 'uses in code')]
  return words.length ? words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : 'no strands'
}
