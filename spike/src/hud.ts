import { heatColor, type Lens, type LensName } from './lens'
import { scaleReadout } from './leaf'

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}

/**
 * Colour by: one menu button in the top bar naming the lens in use, its choices below it, and
 * under it while a lens is on, a legend with the measure, its unit and range, and what each card
 * is compared with.
 */
export class LensBar {
  private root = el('div', 'lensbar')
  private button = el('button', 'lens-current')
  private menu = el('div', 'lens-menu panel')
  private legend = el('div', 'lens-legend')
  private names: [LensName, string][]
  onPick: (name: LensName) => void = () => {}

  constructor(lenses: Lens[]) {
    this.names = []
    this.button.setAttribute('aria-haspopup', 'menu')
    this.button.setAttribute('aria-expanded', 'false')
    this.menu.setAttribute('role', 'menu')
    this.menu.id = 'lens-menu'
    this.button.setAttribute('aria-controls', this.menu.id)
    this.menu.hidden = true
    new MutationObserver(() => this.button.setAttribute('aria-expanded', String(!this.menu.hidden))).observe(this.menu, { attributes: true, attributeFilter: ['hidden'] })
    this.button.onclick = e => { e.stopPropagation(); this.menu.hidden = !this.menu.hidden; if (!this.menu.hidden) (this.menu.querySelector('.on') as HTMLElement | null)?.focus() }
    this.setLenses(lenses)
    this.menu.addEventListener('keydown', e => {
      const items = [...this.menu.querySelectorAll('button')], k = items.indexOf(document.activeElement as HTMLButtonElement)
      if (e.key === 'ArrowDown') { items[(k + 1) % items.length].focus(); e.preventDefault() }
      if (e.key === 'ArrowUp') { items[(k - 1 + items.length) % items.length].focus(); e.preventDefault() }
      if (e.key === 'Escape') { this.menu.hidden = true; this.button.focus(); e.stopPropagation() }
    })
    addEventListener('click', e => { if (!this.root.contains(e.target as Node)) this.menu.hidden = true })
    // Tab or Shift+Tab out of the menu closes it, so it never stays open behind the focus.
    this.root.addEventListener('focusout', e => { if (!this.root.contains(e.relatedTarget as Node | null)) this.menu.hidden = true })
    const ramp = el('div', 'lens-ramp')
    ramp.style.background = `linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map(v => hex(heatColor(v))).join(', ')})`
    this.legend.append(el('span', 'lens-label'), el('span', 'lens-lo'), ramp, el('span', 'lens-hi'), el('span', 'lens-range'))
    this.root.append(el('span', 'bar-label', 'Colour by'), this.button, this.menu)
    // The legend stands under the bar on its own, so it stays when the lens button moves behind More.
    document.body.append(this.legend)
    // Its height, for the panels that step down under it (index.html): a long range wraps, the more on a narrow column.
    // Set the frame after: the panels it moves are observed too, and in the same delivery that is a ResizeObserver loop.
    new ResizeObserver(() => requestAnimationFrame(() => document.documentElement.style.setProperty('--legend-h', `${this.legend.offsetHeight}px`))).observe(this.legend)
    const top = document.getElementById('top')!
    top.insertBefore(this.root, document.getElementById('outline'))
  }

  /** The lenses this map has: a new upload can bring one (Changed) or take it away. */
  setLenses(lenses: Lens[]) {
    this.names = [['structure', 'Structure'], ...lenses.map(l => [l.name, l.name[0].toUpperCase() + l.name.slice(1)] as [LensName, string])]
    this.menu.replaceChildren(...this.names.map(([name, label]) => {
      const b = el('button', '', label)
      b.setAttribute('role', 'menuitemradio')
      b.dataset.lens = name
      b.onclick = () => { this.menu.hidden = true; this.onPick(name); this.button.focus() }
      return b
    }))
  }

  show(active: Lens | null) {
    const name = active?.name ?? 'structure'
    this.button.textContent = this.names.find(([n]) => n === name)?.[1] ?? 'Structure'
    for (const b of this.menu.querySelectorAll<HTMLElement>('button')) { b.classList.toggle('on', b.dataset.lens === name); b.setAttribute('aria-checked', String(b.dataset.lens === name)) }
    this.legend.hidden = !active
    if (active) {
      // The colour compares a card with the others at its level, so the ramp's ends are the least
      // and most of a level, not numbers: the map's range is said apart, as the range it is.
      const lo = Math.min(...[...active.raw].slice(1)), hi = Math.max(...active.raw.slice(1))
      const parts = this.legend.children as HTMLCollectionOf<HTMLElement>
      parts[0].textContent = active.label
      const changed = active.name === 'changed'
      parts[1].textContent = changed ? 'unchanged' : '0'
      parts[3].textContent = changed ? 'changed' : 'most at its level'
      // Changed is lit or not: a card where something changed since the upload before, or inside it.
      parts[4].textContent = changed ? 'lit where something changed, or inside it' : `each card against the others at its level; across the map ${Math.round(lo).toLocaleString()}–${Math.round(hi).toLocaleString()} ${active.unit}`
    }
  }
}

/**
 * The top bar stays one row at any width or zoom: what does not fit moves, least needed first,
 * behind More, a disclosure at the bar's end that lists it in the bar's own order. Fitted again
 * whenever the window or anything in the bar changes.
 */
export class BarFit {
  private more = document.getElementById('more')!
  private button = document.getElementById('more-btn') as HTMLButtonElement
  private panel = document.getElementById('more-menu')!
  /** Each control that may move, with a marker where it stands in the bar, in the order they move. */
  private items: { el: HTMLElement; home: Comment; at: number }[]
  private fitting = false
  private queued = 0
  private watch: MutationObserver

