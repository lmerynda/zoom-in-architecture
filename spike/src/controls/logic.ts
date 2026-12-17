import type { WireState } from '../wire'

/** An open problem (problems.ts) by its words, and whether its what-if is being previewed. */
export interface ProblemPlace { key: string; whatIf: boolean }

/** Laid out by coupling, the selected card's Why #n? open (`why`), or comparing it with the card ranked next (`compare`). */
export type RankPlace = 'why' | 'compare'

/**
 * A camera view to come back to; the selection is an element id, stable across model versions.
 * `wire`: an arrow being followed (wire.ts), by its cards' ids. `problem`: the problem open in the panel.
 * `rank`: the selected card's Why open, or its comparison. `read`: the file open in the reader over it all, and
 * its line: the reader is a place of its own, so Back closes it and Forward opens it again.
 */
export interface View { x: number; y: number; z: number; selected: string | null; here?: string | null; wire?: WireState | null; problem?: ProblemPlace | null; rank?: RankPlace | null; read?: ReadPlace | null; caller?: string | null; req?: string | null }

/** A file open in the reader, by its path, at the line it was left on. */
export interface ReadPlace { path: string; line: number }

const lineKey = (k: { line: number; mark: string | null } | null) => (k ? `${k.line}.${k.mark ?? ''}` : '')
const wireKey = (w?: WireState | null) => (w ? `${w.s}|${w.t}|${w.call ?? ''}|${lineKey(w.pick.near)}|${lineKey(w.pick.far)}|${w.pick.name ?? ''}` : '')

/** Whether two followed wires are the same: one arrow, one call open, the same citations shown. */
export const sameWire = (a?: WireState | null, b?: WireState | null) => wireKey(a) === wireKey(b)

/** Whether two views are the same place: one selection, about the same zoom and spot. */
export function same(a: View, b: View, viewportW: number) {
  return a.selected === b.selected && sameWire(a.wire, b.wire) && (a.problem?.key ?? '') === (b.problem?.key ?? '') && (a.rank ?? null) === (b.rank ?? null) && (a.read?.path ?? '') === (b.read?.path ?? '') && (a.caller ?? null) === (b.caller ?? null) && (a.req ?? null) === (b.req ?? null) && Math.abs(Math.log(a.z / b.z)) < 0.2 && Math.hypot(a.x - b.x, a.y - b.y) * a.z < viewportW * 0.15
}

/**
 * Fuzzy score of `query` against `text`: every query character must appear in order. Matches
 * at word starts and consecutive runs score higher; -1 means no match.
 */
export function fuzzy(query: string, text: string): number {
  // A space in the query stands for any separator, or none: "sign in" finds "sign-in" and "SignIn".
  return fuzzyLower(query.toLowerCase().replace(/\s+/g, ''), text, text.toLowerCase())
}
/** `fuzzy` with the query lowered and its spaces taken out, and the text given lowered too (`t`). */
function fuzzyLower(q: string, text: string, t: string): number {
  if (!q) return 0
  let score = 0, ti = 0, run = 0
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi]
    let found = -1
    for (let j = ti; j < t.length; j++) if (t[j] === c) { found = j; break }
    if (found < 0) return -1
    const wordStart = found === 0 || /[\s._/-]/.test(text[found - 1]) || (text[found] >= 'A' && text[found] <= 'Z' && text[found - 1] >= 'a' && text[found - 1] <= 'z')
    run = found === ti ? run + 1 : 0
    score += 1 + (wordStart ? 6 : 0) + run * 3 - Math.min(found - ti, 8) * 0.3
    ti = found + 1
  }
  return score - t.length * 0.02
}

