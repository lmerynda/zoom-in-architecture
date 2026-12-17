// The investigation path: one bar under the toolbar that Requests, Problems and Changed share. It
// shows the stops of the investigation under way (a request's route, the map's problems, what
// changed), where you are among them, Previous and Next, and leaves on Esc. The page decides which
// investigation is under way; the bar only shows it and says what was picked.
import './journey.css'

/** How a stop is drawn: a request's step seen running or only read from code, a change's way, a problem's kind. */
export type StopTone = 'observed' | 'inferred' | 'unsupported' | 'plain' | 'added' | 'removed' | 'moved' | 'cycle' | 'grain' | 'coupling'

export interface Stop {
  label: string
  /** A second line: a step's line and stores, a problem's uses. */
  sub?: string
  tone: StopTone
  /** The tooltip and the screen reader's longer words. */
  title?: string
}

export interface Journey {
  kind: 'request' | 'problems' | 'changes'
  title: string
  stops: Stop[]
  /** Stops in sequence, joined by arrows (a request), rather than a list. */
  route: boolean
  /** The stop in focus now; -1 none yet. */
  at: number
  go: (k: number) => void
  leave: () => void
  /** What the tones mean here, beside the title. */
  legend?: string
  /** Why there are no stops to show, said where they would be. */
  note?: string
  /**
   * Stop `at` is one of several alternatives (a request's callers, each calling it on its own): the
   * others stand beside it, joined by "or", never as stops in sequence; `choose` takes another.
   */
  fork?: { at: number; options: Stop[]; chosen: number; choose: (k: number) => void }
  /** One more action beside Previous and Next ("Resume in Requests"). */
  extra?: { text: string; label: string; href?: string; run?: () => void }
}

const KIND_WORD: Record<Journey['kind'], string> = { request: 'Request', problems: 'Problems', changes: 'Changed' }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

/**
 * The bar. `show` draws a journey anew when its key changes and only moves the current stop
 * otherwise, so focus inside the bar survives the page's steady redraws.
 */
export class JourneyBar {
  readonly el = el('nav')
  private journey: Journey | null = null
  private key = ''

