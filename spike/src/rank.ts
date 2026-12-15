// Laid out by coupling, why a card ranks where it does: the two things the rank adds up (breadth,
// the share of its siblings it reaches; volume, its relations on a log scale against the busiest
// sibling), whom it reaches and the strongest single relationship, with a way to its source; and the
// card ranked next to it, side by side. Rank says how central a card is, never that it is wrong.
import { rankParts, type RankParts } from './layout'
import type { Tree } from './model'
import type { RankPlace } from './controls/logic'

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

const pct = (v: number) => v.toFixed(2)
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/** The card a rank is best compared with: #2 for #1, else the one ranked just above it. */
export function rival(tree: Tree, i: number, rank: Int32Array): number {
  const want = rank[i] === 1 ? 2 : rank[i] - 1
  return tree.children[tree.parent[i]].find(k => rank[k] === want) ?? -1
}

/** The rank's parts in words: breadth, volume and their sum, as rankKey adds them. */
export function rankWords(tree: Tree, p: RankParts): { breadth: string; volume: string; score: string } {
  const others = p.peers - 1
  return {
    breadth: `Breadth ${pct(p.breadth)}: reaches ${p.partners.length} of ${plural(others, 'sibling')}`,
    volume: `Volume ${pct(p.volume)}: ${plural(p.relations, 'relation')} across its edge, half weight on a log scale against the busiest sibling's ${p.busiest}`,
    score: `Rank score ${pct(p.score)} = breadth ${pct(p.breadth)} + volume ${pct(p.volume)}, of at most 1.50`,
  }
}

export interface WhyActions {
  /** The box open (its siblings outlined, and the compared card's while comparing), or closed (null). */
  show: (s: { partners: number[]; compared: number[] | null } | null) => void
  /** Opens the arrow between two cards: every relation it carries, each with its lines. */
  inspect: (a: number, b: number) => void
  select: (i: number) => void
  /** Frames cards together at their level: the card and those its Why or its comparison is about. */
  frame: (cards: number[]) => void
  /** Brings an answer the panel holds into view. */
  reveal: (e: HTMLElement) => void
}

/**
 * "Why #1?": a fold under the card's rank in its panel. Open, it explains the rank and the map
 * outlines the siblings it reaches and frames the card among them; Compare with #2 sets the next
 * card's parts beside it, frames the two together and brings the comparison into view. Built open
 * (`why`) or comparing (`compare`) when a place sets it back.
 */
export function whyRank(tree: Tree, i: number, w: Float64Array, key: Float64Array, rank: Int32Array, act: WhyActions, state: RankPlace | null = null): HTMLElement {
  const p = rankParts(tree, i, w, key, rank)
  const box = el('details', 'd-why-rank')
  const sum = el('summary', '', `Why #${p.rank}?`)
  box.append(sum)
  const words = rankWords(tree, p)
  const top = p.partners[0]
  const lines: HTMLElement[] = [
    el('p', '', `Ranked by connection among its ${plural(p.peers, 'sibling')}: breadth weighs most and volume adds to it; equal scores keep the map's order.`),
    el('p', 'd-rank-part', words.breadth),
    el('p', 'd-rank-part', words.volume),
    el('p', 'd-rank-sum', words.score),
  ]
  if (top) {
    const strongest = el('p', 'd-rank-strong')
    strongest.append(`Strongest relationship: with ${tree.els[top.sibling].title}, ${plural(top.count, 'relation')}. `)
    const src = el('button', 'd-link', 'Open its relations and lines')
    src.onclick = () => act.inspect(i, top.sibling)
    strongest.append(src)
    lines.push(strongest)
    const ul = el('ul', 'd-rank-partners')
    ul.setAttribute('aria-label', 'Siblings it reaches')
    for (const q of p.partners) {
      const li = el('li')
      const b = el('button', 'd-rel')
      b.append(el('b', '', tree.els[q.sibling].title), el('span', '', plural(q.count, 'relation')))
      b.onclick = () => act.inspect(i, q.sibling)
      li.append(b)
      ul.append(li)
    }
    lines.push(ul)
  } else lines.push(el('p', '', 'It shares no relation with any sibling.'))
  lines.push(
    el('p', 'd-hint', `The Coupling colour lens shades by relations crossing a card's edge (${p.relations} here), not by this rank: a card many relations cross can rank below one that reaches more of its siblings.`),
    el('p', 'd-hint', 'Central is not guilty: a shell or a hub may be doing its job. Problems are listed apart.'),
  )
  const other = rival(tree, i, rank)
  const compareBox = el('div', 'd-rank-compare')
  const partners = p.partners.map(q => q.sibling)
  /** The compared card's siblings while comparing, else null. */
  let compared: number[] | null = null
  if (other > 0) {
    const q = rankParts(tree, other, w, key, rank)
    const cmp = el('button', 'd-whatif-toggle')
    const set = (on: boolean) => {
      compared = on ? q.partners.map(x => x.sibling) : null
      cmp.setAttribute('aria-pressed', String(on))
      cmp.textContent = on ? `Hide #${rank[other]}` : `Compare with #${rank[other]}`
      compareBox.replaceChildren(...(on ? [compareTable(tree, p, i, q, other, act)] : []))
    }
    set(state === 'compare')
    cmp.onclick = () => {
      const on = !compared
      // Framed first: the place left is recorded as it was, without the comparison.
      if (on) act.frame([i, other])
      set(on)
      act.show({ partners, compared })
      if (on) act.reveal(compareBox)
    }
    lines.push(cmp, compareBox)
  }
  box.append(...lines)
  // Opened by the reader, not rebuilt open with the panel, the map shows the card among the siblings it reaches.
  let rebuilt = state != null
  box.addEventListener('toggle', () => {
    if (box.open && !rebuilt) act.frame([i, ...partners])
    act.show(box.open ? { partners, compared } : null)
    rebuilt = false
  })
  box.open = state != null
  return box
}

