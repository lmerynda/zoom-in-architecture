import { same, type RankPlace, type View } from './controls/logic'

/**
 * What a place is in words, for its address: the card you are in (`in`) and the selected card
 * (`at`), both when both are set, so a link reopens the view and not only the selection; a file and
 * line when reading code; the lens, and `change`, the change gone to under the Changed lens (its
 * words: ChangeItem.key). `req` is the request last looked at in the Requests view: it rides along
 * in the other views so that switching back returns to it, and in the Requests view it is the
 * request being followed while the selection is a stop outside it (undefined: keep the address's
 * own, null: drop it). `problem`: the problem open in the panel (problems.ts), and
 * `whatif` while its what-if is previewed. `rank`: the selected card's Why open, or its comparison.
 * `from`: of a request's several callers, the one its route is followed from (kept like `req`).
 */
export interface PlaceWords { at: string | null; in?: string | null; file?: string | null; line?: number | null; lens?: string | null; change?: string | null; req?: string | null; from?: string | null; wire?: string | null; call?: string | null; cite?: string | null; problem?: string | null; whatif?: boolean; rank?: RankPlace | null }

/** The address of a place: the page's model and view, then the place's own words. */
export function placeUrl(search: string, w: PlaceWords): string {
  const q = new URLSearchParams(search)
  for (const k of ['at', 'in', 'file', 'line', 'lens', 'change', 'wire', 'call', 'cite', 'problem', 'whatif', 'rank']) q.delete(k)
  if (w.req !== undefined) q.delete('req')
  if (w.from !== undefined) q.delete('from')
  // The place first, then the selection in it; a selection that is the place itself is said once.
  if (w.in && w.in !== w.at) q.set('in', w.in)
  if (w.at) q.set('at', w.at)
  if (w.file) q.set('file', w.file)
  // Line 1 too: a file being read at its top is still being read.
  if (w.line && w.line >= 1) q.set('line', String(w.line))
  if (w.lens && w.lens !== 'structure') q.set('lens', w.lens)
  if (w.lens === 'changed' && w.change) q.set('change', w.change)
  if (w.req) q.set('req', w.req)
  if (w.from) q.set('from', w.from)
  // An arrow being followed: its two cards, the call open on it, and which of its cited lines show.
  if (w.wire) q.set('wire', w.wire)
  if (w.wire && w.call) q.set('call', w.call)
  if (w.wire && w.call && w.cite) q.set('cite', w.cite)
  // A problem open in the panel, and its what-if when previewed.
  if (w.problem) q.set('problem', w.problem)
  if (w.problem && w.whatif) q.set('whatif', '1')
  // The selected card's Why, or its comparison with the card ranked next.
  if (w.at && w.rank) q.set('rank', w.rank)
  // A path's slashes and the tildes between a wire's or a problem's ids read as typed: neither needs escaping in a query.
  return `?${q.toString().replace(/%2F/g, '/').replace(/%7E/g, '~')}`
}

interface Entry extends View { k: number }

/**
 * Places are the browser's history: every place you leave is an entry, so the browser's Back and
 * Forward work like the map's, the address names where you are, and a link opens there. The
 * current entry follows the view as it moves; leaving it pushes a new one. Camera and selection
 * live in the entry's state; the address holds only words (a card's id, a file, a line, a lens).
 */
export class Places {
  /** Called when the browser moves to another entry: fly there. */
  onGo: (v: View) => void = () => {}

  constructor(private words: (v: View) => PlaceWords, private viewportW: () => number) {
    addEventListener('popstate', e => { const s = e.state as Entry | null; if (s && typeof s.z === 'number') this.onGo(s) })
  }

  /** Which entry of the visit is the current one: 0 for the first. */
  get k() { return (history.state as Entry | null)?.k ?? 0 }

  /** The current entry becomes this view, without adding one. */
  update(v: View) {
    this.moved(v)
    const url = placeUrl(location.search, this.words(v))
    history.replaceState({ ...v, k: this.k } satisfies Entry, '', url)
  }

  /** Where the current entry started, while nothing has moved since: leaving it again adds nothing. */
  private fresh: View | null = null

  /**
   * Leaving `from` for `to` (by default, for wherever the view goes next): `from` keeps its entry
   * and `to` gets a new one. Leaving a place just arrived at, before it moved, adds nothing.
   */
  record(from: View, to: View = from) {
    if (this.fresh && same(this.fresh, from, this.viewportW())) return
    const k = this.k
    history.replaceState({ ...from, k } satisfies Entry, '', placeUrl(location.search, this.words(from)))
    history.pushState({ ...to, k: k + 1 } satisfies Entry, '', placeUrl(location.search, this.words(to)))
    this.fresh = to === from ? from : null
  }

  /** The view moved on from where its entry started. */
  moved(v: View) { if (this.fresh && !same(this.fresh, v, this.viewportW())) this.fresh = null }

  /** Back one place; false when this is the first place of the visit. */
  /** Whether Back has a place of this visit to go to. */
  get canBack() { return this.k > 0 }

  back(): boolean {
    if (this.k <= 0) return false
    history.back()
    return true
  }

  forward() { history.forward() }
}
