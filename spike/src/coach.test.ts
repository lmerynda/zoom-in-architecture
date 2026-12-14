import { describe, expect, it } from 'vitest'
import { wentOn, type Bearing } from './coach'

const start: Bearing = { at: null, in: null, wire: null, problem: null, problems: false, lens: 'structure', reading: false }

describe('the welcome retires on a purposeful move', () => {
  it('stays while nothing has moved: the same bearing, or a fresh copy of it', () => {
    expect(wentOn(start, start)).toBe(false)
    expect(wentOn(start, { ...start })).toBe(false)
  })

  it('goes on a selection, by a key, a click or a search', () => {
    expect(wentOn(start, { ...start, at: 'viewer.mapper' })).toBe(true)
  })

  it('goes once the wheel has gone deep enough to enter a card, and on following an arrow', () => {
    expect(wentOn(start, { ...start, in: 'viewer' })).toBe(true)
    expect(wentOn(start, { ...start, wire: 'viewer~service' })).toBe(true)
  })

  it('goes on Problems, a problem, Changes (another lens) and reading code', () => {
    expect(wentOn(start, { ...start, problems: true })).toBe(true)
    expect(wentOn(start, { ...start, problem: 'cycle:a~b' })).toBe(true)
    expect(wentOn(start, { ...start, lens: 'changed' })).toBe(true)
    expect(wentOn(start, { ...start, reading: true })).toBe(true)
  })

  it('reads ids as written: non-ASCII and empty ids count as places too', () => {
    expect(wentOn({ ...start, at: 'café.ü' }, { ...start, at: 'café.ü' })).toBe(false)
    expect(wentOn({ ...start, at: 'café.ü' }, { ...start, at: 'cafe.u' })).toBe(true)
    expect(wentOn(start, { ...start, at: '' })).toBe(true)
  })

  it('a camera that started inside a card going back out to the whole map is a move as well', () => {
    expect(wentOn({ ...start, in: 'viewer' }, start)).toBe(true)
  })
})
