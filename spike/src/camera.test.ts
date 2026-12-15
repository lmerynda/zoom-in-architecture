import { describe, expect, it } from 'vitest'
import { frameAll, shareIn, type Frame } from './camera'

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