  constructor(private top: HTMLElement, order: HTMLElement[]) {
    const all = [...top.children]
    this.items = order.map(el => { const home = document.createComment(el.id || el.className); el.before(home); return { el, home, at: all.indexOf(el) } })
    this.panel.hidden = true
    this.button.setAttribute('aria-expanded', 'false')
    new MutationObserver(() => this.button.setAttribute('aria-expanded', String(!this.panel.hidden))).observe(this.panel, { attributes: true, attributeFilter: ['hidden'] })
    this.button.onclick = e => { e.stopPropagation(); this.toggle(this.panel.hidden !== false) }
    // A choice made inside closes it; the buttons that open a menu of their own keep it open.
    this.panel.addEventListener('click', e => {
      const b = (e.target as Element).closest('button, a')
      if (b && !b.matches('.lens-current, .layout-current, .model-current')) this.toggle(false, false)
    })
    addEventListener('click', e => { if (!this.more.contains(e.target as Node)) this.panel.hidden = true })
    this.more.addEventListener('focusout', e => { if (!this.more.contains(e.relatedTarget as Node | null)) this.panel.hidden = true })
    // Esc closes it, focus back on More, unless a menu inside it is open: that one closes first.
    addEventListener('keydown', e => {
      if (e.key !== 'Escape' || this.panel.hidden) return
      if (this.panel.querySelector('.lens-menu:not([hidden]), .layout-menu:not([hidden]), .model-menu:not([hidden])')) return
      this.toggle(false)
      e.stopImmediatePropagation()
    }, true)
    // A menu opening or closing changes nothing the bar holds.
    const menus = '.lens-menu, .layout-menu, .model-menu, #more-menu'
    this.watch = new MutationObserver(recs => { if (recs.some(r => !(r.type === 'attributes' && (r.target as Element).matches(menus)))) this.later() })
    this.watch.observe(top, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] })
    addEventListener('resize', () => this.later())
  }

  private toggle(open: boolean, focus = true) {
    this.panel.hidden = !open
    if (open) (this.panel.querySelector<HTMLElement>('button:not([hidden]), a') ?? this.button).focus()
    else if (focus && this.more.contains(document.activeElement)) this.button.focus()
  }

  /** Fits the bar at the next frame: many changes at once fit once. */
  later() {
    if (this.fitting || this.queued) return
    this.queued = requestAnimationFrame(() => { this.queued = 0; this.fit() })
  }

  fit() {
    this.fitting = true
    const focus = document.activeElement
    for (const it of this.items) it.home.after(it.el)
    this.more.hidden = true
    // The breadcrumb clips inside itself: its place's name cut short is the bar overflowing too.
    const crumbs = document.getElementById('crumbs')
    const over = () => this.top.scrollWidth > this.top.clientWidth + 1 || (!!crumbs?.getClientRects().length && crumbs.scrollWidth > crumbs.clientWidth + 1)
    const moved: typeof this.items = []
    if (over()) {
      this.more.hidden = false
      for (const it of this.items) {
        if (!over()) break
        if (it.el.hidden) continue
        this.panel.append(it.el)
        moved.push(it)
      }
    }
    moved.sort((a, b) => a.at - b.at)
    this.panel.append(...moved.map(m => m.el))
    this.more.hidden = !moved.length
    if (!moved.length) this.panel.hidden = true
    // Problems or changes behind More: a dot on it says there is something to see.
    this.button.classList.toggle('alert', moved.some(m => (m.el.id === 'problems' || m.el.id === 'changes') && !m.el.hidden))
    if (focus instanceof HTMLElement && focus !== document.activeElement && focus.isConnected && focus.getClientRects().length) focus.focus({ preventScroll: true })
    this.watch.takeRecords()
    this.fitting = false
  }
}

/**
 * Fit, zoom out, how close, zoom in: for a pointer with no wheel or pinch. The percentage is of
 * the whole map's own framing, so 100% is the landscape; deep in, the readout names the level.
 */
export class ZoomBar {
  private root = document.getElementById('zoombar')!
  private pct = this.root.querySelector('.z-pct') as HTMLElement
  constructor(act: { fit: () => void; zoom: (factor: number) => void }) {
    const [fit, out, inn] = ['.z-fit', '.z-out', '.z-in'].map(s => this.root.querySelector(s) as HTMLButtonElement)
    fit.onclick = act.fit
    out.onclick = () => act.zoom(1 / 1.6)
    inn.onclick = () => act.zoom(1.6)
  }
  /** How close, as scaleReadout words it: deep in, the kind of place `here` is. */
  show(z: number, whole: number, here: Parameters<typeof scaleReadout>[2] = null) {
    const r = scaleReadout(z, whole, here)
    if (this.pct.textContent !== r.text) this.pct.textContent = r.text
    if (this.pct.title !== r.title) this.pct.title = r.title
  }
}

/** How long ago, in the largest whole unit: "4 min ago", "2 h ago", "3 days ago". */
export function ago(at: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(at)) / 1000)
  if (!Number.isFinite(s)) return ''
  const [n, unit] = s < 60 ? [0, 'just now'] : s < 3600 ? [Math.floor(s / 60), 'min'] : s < 86400 ? [Math.floor(s / 3600), 'h'] : [Math.floor(s / 86400), 'day']
  return n === 0 ? 'just now' : `${n} ${unit === 'day' && n > 1 ? 'days' : unit} ago`
}