  constructor(parent: HTMLElement = document.body) {
    this.el.id = 'journey'
    this.el.hidden = true
    parent.append(this.el)
    this.el.addEventListener('keydown', e => {
      const j = this.journey
      if (!j) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); j.leave(); return }
      const stops = [...this.el.querySelectorAll<HTMLButtonElement>('.j-stop')], at = stops.indexOf(document.activeElement as HTMLButtonElement)
      if (at < 0) return
      const next = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? stops.length - 1 : -2
      if (next === -2) return
      e.preventDefault()
      stops[Math.max(0, Math.min(stops.length - 1, next))].focus()
    })
  }

  get current(): Journey | null { return this.journey }

  /** The bar's height on screen, 0 while hidden. */
  get height(): number { return this.el.hidden ? 0 : this.el.getBoundingClientRect().height }

  show(j: Journey | null, key = '') {
    if (!j) {
      if (!this.journey) return
      const inside = this.el.contains(document.activeElement)
      this.journey = null
      this.key = ''
      this.el.hidden = true
      this.el.replaceChildren()
      document.body.classList.remove('journeying')
      // Focus was in the bar: it goes to the map rather than to the page.
      if (inside) document.querySelector<HTMLElement>('#stage canvas')?.focus()
      return
    }
    const fresh = key !== this.key || !this.journey
    this.journey = j
    if (fresh) { this.key = key; this.draw(j) }
    else {
      this.mark(j.at)
      // A link out (Resume in Requests) names the stop current now, not the one it was drawn at.
      const a = this.el.querySelector<HTMLAnchorElement>('a.j-extra')
      if (a && j.extra?.href && a.getAttribute('href') !== j.extra.href) a.href = j.extra.href
    }
  }

  private draw(j: Journey) {
    const inside = this.el.contains(document.activeElement)
    const focusedAt = inside ? [...this.el.querySelectorAll('.j-stop')].indexOf(document.activeElement as Element) : -1
    this.el.className = `j-${j.kind}`
    this.el.setAttribute('aria-label', `${KIND_WORD[j.kind]}: ${j.title}`)
    const head = el('div', 'j-head')
    head.append(el('span', 'j-kind', KIND_WORD[j.kind]), el('b', 'j-title', j.title))
    if (j.legend) head.append(el('span', 'j-legend', j.legend))
    const list = el('ol', `j-stops${j.route ? ' j-route' : ''}`)
    const stop = (s: Stop, cls: string) => {
      const b = el('button', `${cls} t-${s.tone}`)
      b.type = 'button'
      b.append(el('span', 'j-label', s.label))
      if (s.sub) b.append(el('small', '', s.sub))
      b.title = s.title ?? [s.label, s.sub].filter(Boolean).join(' · ')
      return b
    }
    j.stops.forEach((s, k) => {
      const li = el('li')
      const f = j.fork?.at === k ? j.fork : null
      if (f) {
        // Alternatives side by side, the one followed counted as the stop; no arrow joins them.
        li.className = 'j-fork'
        li.setAttribute('role', 'group')
        li.setAttribute('aria-label', `Called by any of ${f.options.length}, each on its own: ${f.options[f.chosen].label} followed`)
        f.options.forEach((o, q) => {
          if (q) li.append(el('span', 'j-or', 'or'))
          const b = q === f.chosen ? stop(s, 'j-stop') : stop(o, 'j-alt')
          if (q === f.chosen) b.onclick = () => j.go(k)
          else { b.setAttribute('aria-label', `Follow from ${o.label} instead`); b.onclick = () => f.choose(q) }
          li.append(b)
        })
      } else {
        const b = stop(s, 'j-stop')
        b.onclick = () => j.go(k)
        li.append(b)
      }
      list.append(li)
    })
    const nav = el('div', 'j-nav')
    const button = (text: string, label: string, run: () => void, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = run; return b }
    const n = j.stops.length
    if (n) {
      const pos = el('span', 'j-pos')
      pos.setAttribute('aria-live', 'polite')
      nav.append(button('←', 'Previous stop', () => this.step(-1), 'j-prev'), pos, button('→', 'Next stop', () => this.step(1), 'j-next'))
    }
    if (j.extra) {
      const x = j.extra
      if (x.href) { const a = el('a', 'j-extra', x.text); a.href = x.href; a.setAttribute('aria-label', x.label); nav.append(a) }
      else nav.append(button(x.text, x.label, () => x.run?.(), 'j-extra'))
    }
    nav.append(button('×', 'Leave this investigation (Esc)', () => j.leave(), 'j-close'))
    const shown = !!n || !!j.note
    this.el.replaceChildren(head, n || !j.note ? list : el('p', 'j-note', j.note), nav)
    this.el.hidden = !shown
    document.body.classList.toggle('journeying', shown)
    this.mark(j.at)
    if (focusedAt >= 0) this.el.querySelectorAll<HTMLElement>('.j-stop')[Math.min(focusedAt, n - 1)]?.focus({ preventScroll: true })
  }

  /** The current stop: marked, counted and scrolled into the bar's view. */
  private mark(at: number) {
    const j = this.journey
    if (!j) return
    j.at = at
    const stops = this.el.querySelectorAll<HTMLElement>('.j-stop')
    stops.forEach((b, k) => { if (k === at) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current') })
    const pos = this.el.querySelector('.j-pos')
    if (pos) pos.textContent = at >= 0 ? `${at + 1} / ${j.stops.length}` : `${j.stops.length} stop${j.stops.length === 1 ? '' : 's'}`
    const cur = at >= 0 ? stops[at] : null
    const list = this.el.querySelector<HTMLElement>('.j-stops')
    if (cur && list) {
      // Both measured from the bar (their offset parent): the stop's place inside the list's scroll.
      const l = cur.offsetLeft - list.offsetLeft, r = l + cur.offsetWidth
      // Centred where it fits; a stop wider than the list shows its start.
      if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth) list.scrollLeft = Math.max(0, l - Math.max(0, list.clientWidth - cur.offsetWidth) / 2)
    }
  }

  /** Previous or next: from the current stop, round the ends; the first or last when none is current. */
  step(dir: 1 | -1) {
    const j = this.journey
    if (!j || !j.stops.length) return
    const n = j.stops.length
    j.go(j.at < 0 ? (dir > 0 ? 0 : n - 1) : (j.at + dir + n) % n)
  }
}
