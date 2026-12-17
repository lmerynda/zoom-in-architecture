import type { Tree } from './model'
import { strands } from './wire'
import { relationsAcross } from './details'

/**
 * The first visit as a demonstration rather than a catalogue: one connection on the map is offered
 * to follow, the one whose calls are best backed by code on both ends, so the first thing a reader
 * does is go from the landscape into the two lines that make a link, and back.
 */

/** The connection a first visit offers: two top-level cards and the relations between them. */
export interface Demo { s: number; t: number; rels: number[]; calls: number; both: number; via: string; handoffs: number }

/** The top-level card holding n (n itself at the top). */
const topOf = (tree: Tree, n: number) => { let a = n; while (tree.parent[a] > 0) a = tree.parent[a]; return a }

/**
 * The best connection to follow first: between two top-level cards, with the most runtime calls
 * cited on both ends (a call and what answers it), then the most cited at all; null on a map with
 * no cited runtime call (a sample, a map of one process). Only calls count: a hand-off (a file one
 * end writes and the other reads, a map link's `through`) has no answer to show, so it is no demonstration.
 */
export function demoWire(tree: Tree): Demo | null {
  const pairs = new Map<string, [number, number]>()
  for (let k = 0; k < tree.relKind.length; k++) {
    if (tree.relKind[k] !== 'runtime' || tree.relThrough[k] || !(tree.relEvidence[k] ?? []).some(e => e.code != null)) continue
    const a = topOf(tree, tree.rels[k * 2]), b = topOf(tree, tree.rels[k * 2 + 1])
    if (a === b || a <= 0 || b <= 0) continue
    const [s, t] = a < b ? [a, b] : [b, a]
    pairs.set(`${s}>${t}`, [s, t])
  }
  let best: Demo | null = null, score = -1
  for (const [s, t] of pairs.values()) {
    const rels = relationsAcross(tree, s, t)
    const list = strands(tree, s, t, rels).filter(x => x.kind === 'runtime' && !x.through)
    // A call shown with what answers it: a request and the handler its route reaches, not two lines that merely stand on both ends.
    const both = list.filter(x => x.units.some(u => u.near != null && u.far != null)).length
    const cited = list.filter(x => x.near.length || x.far.length).length
    const sc = both * 1000 + cited * 10 + list.length
    if (sc <= score) continue
    score = sc
    const vias = new Set(list.map(x => x.via).filter(Boolean))
    // Asked from the side that calls: most calls leave it; even, the client (a web app, a UI) asks.
    const out = list.filter(x => x.dir === 1).length * 2 - list.length
    const client = (i: number) => /web|ui|front|client|mobile|browser/i.test(`${tree.els[i].kind} ${tree.els[i].technology}`)
    const flip = out < 0 || (out === 0 && client(t) && !client(s))
    const handoffs = rels.filter(k => tree.relKind[k] === 'runtime' && tree.relThrough[k]).length
    best = { s: flip ? t : s, t: flip ? s : t, rels, calls: list.length, both, via: vias.size === 1 ? [...vias][0] : '', handoffs }
  }
  return best
}

/** The demonstration's invitation in words: the question, and what following it shows. */
export function demoWords(tree: Tree, d: Demo): { question: string; promise: string } {
  const S = tree.els[d.s].title, T = tree.els[d.t].title
  // Hand-offs the arrow carries too are counted apart: what follows a call is shown only for calls.
  const calls = `${d.calls} ${d.via ? `${d.via} ` : ''}call${d.calls === 1 ? '' : 's'}${d.handoffs ? ` and ${d.handoffs} hand-off${d.handoffs === 1 ? '' : 's'}` : ''}`
  return {
    question: `How does ${S} talk to ${T}?`,
    promise: d.both ? `${calls}; follow a call to the line that makes it and the line that answers it.` : `${calls}, each backed by the lines that make it.`,
  }
}

/** On a map with nothing to follow, the place to start: the top-level card with parts inside that is most connected. */
export function startPart(tree: Tree, relationsOf: (i: number) => { out: unknown[]; inn: unknown[] }): number {
  let best = -1, n = -1
  for (const i of tree.children[0]) {
    if (!tree.children[i].length) continue
    const r = relationsOf(i), k = r.out.length + r.inn.length
    if (k > n) { n = k; best = i }
  }
  return best
}

/**
 * Where a visit stands, as far as the welcome is concerned: the card selected, the card the camera
 * has gone into (a wheel deep enough to enter one), the arrow followed, the problem open and the
 * problem list, the lens, and whether code is being read.
 */
export interface Bearing { at: string | null; in: string | null; wire: string | null; problem: string | null; problems: boolean; lens: string | null; reading: boolean }

/**
 * Whether the reader has gone somewhere of their own since the welcome came up: a selection (a
 * click, a key, a search), a card entered, an arrow followed, a problem or the problem list
 * opened, another lens (Changes), code opened. A pan or a shallow zoom is only looking around.
 */
export function wentOn(from: Bearing, to: Bearing): boolean {
  return (Object.keys(from) as (keyof Bearing)[]).some(k => from[k] !== to[k])
}

/**
 * What the coach says at each step of a followed first link, and where. While the wire is open the
 * lesson is said in the wire's own head (`wire`), so nothing transient stands over the highlighted
 * lines or their navigation; only the step back onto the map, the wire gone, is a toast.
 * `call`: the open call's index, null on the list of strands; `through`: what a hand-off passes ('' for a call).
 */
export function coachLesson(to: { call: number | null } | null, through: string, handoffs: number): { text: string; key: string; where: 'wire' | 'toast' } {
  if (to && to.call == null) return { text: `Each strand is one call${handoffs ? ' or hand-off' : ''}: pick one to see the code on both ends`, key: '', where: 'wire' }
  if (to && through) return { text: `What one side writes, and where the other reads it (${through}) · back a step at a time`, key: 'Esc', where: 'wire' }
  if (to) return { text: 'The call, and what answers it · back a step at a time', key: 'Esc', where: 'wire' }
  return { text: 'Back where you started: scroll for depth, click an arrow to follow it · every control', key: '?', where: 'toast' }
}
