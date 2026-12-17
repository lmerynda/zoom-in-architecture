import { describe, expect, it } from 'vitest'
import { Camera, composed, frameAll, shareIn, type Frame } from './camera'

/** Where world point (x, y) lands on a w × h screen under camera c. */
const toScreen = (c: { x: number; y: number; z: number }, w: number, h: number, x: number, y: number) => [(x - c.x) * c.z + w / 2, (y - c.y) * c.z + h / 2]
const inside = (p: number[], f: Frame) => p[0] >= f[0] - 1e-6 && p[0] <= f[2] + 1e-6 && p[1] >= f[1] - 1e-6 && p[1] <= f[3] + 1e-6

describe('shareIn: how much of a card stands in the free frame', () => {
  const f: Frame = [0, 50, 400, 700]
  it('is 1 inside, 0 outside, the overlap between', () => {
    expect(shareIn([10, 60, 100, 100], f)).toBe(1)
    expect(shareIn([500, 60, 100, 100], f)).toBe(0)
    expect(shareIn([350, 60, 100, 100], f)).toBeCloseTo(0.5)
    // Under the bar: only the part below the frame's top counts.
    expect(shareIn([10, 0, 100, 100], f)).toBeCloseTo(0.5)
  })
  it('is 0 for an empty or negative rect, never NaN', () => {
    expect(shareIn([10, 60, 0, 100], f)).toBe(0)
    expect(shareIn([10, 60, -5, 100], f)).toBe(0)
  })
})

describe('frameAll: a closed wire lands on both its cards and the route between', () => {
  // A phone below its bar and above its sheet; two cards stacked further apart than it is tall.
  const W = 390, H = 844, f: Frame = [0, 110, 390, 750]
  const controls = [0, 0, 300, 200], investigations = [0, 1400, 300, 1600], route = [150, 200, 150, 900, 150, 1400]

  it('shows both cards and every point of the route inside the frame, clear of its edges', () => {
    const c = frameAll([controls, investigations], route, f, W, H, 10, 0, 16)
    for (const b of [controls, investigations]) for (const p of [[b[0], b[1]], [b[2], b[3]]]) expect(inside(toScreen(c, W, H, p[0], p[1]), [f[0] + 16, f[1] + 16, f[2] - 16, f[3] - 16])).toBe(true)
    for (let j = 0; j < route.length; j += 2) expect(inside(toScreen(c, W, H, route[j], route[j + 1]), f)).toBe(true)
  })

  it('zooms out as far as both need rather than favouring the first card', () => {
    const c = frameAll([controls, investigations], [], f, W, H, 10, 0, 16)
    // The taller axis decides: 1600 world units into the frame's 608 px.
    expect(c.z).toBeCloseTo((750 - 110 - 32) / 1600)
    const mid = toScreen(c, W, H, 150, 800)
    expect(mid[0]).toBeCloseTo(195); expect(mid[1]).toBeCloseTo((110 + 750) / 2)
  })

  it('never comes closer than the closest either card is framed alone', () => {
    const c = frameAll([[0, 0, 10, 10], [20, 0, 30, 10]], [], f, W, H, 2)
    expect(c.z).toBe(2)
  })

  it('past where the cards stop being drawn as themselves it still shows both whole, and asks their containers to open sooner by as much', () => {
    const c = frameAll([controls, investigations], route, f, W, H, 10, 0.6, 16)
    const fits = (750 - 110 - 32) / 1600
    expect(c.z).toBeCloseTo(fits)
    // At this zoom the containers open as they would at 0.6: the hold is exactly what is missing.
    expect(c.hold).toBeCloseTo(0.6 / fits)
    expect(c.z * c.hold).toBeCloseTo(0.6)
    for (const b of [controls, investigations]) for (const p of [[b[0], b[1]], [b[2], b[3]]]) expect(inside(toScreen(c, W, H, p[0], p[1]), f)).toBe(true)
  })

  it('opposite corners of a wide container on a phone: both cards and the route inside, neither favoured', () => {
    // Controls bottom-left, Rendering top-right of a container four cards wide and three tall.
    const ctl = [0, 900, 240, 1050], ren = [1100, 0, 1340, 150], path = [240, 975, 1220, 975, 1220, 150]
    const c = frameAll([ctl, ren], path, f, W, H, 3, 1.14, 16)
    expect(c.hold).toBeGreaterThan(1)
    for (const b of [ctl, ren]) for (const p of [[b[0], b[1]], [b[2], b[3]]]) expect(inside(toScreen(c, W, H, p[0], p[1]), [f[0] + 16, f[1] + 16, f[2] - 16, f[3] - 16])).toBe(true)
    const a = toScreen(c, W, H, 0, 900), b = toScreen(c, W, H, 1340, 0)
    expect(a[0] - f[0]).toBeCloseTo(f[2] - b[0])
  })

  it('needs no hold where the composition fits at or above where its cards are drawn', () => {
    expect(frameAll([[0, 0, 10, 10], [20, 0, 30, 10]], [], f, W, H, 2, 1).hold).toBe(1)
    expect(frameAll([controls, investigations], route, f, W, H, 10, 0).hold).toBe(1)
  })

  it('a route that strays past the cards widens the frame to keep it', () => {
    const plain = frameAll([controls, investigations], [], f, W, H, 10), wide = frameAll([controls, investigations], [150, 200, 2000, 200, 2000, 1400], f, W, H, 10)
    expect(wide.z).toBeLessThan(plain.z)
  })

  it('a frame off to one side (a desktop inspector) centres the composition in it, not on the screen', () => {
    const desk: Frame = [0, 60, 1000, 900], c = frameAll([[0, 0, 100, 100], [400, 0, 500, 100]], [], desk, 1440, 900, 1)
    const mid = toScreen(c, 1440, 900, 250, 50)
    expect(mid[0]).toBeCloseTo(500); expect(mid[1]).toBeCloseTo(480)
  })

  it('a frame thinner than its margins still gives a finite, positive zoom', () => {
    const c = frameAll([controls, investigations], route, [0, 0, 20, 20], W, H, 10, 0, 16)
    expect(Number.isFinite(c.z) && c.z > 0).toBe(true)
  })
})

