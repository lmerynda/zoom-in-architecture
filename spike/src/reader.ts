const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

import { READ_LH, type Cite, type Offer } from './code'

/** How the reader closed: put down (Back to map, Esc), left for another place, or by the browser's Back or Forward. */
export type CloseHow = 'dismiss' | 'away' | 'history'

/** A prepared file, as the code view keeps it. */
export interface Source { lines: string[]; html: string[]; cited: Map<number, Cite[]>; marks: Map<number, string[]> }

/** Line height of the reader's text, in px; its CSS says the same, and the map's reading column too. */
const LINE_PX = READ_LH
/** The text's padding above the first line; its CSS says the same. */
const PAD_TOP = 8

/**
 * Reading a file: one column of its code over the map, scrolled like any page, its text
 * selectable. The header names it with the line at the top and has Copy and the way back; a rail
 * marks the cited (violet) and marked (cyan) lines, each a click away, and each cited line has a
 * glyph in its gutter that opens the arrow it is evidence for. It opens when asked (double-click,
 * Enter, Read code, a cited line) or when the wheel goes on past a reading column's end: then it
 * opens out of the column, the same line at the same height, and a note says the wheel now scrolls
 * the code. Back to map (Esc) returns to the map where it was.
 */
export class Reader {
  private root = el('section', 'reader')
  private title = el('div', 'reader-title')
  private where = el('code', 'reader-where')
  private copy = el('button', 'reader-copy', 'Copy path:line')
  private backBtn = el('button', 'reader-back')
  private scroller = el('div', 'reader-scroll')
  private pre = el('pre')
  private rail = el('div', 'reader-rail')
  private hint = el('div', 'reader-hint')
  private hintTimer: ReturnType<typeof setTimeout> | undefined
  /** Opened by the wheel: the rest of that scroll (a trackpad's glide too) is the map's, not a scroll of the code. */
  private quiet: ReturnType<typeof setTimeout> | undefined
  private path = ''
  /** Where the last press on the rail went down, in client px. */
  private pressY: number | null = null
  private total = 0
  /**
   * Closed, with the line named and the screen y of its top, so the map can show that line there, and
   * how: put down by the reader (Back to map, Esc), left for another place (back to the parent, a
   * cited arrow), or by the browser moving to a place where it is not open; and the file it held.
   */
  onClose: (at: { line: number; y: number } | null, how: CloseHow, path: string) => void = () => {}
  /** The "← back to <parent>" button: after closing, go to the card it names. */
  onBack: () => void = () => {}
  /** A cited line's glyph: open the arrow it is evidence for. */
  onCite: (c: Cite) => void = () => {}