/** Two cards' rank parts side by side, the larger of each in bold. */
function compareTable(tree: Tree, a: RankParts, i: number, b: RankParts, j: number, act: WhyActions): HTMLElement {
  const t = el('table', 'd-rank-table')
  const head = el('tr')
  head.append(el('th'), el('th', '', `#${a.rank} ${tree.els[i].title}`))
  const other = el('th')
  const go = el('button', 'd-link', `#${b.rank} ${tree.els[j].title}`)
  go.onclick = () => act.select(j)
  other.append(go)
  head.append(other)
  t.append(head)
  const row = (name: string, x: number, y: number, fx: string, fy: string) => {
    const tr = el('tr')
    const ca = el('td', x > y ? 'more' : '', fx), cb = el('td', y > x ? 'more' : '', fy)
    tr.append(el('th', '', name), ca, cb)
    t.append(tr)
  }
  row('Siblings reached', a.partners.length, b.partners.length, `${a.partners.length} of ${a.peers - 1}`, `${b.partners.length} of ${b.peers - 1}`)
  row('Relations', a.relations, b.relations, String(a.relations), String(b.relations))
  row('Breadth', a.breadth, b.breadth, pct(a.breadth), pct(b.breadth))
  row('Volume', a.volume, b.volume, pct(a.volume), pct(b.volume))
  row('Score', a.score, b.score, pct(a.score), pct(b.score))
  const wrap = el('div')
  wrap.append(t, el('p', 'd-hint', compareWords(tree, a, i, b, j)))
  return wrap
}

/**
 * Why the higher ranked of two siblings stands first, as their parts say it: by breadth (and whether
 * volume agreed or was outweighed), by volume when they reach as many siblings, or, when their
 * scores are equal, that nothing in the rank tells them apart and the map's order puts one first.
 * A difference that shows only past the two decimals the table prints is said too.
 */
export function compareWords(tree: Tree, a: RankParts, i: number, b: RankParts, j: number): string {
  const [hi, h, lo, l] = a.rank <= b.rank ? [a, i, b, j] : [b, j, a, i]
  const name = (p: RankParts, k: number) => `#${p.rank} ${tree.els[k].title}`
  const reach = (p: RankParts) => `${p.partners.length} of ${plural(p.peers - 1, 'sibling')}`
  const rels = `${plural(hi.relations, 'relation')} against ${lo.relations}`
  if (hi.score === lo.score) {
    // Volume grows with relations, so equal breadth and an equal score mean equal relations too.
    const same = hi.partners.length === lo.partners.length
      ? `Both reach ${reach(hi)} and have ${plural(hi.relations, 'relation')}`
      : `${tree.els[h].title} reaches ${reach(hi)} and ${tree.els[l].title} ${reach(lo)}, with ${rels}, and they weigh the same`
    return `${same}. Their coupling scores are equal; original map order puts ${tree.els[h].title} first.`
  }
  const close = pct(hi.score) === pct(lo.score) ? ` Their scores differ only past two decimals: ${hi.score.toFixed(3)} against ${lo.score.toFixed(3)}.` : ''
  if (hi.partners.length === lo.partners.length) return `Both reach ${reach(hi)}; volume decides: ${rels}.${close}`
  const wider = `${reach(hi)} against ${lo.partners.length}`
  if (hi.breadth > lo.breadth) {
    const vol = hi.relations === lo.relations ? `, with ${plural(hi.relations, 'relation')} each` : hi.relations > lo.relations ? ` and has more relations (${rels})` : `, which outweighs ${name(lo, l)}'s larger volume (${rels})`
    return `${name(hi, h)} reaches more of its siblings (${wider})${vol}.${close}`
  }
  return `${name(hi, h)} reaches fewer of its siblings (${wider}), but its larger volume outweighs that (${rels}).${close}`
}
