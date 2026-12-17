// What changed since the upload before this one (the store works it out: scripts/changes.mjs): new
// or removed endpoints, crossings between processes, dependencies between components, parts, and
// files moved between parts. Shown as a lens on the map (cards where something changed, new arrows
// drawn green, removed ones as ghost routes) and as a list in the panel. A map with no earlier
// upload has none of it.
import { ago } from './hud'
import type { Lens } from './lens'
import type { ModelJson, Tree } from './model'

type Pair = { from: string; to: string; title: string }
export interface Moved { path: string; title: string; from: string | null; fromTitle: string | null; to: string | null; toTitle: string | null }
export interface Changes {
  /** What the upload compared with was built from; null when it did not say. */
  since: NonNullable<ModelJson['published']> | null
  endpoints: { added: { title: string; at: string | null }[]; removed: { title: string }[] }
  crossings: { added: Pair[]; removed: Pair[] }
  dependencies: { added: Pair[]; removed: Pair[] }
  /** Parts (anything that is not a file) that came or went. */
  parts: { added: { id: string; title: string }[]; removed: { id: string; title: string }[] }
  /** Files now held by another part than before. */
  moved: Moved[]
}

/**
 * A model's change list as the store writes it now, or null: a list from a store that did not yet
 * tell parts and moved files is refused whole (the map shows no changes until it is published again),
 * so the viewer never shows half of what changed as all of it.
 */
export function parseChanges(x: unknown): Changes | null {
  if (!x || typeof x !== 'object') return null
  const c = x as Changes
  const both = (v: { added?: unknown; removed?: unknown } | undefined) => Array.isArray(v?.added) && Array.isArray(v?.removed)
  if (!both(c.endpoints) || !both(c.crossings) || !both(c.dependencies) || !both(c.parts) || !Array.isArray(c.moved)) {
    console.warn('This map was published before the viewer told parts and moved files apart: publish it again to see what changed.')
    return null
  }
  return c
}

/** How many things the list names. */
export function changeCount(c: Changes | null | undefined): number {
  if (!c) return 0
  return c.endpoints.added.length + c.endpoints.removed.length + c.crossings.added.length + c.crossings.removed.length + c.dependencies.added.length + c.dependencies.removed.length + c.parts.added.length + c.parts.removed.length + c.moved.length
}

/** "abc1234 · 2 days ago", or what is known of it. */
export function sinceText(since: Changes['since'], now = Date.now()): string {
  if (!since) return 'the upload before'
  return [since.commit ? `${since.commit.slice(0, 7)}${since.dirty ? '+' : ''}` : '', ago(since.at, now)].filter(Boolean).join(' · ')
}

/** A node's component, as the store counts dependencies: the node holding a file, or the node itself. */
const componentOf = (tree: Tree, i: number) => (tree.els[i].metadata?.path ? tree.parent[i] : i)
const topOf = (tree: Tree, i: number) => { while (tree.depth[i] > 1) i = tree.parent[i]; return i }

/**
 * Per relation of the tree: whether it makes a crossing or a dependency that is new since the
 * upload before. Those are the arrows the lens draws green.
 */
export function newRelations(tree: Tree, changed: Changes | null | undefined): boolean[] {
  const n = tree.rels.length / 2
  if (!changed) return new Array(n).fill(false)
  const crossings = new Set(changed.crossings.added.map(p => `${p.from}>${p.to}`))
  const deps = new Set(changed.dependencies.added.map(p => `${p.from}>${p.to}`))
  const id = (i: number) => tree.els[i].id
  return Array.from({ length: n }, (_, k) => {
    const s = tree.rels[k * 2], t = tree.rels[k * 2 + 1]
    // A type-only import is never a dependency the store counts, so it is never new.
    if (tree.relKind[k] === 'types') return false
    return crossings.has(`${id(topOf(tree, s))}>${id(topOf(tree, t))}`) || deps.has(`${id(componentOf(tree, s))}>${id(componentOf(tree, t))}`)
  })
}