/** Words of a text, lower case, plurals folded: "Spies and reports" → spy, and, report. Letters of any script count. */
export function words(s: string): string[] {
  return s.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem)
}
const stem = (w: string) => (w.length > 3 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

/** A text's words, and the same run together. */
interface Words { w: string[]; j: string }
const split = (s: string): Words => { const w = words(s); return { w, j: w.join('') } }

/** `match` on words already split; `letters`, when given, scores the letters-in-order last resort. */
function matchWords({ w: qw, j: q }: Words, { w: tw, j: t }: Words, letters?: () => number): number {
  if (!qw.length || !tw.length) return -1
  if (q === t) return 100
  if (t.startsWith(q)) return 80 + Math.min(10, (10 * q.length) / t.length)
  // Every query word starts a word of the text, in order.
  let k = 0
  for (const w of tw) if (k < qw.length && w.startsWith(qw[k])) k++
  if (k === qw.length) return 60 + Math.min(10, (10 * q.length) / t.length)
  if (t.includes(q)) return 40
  if (!letters) return -1
  const f = letters()
  return f < 0 ? -1 : Math.min(19, f / 3)
}

/**
 * How well `query` names `text`, in tiers that never mix: the whole of it (100), its start (80),
 * the starts of its words (60), anywhere inside it (40), and last, its letters in order (under 20).
 * Plurals and separators do not count: "spy" names "Spies and reports" by a word's start. -1: no match.
 */
export function match(query: string, text: string): number {
  return matchWords(split(query), split(text), () => fuzzy(query, text))
}

/**
 * Kinds of match, best first: a whole id (120) or path (110), a whole name (100), a whole name
 * qualified by its ancestry (97) or the last part of an id (95), a name's start (77 and up), its
 * words' starts (57 and up), inside it (35 and up), its letters in order, and a description.
 * Results of one kind are equal: the nearer to where you are comes first.
 */
const KINDS = [110, 100, 95, 77, 57, 35, 20]
export const kindOf = (score: number) => { const k = KINDS.findIndex(t => score >= t); return k < 0 ? KINDS.length : k }

/**
 * How far element i is from `here`: 0 inside it (or it itself), 1 inside its parent, and so on
 * up; the whole map is near everything.
 */
export function nearness(parent: ArrayLike<number>, here: number): (i: number) => number {
  const up = new Map<number, number>()
  for (let a = here, d = 0; a >= 0; a = parent[a], d++) up.set(a, d)
  return i => { for (let a = i; a >= 0; a = parent[a]) { const d = up.get(a); if (d !== undefined) return d } return up.size }
}

/** "12 of 44", or "44" when every result shows; thousands grouped. */
export function countText(shown: number, total: number) {
  const n = (x: number) => x.toLocaleString('en-US')
  return shown < total ? `${n(shown)} of ${n(total)}` : n(total)
}

export interface Searchable { title: string; id: string; features?: string[]; description?: string; metadata?: Record<string, string> }
/** A file found shows once, however many cards show it (in Requests, one per endpoint): `same` holds them all. */
export interface Found { features: { name: string; score: number; cards: number[] }[]; parts: { i: number; score: number }[]; files: { i: number; score: number; same: number[] }[] }
/** Where the search is made from: the map's parents (for ancestry words) and the place you are in (for ranking). */
export interface SearchFrom { parent: ArrayLike<number>; here: number }

/** Each map's names split into words once, not at every key: its titles and its ids' last parts; its titles and descriptions in lower case. */
const wordCache = new WeakMap<Searchable[], { title: Words[]; last: Words[]; lower: string[]; description: string[] }>()
const wordsOf = (els: Searchable[]) => { let c = wordCache.get(els); if (!c) wordCache.set(els, (c = { title: [], last: [], lower: [], description: [] })); return c }

/** Where a query names ancestors: "Routing Handler › Search Module" (or with >) splits at its last mark. */
const QUALIFY = /\s*[›>]\s*/

/**
 * Search over a map: its features, its parts (any card that is not a file) and its files, each
 * ranked by `match` on its name, all of them: the caller shows as many as it likes. A whole id
 * (n4.n7.n3) wins outright, then an exact path; the last parts of an id (n3.n2, military.intel)
 * name it too. With the map's parents, a whole name, or its start, can be qualified by its
 * ancestors' words, before it ("routing handler search module") or marked ("Routing Handler ›
 * Search Module"). Results of one kind of match rank nearest to `here` first, then by score, then
 * in map order. A description holding the query as written comes last. Element 0 (the landscape)
 * is never a result.
 */
export function searchMap(els: Searchable[], query: string, from?: SearchFrom): Found {
  const q = query.trim()
  const out: Found = { features: [], parts: [], files: [] }
  if (!q) return out
  const qs = q.toLowerCase().replaceAll('\\', '/'), ql = q.toLowerCase(), qf = ql.replace(/\s+/g, '')
  const qw = split(q), idLike = !/\s/.test(q)
  // Qualified: the name is the words after the last mark, each part before it an ancestor's name;
  // unmarked, the name is any tail of the words, and the words before it start ancestors' words.
  const marked = q.split(QUALIFY).map(split).filter(m => m.w.length)
  const tail = (k: number) => ({ w: qw.w.slice(k), j: qw.w.slice(k).join('') })
  const splits = marked.length > 1
    ? [{ qual: marked.slice(0, -1), whole: true, name: marked.at(-1)! }]
    : Array.from({ length: Math.max(0, qw.w.length - 1) }, (_, k) => ({ qual: qw.w.slice(0, k + 1).map(w => ({ w: [w], j: w })), whole: false, name: tail(k + 1) }))
  const cached = wordsOf(els), tw = (i: number) => (cached.title[i] ??= split(els[i].title))
  /**
   * The ancestors, outermost first, carry every qualifier in order: a marked part names one
   * ancestor by its words' starts or better; an unmarked word starts any word of one.
   */
  const qualifiedBy = (i: number, qual: Words[], whole: boolean) => {
    const chain: number[] = []
    for (let a = from!.parent[i]; a > 0; a = from!.parent[a]) chain.push(a)
    let k = 0
    for (let c = chain.length - 1; c >= 0 && k < qual.length; c--) {
      if (whole) { if (matchWords(qual[k], tw(chain[c])) >= 60) k++; continue }
      for (const w of tw(chain[c]).w) if (k < qual.length && w.startsWith(qual[k].j)) k++
    }
    return k === qual.length
  }
  const feats = new Map<string, number[]>(), featScore = new Map<string, number>()
  els.forEach((e, i) => { if (i) for (const f of e.features ?? []) { const c = feats.get(f); if (c) c.push(i); else feats.set(f, [i]) } })
  for (const [name, cards] of feats) { const s = match(q, name); featScore.set(name, s); if (s >= 0) out.features.push({ name, score: s, cards }) }
  els.forEach((e, i) => {
    if (!i) return
    const path = e.metadata?.path
    let s = Math.max(
      matchWords(qw, tw(i), () => fuzzyLower(qf, e.title, (cached.lower[i] ??= e.title.toLowerCase()))),
      matchWords(qw, (cached.last[i] ??= split(e.id.slice(e.id.lastIndexOf('.') + 1)))) - 5,
    )
    // A card carrying a matching feature is found too, a tier below the feature itself.
    if (e.features) for (const f of e.features) { const m = featScore.get(f)!; if (m >= 0) s = Math.max(s, m - 30) }
    if (idLike) {
      const id = e.id.toLowerCase()
      if (id === ql) s = 120
      else if (ql.includes('.') && id.endsWith(`.${ql}`)) s = Math.max(s, 95)
    }
    if (from && s < 97) for (const { qual, whole, name } of splits) {
      const n = matchWords(name, tw(i))
      if (n >= 80 && n - 3 > s && qualifiedBy(i, qual, whole)) s = n - 3
    }
    if (path) {
      const p = path.toLowerCase()
      if (p === qs || p.endsWith(`/${qs}`)) s = Math.max(s, 110)
      else if (qs.length >= 3 && p.includes(qs)) s = Math.max(s, 35)
    }
    if (s < 0 && q.length >= 3 && (cached.description[i] ??= (e.description ?? '').toLowerCase()).includes(ql)) s = 5
    if (s >= 0) { if (path) out.files.push({ i, score: s, same: [i] }); else out.parts.push({ i, score: s }) }
  })
  const near = from ? nearness(from.parent, from.here) : () => 0
  const nearOf = new Map<number, number>()
  const d = (i: number) => { let v = nearOf.get(i); if (v === undefined) nearOf.set(i, (v = near(i))); return v }
  const by = (a: { i: number; score: number }, b: { i: number; score: number }) => kindOf(a.score) - kindOf(b.score) || d(a.i) - d(b.i) || b.score - a.score || a.i - b.i
  out.features.sort((a, b) => b.score - a.score); out.parts.sort(by); out.files.sort(by)
  // One row per file: its best card stands for every card that shows it.
  const byPath = new Map<string, Found['files'][number]>()
  out.files = out.files.filter(f => {
    const p = els[f.i].metadata!.path, first = byPath.get(p)
    if (first) { first.same.push(f.i); return false }
    byPath.set(p, f)
    return true
  })
  return out
}