describe('composed: whether the camera already shows a relation, its route and label included', () => {
  // A phone below its bar and above its sheet. Two cards stacked, the route leaving each to the left
  // and joined by a vertical stretch beyond them (Bigbank: Customer → Big Bank plc).
  const W = 390, H = 844, f: Frame = [0, 60, 390, 776]
  const customer = [100, 100, 300, 200], bank = [100, 300, 300, 400], route = [100, 150, 40, 150, 40, 350, 100, 350]
  const at = (x: number, y: number, z: number) => ({ x, y, z, w: W, h: H })

  it('is true when both cards, every bend and every stretch middle stand inside the frame', () => {
    expect(composed([customer, bank], route, [f], at(170, 250, 1))).toBe(true)
  })
  it('is false when both cards show but the bends beyond them leave the screen (the white arrows from nowhere)', () => {
    // Zoomed onto the cards: they fill the frame's width, the vertical stretch at x = 40 is off its left edge.
    const z = 390 / 220, c = at(200, 250, z)
    for (const b of [customer, bank]) expect(shareIn([(b[0] - c.x) * z + W / 2, (b[1] - c.y) * z + H / 2, (b[2] - b[0]) * z, (b[3] - b[1]) * z], f)).toBeCloseTo(1)
    expect(composed([customer, bank], route, [f], c)).toBe(false)
  })
  it('is false when a bend stands inside the frame but within the margin its label needs', () => {
    // The vertical stretch exactly 4 px from the left edge: inside the frame, not clear of it by 8.
    const c = at(40 + (W / 2 - 4), 250, 1)
    expect(composed([customer, bank], route, [f], c, 0.9, 0)).toBe(true)
    expect(composed([customer, bank], route, [f], c)).toBe(false)
  })
  it('a card under nine tenths in view is not shown, however the route stands', () => {
    // Customer's top 15% above the frame's top.
    const c = at(170, 115 - 60 + H / 2, 1)
    expect(composed([customer, bank], [], [f], c)).toBe(false)
    expect(composed([customer, bank], [], [f], c, 0.8)).toBe(true)
  })
  it('counts a part as in view in whichever free frame holds it (round the minimap)', () => {
    const left: Frame = [0, 60, 200, 776], top: Frame = [0, 60, 390, 300]
    // Customer in the top strip, Big Bank plc and the bends in the left column.
    const c = at(195, H / 2, 1), r2 = [10, 400, 150, 500]
    expect(composed([[200, 100, 350, 200], r2], [], [left, top], c)).toBe(true)
    expect(composed([[200, 100, 350, 200], r2], [], [left], c)).toBe(false)
  })
  it('is false with no free frame at all, and true for a lone card with no route', () => {
    expect(composed([customer], [], [], at(200, 150, 1))).toBe(false)
    expect(composed([customer], [], [f], at(200, 150, 1))).toBe(true)
  })
  it('a framing frameAll makes for cards and their route is one composed accepts, on a phone and at 200%', () => {
    for (const [w, h, fr] of [[W, H, f], [720, 450, [0, 116, 416, 422] as Frame]] as const) {
      const c = frameAll([customer, bank], route, fr, w, h, 10)
      expect(composed([customer, bank], route, [fr], { ...c, w, h })).toBe(true)
    }
  })
})

describe('settled: a camera that says it rests does not move again', () => {
  for (const [name, factor] of [['in', 1.5], ['out', 1 / 1.5], ['in, a hair', 1.0002], ['far in', 40]] as const) {
    it(`after a wheel zoom ${name}, the frame it is first settled in is where it stays`, () => {
      const c = new Camera()
      c.resize(800, 600)
      c.zoomAt(200, 150, factor)
      let t = 0, n = 0
      while (!c.settled && n++ < 1000) c.step((t += 16), 16)
      expect(c.settled).toBe(true)
      const rest = [c.x, c.y, c.z]
      for (let k = 0; k < 5; k++) c.step((t += 16), 16)
      expect([c.x, c.y, c.z]).toEqual(rest)
    })
  }
})