/**
 * One change, as the panel's list, the journey and the map show it: what kind, which way, its
 * words, and the cards it is at in this tree (-1 where gone). `a`, `b`: a pair's two ends; an
 * endpoint's or a part's card in `a`; a moved file's card in `a` and the part it left in `b`.
 * `key`: the change in the address's words, the same in any tree: its kind, then a pair's two ids,
 * a part's id, a moved file's path or an endpoint's title (`dependency~viewer.controls~viewer.rendering`).
 */
export interface ChangeItem {
  kind: 'endpoint' | 'crossing' | 'dependency' | 'part' | 'moved'
  how: 'added' | 'removed' | 'moved'
  title: string
  a: number
  b: number
  key: string
}

/** Every change in list order: endpoints, parts, moved files, crossings, dependencies; new before removed. */
export function changeItems(tree: Tree, c: Changes): ChangeItem[] {
  const idx = (id: string | null | undefined) => (id == null ? -1 : tree.byId.get(id) ?? -1)
  const path = new Map<string, number>()
  for (let i = 1; i < tree.size; i++) { const p = tree.els[i].metadata?.path; if (p) path.set(p, i) }
  const pair = (kind: ChangeItem['kind'], how: ChangeItem['how']) => (p: Pair): ChangeItem => ({ kind, how, title: p.title, a: idx(p.from), b: idx(p.to), key: `${kind}~${p.from}~${p.to}` })
  return [
    ...c.endpoints.added.map((e): ChangeItem => ({ kind: 'endpoint', how: 'added', title: e.title, a: idx(e.at), b: -1, key: `endpoint~${e.title}` })),
    ...c.endpoints.removed.map((e): ChangeItem => ({ kind: 'endpoint', how: 'removed', title: e.title, a: -1, b: -1, key: `endpoint~${e.title}` })),
    ...c.parts.added.map((p): ChangeItem => ({ kind: 'part', how: 'added', title: p.title, a: idx(p.id), b: -1, key: `part~${p.id}` })),
    ...c.parts.removed.map((p): ChangeItem => ({ kind: 'part', how: 'removed', title: p.title, a: -1, b: -1, key: `part~${p.id}` })),
    ...c.moved.map((m): ChangeItem => ({ kind: 'moved', how: 'moved', title: `${m.title}: ${m.fromTitle ?? 'the top'} → ${m.toTitle ?? 'the top'}`, a: path.get(m.path) ?? -1, b: idx(m.from), key: `moved~${m.path}` })),
    ...c.crossings.added.map(pair('crossing', 'added')), ...c.crossings.removed.map(pair('crossing', 'removed')),
    ...c.dependencies.added.map(pair('dependency', 'added')), ...c.dependencies.removed.map(pair('dependency', 'removed')),
  ]
}

/** The arrows gone since the upload before whose two ends are both still on the map: drawn as ghost routes. */
export const ghostPairs = (items: ChangeItem[]) => items.filter(c => c.how === 'removed' && (c.kind === 'dependency' || c.kind === 'crossing') && c.a > 0 && c.b > 0)

/**
 * Per node, how many changes touch it or something inside it, each change counted once: a new
 * endpoint or part at its card, a moved file at its card and at the part it left, a crossing or a
 * dependency (new or removed) at both its ends, where they still exist.
 */
export function changeCounts(tree: Tree, changed: Changes): Float64Array {
  const sum = new Float64Array(tree.size)
  for (const c of changeItems(tree, changed)) {
    const hit = new Set<number>()
    for (let i of [c.a, c.b]) for (; i > 0; i = tree.parent[i]) hit.add(i)
    for (const i of hit) sum[i]++
  }
  return sum
}