  constructor() {
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-modal', 'false')
    this.root.hidden = true
    const head = el('header', 'reader-head')
    const actions = el('div', 'reader-actions')
    const close = el('button', 'reader-close', 'Back to map')
    close.title = 'Back to the map, where you were (Esc)'
    close.setAttribute('aria-label', 'Back to map (Esc)')
    close.onclick = () => this.close()
    this.hint.setAttribute('role', 'status')
    this.hint.hidden = true
    this.pre.addEventListener('click', e => {
      const g = (e.target as Element).closest<HTMLElement>('.cite')
      const c = g && this.cites.get(Number(g.dataset.line))?.[Number(g.dataset.k)]
      if (c) this.onCite(c)
    })
    // The parent is gone to first, so the place left is this file, read: Back returns to it.
    this.backBtn.onclick = () => { this.onBack(); this.close('away') }
    this.copy.onclick = () => {
      void navigator.clipboard?.writeText(`${this.path}:${this.line}`).then(() => {
        this.copy.textContent = 'Copied'
        this.copy.classList.add('copied')
        setTimeout(() => { this.copy.textContent = 'Copy path:line'; this.copy.classList.remove('copied') }, 1200)
      }, () => {})
    }
    actions.append(this.copy, close)
    const names = el('div', 'reader-names')
    names.append(this.backBtn, this.title, this.where)
    head.append(names, actions)
    this.scroller.tabIndex = 0
    this.scroller.append(this.pre)
    const body = el('div', 'reader-body')
    // The rail is one stop for the keyboard: Tab reaches its first tick, the arrows (and Home, End)
    // walk the ticks in line order, Enter goes to the line.
    this.rail.setAttribute('role', 'toolbar')
    this.rail.setAttribute('aria-orientation', 'vertical')
    this.rail.setAttribute('aria-label', 'Cited and marked lines')
    this.rail.addEventListener('pointerdown', e => { this.pressY = e.clientY })
    // Whichever tick has focus (by key or by pointer) is the rail's one stop.
    this.rail.addEventListener('focusin', e => { for (const t of this.rail.querySelectorAll('button')) t.tabIndex = t === e.target ? 0 : -1 })
    this.rail.addEventListener('keydown', e => {
      const ticks = [...this.rail.querySelectorAll('button')], k = ticks.indexOf(document.activeElement as HTMLButtonElement)
      const to = e.key === 'ArrowDown' ? k + 1 : e.key === 'ArrowUp' ? k - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? ticks.length - 1 : -2
      if (to === -2 || k < 0) return
      e.preventDefault()
      const t = ticks[Math.max(0, Math.min(ticks.length - 1, to))]
      ticks[k].tabIndex = -1
      t.tabIndex = 0
      t.focus()
    })
    body.append(this.scroller, this.rail, this.hint)
    this.root.addEventListener('wheel', e => {
      if (!this.quiet) return
      e.preventDefault()
      this.hush()
    }, { passive: false })
    this.root.append(head, body)
    this.root.addEventListener('keydown', e => {
      if (e.key === 'Escape') { this.close(); e.stopPropagation() }
    })
    // The line named is the one a third of the way down, where an opened line sits; the reader's
    // own scrolling (opening, going to a line) names the line it went to.
    let pending = 0
    this.scroller.addEventListener('scroll', () => {
      if (Math.abs(this.scroller.scrollTop - this.expect) < 2) return
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => this.name(this.lineAt()))
    })
    document.body.append(this.root)
  }

  get isOpen() { return !this.root.hidden }

  /** Where the reader last scrolled itself to: a scroll event there is its own, not the reader's. */
  private expect = 0
  private line = 1
  private lineAt() { return Math.max(1, Math.min(this.total, Math.floor((this.scroller.scrollTop + this.scroller.clientHeight / 3) / LINE_PX) + 1)) }
  private name(n: number) { this.line = n; this.setWhere(this.path, n) }
  /** The file and line open now, or null when the reader is closed. */
  get reading(): { path: string; line: number } | null { return this.isOpen ? { path: this.path, line: this.line } : null }
  /**
   * The file and line: the path isolated and set left to right whatever script it is in, cut from
   * its start on a phone so the file's own name stays in view, and the line beside it, never cut.
   */
  private setWhere(path: string, line?: number) {
    // The folders, cut from their start on a phone; the file's own name and the line beside them, whole.
    const cut = path.lastIndexOf('/') + 1
    const dir = el('span', 'rw-path'), b = document.createElement('bdi'), file = document.createElement('bdi')
    b.dir = 'ltr'
    b.textContent = path.slice(0, cut)
    dir.append(b)
    file.dir = 'ltr'
    file.className = 'rw-file'
    file.textContent = path.slice(cut)
    this.where.replaceChildren(dir, file, ...(line ? [el('span', 'rw-line', `:${line}`)] : []))
  }

  /** The cited lines open now, with their arrows. */
  private cites = new Map<number, Cite[]>()

  /**
   * Opens `path` (shown as `title`, inside `parent`) at `line`, or says why it cannot. From a reading
   * column on the map (`from`), it opens out of that column: the line at the same height, its text
   * where the column's was, growing from the column's box to the reader's.
   */
  open(path: string, title: string, parent: string, line: number, src: Source | null, retry: () => void, from: Offer['at']) {
    this.path = path
    this.title.textContent = title
    this.backBtn.textContent = `← back to ${parent}`
    this.root.setAttribute('aria-label', `Code of ${path}`)
    this.root.hidden = false
    this.rail.replaceChildren()
    if (!src) {
      this.total = 0
      this.setWhere(path)
      const again = el('button', '', 'Try again')
      again.onclick = retry
      const box = el('div', 'reader-none')
      box.append(el('p', '', 'Source unavailable: the viewer could not fetch this file.'), again)
      this.pre.replaceChildren(box)
      return
    }
    this.total = src.lines.length
    this.pre.innerHTML = src.html.join('')
    this.cites = src.cited
    // A glyph in each cited line's gutter, one per arrow it is evidence for.
    for (const [n, cs] of src.cited) {
      const span = this.pre.children[n - 1]
      if (!span) continue
      cs.slice(0, 2).forEach((c, k) => {
        const g = el('button', c.out ? 'cite' : 'cite in', c.out ? '→' : '←')
        g.dataset.line = String(n)
        g.dataset.k = String(k)
        g.title = c.label
        g.setAttribute('aria-label', c.label)
        g.style.left = `${2 + k * 14}px`
        span.prepend(g)
      })
    }
    // The rail: a tick per cited or marked line, where it falls in the file.
    // In line order, top to bottom, as they stand on the rail.
    for (const n of [...new Set([...src.cited.keys(), ...src.marks.keys()])].sort((a, b) => a - b)) {
      if (n < 1 || n > this.total) continue
      const t = el('button', src.cited.has(n) ? 'cited' : 'mark')
      t.style.top = `${((n - 1) / this.total) * 100}%`
      t.title = `Line ${n}${src.marks.get(n) ? ` · ${src.marks.get(n)!.join(', ')}` : ''}${src.cited.has(n) ? ' · cited' : ''}`
      // A press goes to the tick nearest the pointer (ticks of close lines overlap); a key, to its own.
      t.onclick = e => {
        if (!e.detail) return this.goto(n)
        // Measured where the press went down (a click's own y is rounded), and focus follows to the tick
        // gone to, so Enter after it stays on that line.
        const y = this.pressY ?? e.clientY, ticks = [...this.rail.querySelectorAll<HTMLButtonElement>('button')]
        const near = ticks.reduce((a, b) => { const d = (x: HTMLElement) => { const r = x.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - y) }; return d(b) < d(a) ? b : a })
        near.focus()
        this.goto(Number(near.dataset.line))
      }
      t.dataset.line = String(n)
      t.setAttribute('aria-label', t.title)
      t.tabIndex = this.rail.childElementCount ? -1 : 0
      this.rail.append(t)
    }
    if (from) this.gotoAt(line, from.y)
    else this.goto(line)
    this.scroller.focus({ preventScroll: true })
    if (from) { this.grow(line, from); this.hush() }
    this.say('The wheel now scrolls the code · Esc goes back to the map')
  }

  /** Grows the reader out of the column's box, its text sliding from where the column's stood. */
  private grow(line: number, from: NonNullable<Offer['at']>) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const r = this.root.getBoundingClientRect(), b = from.box
    const i = this.pre.children[line - 1]?.querySelector('i')
    const dx = i ? from.x - (i.getBoundingClientRect().right + parseFloat(getComputedStyle(i).marginRight)) : 0
    const inset = `inset(${Math.max(0, b.y0 - r.top)}px ${Math.max(0, r.right - b.x1)}px ${Math.max(0, r.bottom - b.y1)}px ${Math.max(0, b.x0 - r.left)}px round 6px)`
    const timing = { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' }
    this.root.animate([{ clipPath: inset }, { clipPath: 'inset(0 0 0 0 round 10px)' }], timing)
    this.pre.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], timing)
  }

  /** Holds the code still until the wheel has paused a moment. */
  private hush() {
    clearTimeout(this.quiet)
    this.quiet = setTimeout(() => { this.quiet = undefined }, 350)
  }

  /** A short note over the code that says what changed, then goes. */
  private say(text: string) {
    clearTimeout(this.hintTimer)
    this.hint.textContent = text
    this.hint.hidden = false
    this.hintTimer = setTimeout(() => { this.hint.hidden = true }, 2600)
  }

  /** The screen y of line n's top as the reader is scrolled now. */
  private yOf(n: number) { return this.scroller.getBoundingClientRect().top + PAD_TOP + (n - 1) * LINE_PX - this.scroller.scrollTop }

  /** Scrolls so line n's top is at screen y (as far as the file allows), and marks it. */
  private gotoAt(n: number, y: number) {
    const k = Math.max(1, Math.min(this.total, n))
    this.mark(k)
    this.scroller.scrollTop = Math.max(0, this.scroller.scrollTop + this.yOf(k) - y)
    this.expect = this.scroller.scrollTop
    this.name(k)
  }

  private mark(k: number) {
    for (const s of this.pre.querySelectorAll('.at')) s.classList.remove('at')
    this.pre.children[k - 1]?.classList.add('at')
  }

  /** Scrolls so line n sits a third of the way down, and marks it. */
  goto(n: number) {
    const k = Math.max(1, Math.min(this.total, n))
    this.mark(k)
    this.scroller.scrollTop = Math.max(0, (k - 1) * LINE_PX - this.scroller.clientHeight / 3)
    this.expect = this.scroller.scrollTop
    this.name(k)
  }

  close(how: CloseHow = 'dismiss') {
    if (this.root.hidden) return
    const at = this.total ? { line: this.line, y: this.yOf(this.line) } : null
    this.root.hidden = true
    this.hint.hidden = true
    clearTimeout(this.quiet)
    this.quiet = undefined
    this.pre.replaceChildren()
    this.cites = new Map()
    this.onClose(at, how, this.path)
  }
}
