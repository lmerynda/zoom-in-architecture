import type { Camera } from './camera'
import type { Tree } from './model'

type View = [number, number, number]

export interface OverviewDeps {
  tree: () => Tree
  /** The place you are in: the end of the breadcrumb, 0 at the landscape. */
  here: () => number
  /** The camera that frames card i (0: the whole map) in the space the panels leave: its centre and zoom. */
  frame: (i: number) => { x: number; y: number; z: number }
  now: () => number
  /** A layer over the map (the code reader) has the keys: no overview under it. */
  blocked: () => boolean
}

/** The same view to the eye: under a pixel apart at its zoom, and the zoom within a thousandth. Deep in a map a view is 1e-10 world units across, so world units cannot say it. */
const near = (a: View, b: View) => Math.abs(Math.log(a[2] / b[2])) < 1e-3 && Math.hypot(a[0] - b[0], a[1] - b[1]) * b[2] < 1

/**
 * Hold Space to look up from the microscope: the camera pulls back to the level above the place you
 * are in (the whole map when that is a top part) and releasing returns it to exactly where it was.
 * Moving the camera yourself while holding (wheel, drag, a click on the minimap) keeps you where you
 * went instead. While held, a box marks the view you will return to.
 */
export class Overview {
  private from: View | null = null
  private to: View | null = null
  /** The return flight's end, set exactly once it lands, so floating error never leaves it a hair off. */
  private back: View | null = null
  private box = document.createElement('div')

  constructor(private cam: Camera, private deps: OverviewDeps) {
    this.box.className = 'overview-mark'
    this.box.hidden = true
    this.box.setAttribute('aria-hidden', 'true')
    this.box.append(Object.assign(document.createElement('span'), { textContent: 'Release Space to return' }))
    document.body.append(this.box)
  }

  get active() { return this.from != null }
  /** The view held while looking up, so the minimap keeps marking the place you came from. */
  get returning() { return this.from }

  /** Space pressed on the map. */
  hold() {
    if (this.from || this.deps.blocked()) return
    const cam = this.cam, tree = this.deps.tree(), here = this.deps.here()
    this.back = null
    // A flight under way is where you were going: that is the place to come back to.
    this.from = cam.destination ?? [cam.x, cam.y, cam.z]
    const up = here > 0 ? tree.parent[here] : 0
    const f = this.deps.frame(Math.max(0, up))
    // Already as far out as that (zoomed out past the level above): the camera stays.
    if (f.z >= cam.z) { this.to = [cam.x, cam.y, cam.z]; return }
    this.to = [f.x, f.y, f.z]
    this.fly(this.to)
  }

  /** Space let go (or the window lost the keys): back to the view held, unless you moved away from the overview yourself. */
  release() {
    const from = this.from, to = this.to
    if (!from || !to) return
    this.from = this.to = null
    this.box.hidden = true
    const cam = this.cam, at: View = cam.destination ?? [cam.x, cam.y, cam.z]
    if (!near(at, to)) return
    this.back = from
    this.fly(from)
  }

  private fly([x, y, z]: View) {
    const cam = this.cam, vw = cam.w / z, vh = cam.h / z
    cam.steer(() => cam.flyTo(x - vw / 2, y - vh / 2, vw, vh, this.deps.now(), 1))
    if (!cam.flying) this.land()
  }

  private land() {
    const b = this.back, cam = this.cam
    this.back = null
    if (b && near([cam.x, cam.y, cam.z], b)) cam.steer(() => cam.set(b[0], b[1], b[2]))
  }

  /** Per frame: lands the return exactly, and keeps the box on the view you will return to. */
  tick() {
    const cam = this.cam
    if (this.back && !cam.flying) this.land()
    const from = this.from
    if (!from) return
    const [x0, y0] = cam.toScreen(from[0] - cam.w / from[2] / 2, from[1] - cam.h / from[2] / 2)
    const [x1, y1] = cam.toScreen(from[0] + cam.w / from[2] / 2, from[1] + cam.h / from[2] / 2)
    // Too small to be a box at this zoom: a mark of 14 px around its centre.
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = Math.max(14, x1 - x0), h = Math.max(14, y1 - y0)
    const stage = document.getElementById('stage')!.getBoundingClientRect()
    Object.assign(this.box.style, { left: `${stage.left + cx - w / 2}px`, top: `${stage.top + cy - h / 2}px`, width: `${w}px`, height: `${h}px` })
    this.box.hidden = false
  }
}