/** The Changed lens: a card is lit where something changed at it or inside it. Null with no earlier upload. */
export function changeLens(tree: Tree): Lens | null {
  if (!changeCount(tree.changed)) return null
  const raw = changeCounts(tree, tree.changed!)
  const heat = new Float32Array(tree.size)
  for (let i = 0; i < tree.size; i++) heat[i] = raw[i] > 0 ? 1 : 0
  return { name: 'changed', label: `Changed since ${sinceText(tree.changed!.since)}`, raw, heat, unit: 'changes' }
}

const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e }

const SECTIONS: [ChangeItem['kind'], ChangeItem['how'], string][] = [
  ['endpoint', 'added', 'New endpoints'], ['endpoint', 'removed', 'Removed endpoints'],
  ['part', 'added', 'New parts'], ['part', 'removed', 'Removed parts'], ['moved', 'moved', 'Files moved to another part'],
  ['crossing', 'added', 'New crossings between processes'], ['crossing', 'removed', 'Removed crossings'],
  ['dependency', 'added', 'New dependencies between components'], ['dependency', 'removed', 'Removed dependencies'],
]

/**
 * The list of what changed, for the panel: each change still on the map a jump to it (`go`, by its
 * place in changeItems); a removed thing whose ends are gone is named only.
 */
export function renderChanges(panel: HTMLElement, tree: Tree, act: { go: (k: number) => void; compare: (on: boolean) => void }) {
  const go = act.go
  const c = tree.changed
  if (!c) return
  const items = changeItems(tree, c)
  const head = el('div', 'd-head')
  head.append(el('span', 'd-kind', 'Changed'), el('h2', '', `${changeCount(c)} changes since ${sinceText(c.since)}`))
  // Held, the map shows the structure before; let go, the current one (C on a keyboard does the same).
  const hold = el('button', 'd-hold', 'Hold to see before')
  hold.title = 'Hold (or hold C) to see the structure of the upload before; let go to come back'
  hold.setAttribute('aria-pressed', 'false')
  const press = (on: boolean) => { if ((hold.getAttribute('aria-pressed') === 'true') === on) return; hold.setAttribute('aria-pressed', String(on)); act.compare(on) }
  hold.addEventListener('pointerdown', e => { hold.setPointerCapture(e.pointerId); press(true) })
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) hold.addEventListener(t, () => press(false))
  hold.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); press(true) } })
  hold.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') press(false) })
  hold.addEventListener('blur', () => press(false))
  hold.addEventListener('contextmenu', e => e.preventDefault())
  const parts: HTMLElement[] = [head, el('p', 'd-hint', `Compared with the upload before this one${c.since?.at ? `, made ${new Date(c.since.at).toLocaleString()}` : ''}. New things are lit on the map and new arrows draw in green; removed arrows whose ends are still here are ghost routes. Hold C, or the button, to see the structure as it was; pick a change to go to it.`), hold]
  for (const [kind, how, title] of SECTIONS) {
    const rows = items.flatMap((it, k) => (it.kind === kind && it.how === how ? [[it, k] as const] : []))
    if (!rows.length) continue
    const box = el('section', 'd-outline d-changes')
    box.append(el('h3', '', `${title} · ${rows.length}`))
    const ul = el('ul')
    ul.setAttribute('aria-label', title)
    for (const [it, k] of rows) {
      const li = el('li')
      const reachable = it.a > 0
      const row = el(reachable ? 'button' : 'span', `d-rel${it.how === 'removed' ? ' d-gone' : ''}`)
      row.append(el('b', '', it.title))
      // In the architecture an endpoint is the file that serves it.
      if (it.kind === 'endpoint' && reachable && !tree.els[it.a].metadata?.method) row.append(el('span', '', tree.els[it.a].title))
      if (it.how === 'removed' && reachable) row.append(el('span', '', 'ghost route'))
      if (reachable) (row as HTMLButtonElement).onclick = () => go(k)
      li.append(row)
      ul.append(li)
    }
    box.append(ul)
    parts.push(box)
  }
  panel.replaceChildren(...parts)
  panel.classList.add('outline')
  panel.hidden = false
}
