import { describe, expect, it } from 'vitest'
import { pastLegible, placePins, READABLE_PX, trimEnd } from './subject'
import type { Frame } from './camera'

describe('pastLegible', () => {
  it('holds when both ends carry their names at a readable size', () => {
    expect(pastLegible([READABLE_PX, 20])).toBe(false)
  })
  it('is past legibility when an end carries no name, or one too small to read', () => {
    expect(pastLegible([0, 20])).toBe(true)
    expect(pastLegible([20, READABLE_PX - 0.5])).toBe(true)
    expect(pastLegible([-3, 14])).toBe(true)
    expect(pastLegible([NaN, 14])).toBe(true)
  })
  it('a relation with no ends has nothing to pin', () => {
    expect(pastLegible([])).toBe(false)
  })
})

describe('placePins', () => {
  const frame: Frame = [0, 60, 1000, 800]
  const inside = (p: { x: number; y: number; w: number; h: number }, f: Frame) => p.x >= f[0] && p.y >= f[1] && p.x + p.w <= f[2] && p.y + p.h <= f[3]

  it('names an end above it, centred on it', () => {
    const [p] = placePins([[500, 400, 2, 2]], [[100, 20]], [frame])
    expect(p).toMatchObject({ x: 451, y: 376, w: 100, h: 20, ax: 501, ay: 401, edge: false })
  })
  it('names an end below it where the frame\'s top leaves no room, and keeps the name inside the frame', () => {
    const [p] = placePins([[0, 62, 1, 1]], [[120, 20]], [frame])
    expect(p.y).toBe(67)
    expect(p.x).toBe(0)
    expect(inside(p, frame)).toBe(true)
  })
  it('keeps a name at the frame\'s right edge inside it', () => {
    const [p] = placePins([[998, 400, 1, 1]], [[160, 20]], [frame])
    expect(p.x + p.w).toBe(1000)
  })
  it('an end outside every frame is named at the edge of the nearest, flagged', () => {
    const side: Frame = [0, 60, 300, 400]
    const [p] = placePins([[500, 850, 2, 2]], [[100, 20]], [frame, side])
    expect(p.edge).toBe(true)
    expect(inside(p, frame)).toBe(true)
    expect(p.y + p.h).toBe(800)
  })
  it('picks the frame that holds the end', () => {
    const side: Frame = [0, 60, 300, 400], foot: Frame = [0, 60, 1000, 300]
    const [p] = placePins([[100, 350, 2, 2]], [[80, 20]], [foot, side])
    expect(p.edge).toBe(false)
    expect(inside(p, side)).toBe(true)
  })
  it('two ends close together get names that do not cover each other', () => {
    const pins = placePins([[400, 400, 2, 2], [420, 402, 2, 2]], [[140, 20], [150, 20]], [frame])
    const [a, b] = pins
    expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)
  })
  it('two ends at the same point, at the top of the frame, still get separate names inside it', () => {
    const pins = placePins([[10, 61, 0, 0], [10, 61, 0, 0]], [[90, 20], [90, 20]], [frame])
    const [a, b] = pins
    expect(a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)
    for (const p of pins) expect(inside(p, frame)).toBe(true)
  })
  it('a name wider than the frame starts at its left edge', () => {
    const narrow: Frame = [0, 60, 80, 800]
    const [p] = placePins([[40, 400, 2, 2]], [[200, 20]], [narrow])
    expect(p.x).toBe(0)
  })
  it('no frame, no pins; no ends, no pins', () => {
    expect(placePins([[1, 1, 1, 1]], [[10, 10]], [])).toEqual([])
    expect(placePins([], [], [frame])).toEqual([])
  })
  it('a long non-ASCII name measured wide stays in the frame', () => {
    const [p] = placePins([[900, 700, 4, 4]], [['Zażółć gęślą jaźń · Überprüfung'.length * 8, 18]], [frame])
    expect(inside(p, frame)).toBe(true)
  })
})

describe('trimEnd', () => {
  it('stops a route r px short of its end, on its last approach', () => {
    expect(trimEnd([0, 0, 100, 0], 10)).toEqual([0, 0, 90, 0])
  })
  it('steps back over stretches shorter than r: the head keeps the direction it came from', () => {
    // A route into a speck: a long run down, then two hairs at the card.
    const t = trimEnd([0, 0, 0, 100, 2, 100, 2, 101], 9)
    expect(t.length).toBe(4)
    expect(t[0]).toBe(0)
    expect(t[2]).toBeCloseTo(0)
    expect(Math.hypot(t[2] - 2, t[3] - 101)).toBeGreaterThan(8)
  })
  it('a route shorter than r, or of one point, is left as it is', () => {
    expect(trimEnd([0, 0, 3, 4], 10)).toEqual([0, 0, 3, 4])
    expect(trimEnd([5, 5], 10)).toEqual([5, 5])
  })
  it('r of zero leaves the end where it is', () => {
    expect(trimEnd([0, 0, 100, 0], 0)).toEqual([0, 0, 100, 0])
  })
})
