import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from './model'
import { globalLevel, landing, localFrame, partOf } from './minimap'

const part = (id: string) => ({ id, parent: id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : null, title: id.split('.').pop()!, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle' })
const build = (ids: string[]) => new Tree({ name: 'm', elements: ids.map(part), relations: [] } as unknown as ModelJson)

describe('minimap scales', () => {
  const t = build(['a', 'a.b', 'a.b.c', 'a.b.d', 'a.e', 'f', 'f.ü日本'])
  const n = (id: string) => t.byId.get(id)!

  it('the global locator shows the top level when it has several parts', () => {
    expect(globalLevel(t)).toBe(0)
  })

  it('a map that is one system all the way down shows the first level with several parts', () => {
    const one = build(['s', 's.x', 's.x.p', 's.x.q'])
    expect(globalLevel(one)).toBe(one.byId.get('s.x'))
    expect(localFrame(one, one.byId.get('s')!)).toBe(one.byId.get('s.x'))
    expect(globalLevel(build([]))).toBe(0)
  })

  it('names the top part holding a place, the part itself, and none above or outside', () => {
    expect(partOf(t, 0, n('a.b.c'))).toBe(n('a'))
    expect(partOf(t, 0, n('f'))).toBe(n('f'))
    expect(partOf(t, 0, 0)).toBe(-1)
    expect(partOf(t, n('a'), n('f.ü日本'))).toBe(-1)
  })

  it('frames a place among its siblings, and a top part or the landscape at the top level', () => {
    expect(localFrame(t, n('a.b.c'))).toBe(n('a.b'))
    expect(localFrame(t, n('a.b'))).toBe(n('a'))
    expect(localFrame(t, n('f.ü日本'))).toBe(n('f'))
    expect(localFrame(t, n('a'))).toBe(0)
    expect(localFrame(t, 0)).toBe(0)
    expect(localFrame(t, -1)).toBe(0)
  })
})

describe('where a drag on the local map settles', () => {
  // Frame a holds b at [0,0,10,10] and c at [20,0,10,10]: a 10-unit gap between them.
  const t = build(['a', 'a.b', 'a.c'])
  const rect = new Float64Array(t.size * 4)
  const a = t.byId.get('a')!, b = t.byId.get('a.b')!, c = t.byId.get('a.c')!
  rect.set([0, 0, 30, 10], a * 4)
  rect.set([0, 0, 10, 10], b * 4)
  rect.set([20, 0, 10, 10], c * 4)

  it('stays where one part fills at least half the view', () => {
    expect(landing(t, rect, a, [0, 0, 10, 10])).toBe(-1)
    expect(landing(t, rect, a, [5, 0, 15, 10])).toBe(-1)
  })

  it('in a gap, settles on the part nearest the view\'s centre, either side', () => {
    expect(landing(t, rect, a, [9, 0, 17, 10])).toBe(b)
    expect(landing(t, rect, a, [13, 0, 21, 10])).toBe(c)
  })

  it('on slices of two parts, most of the view covered but by neither, settles on the nearer', () => {
    expect(landing(t, rect, a, [3, 0, 26, 10])).toBe(b)
    expect(landing(t, rect, a, [4, 0, 27, 10])).toBe(c)
  })

  it('far past every part, settles on the nearest; a frame with no parts stays', () => {
    expect(landing(t, rect, a, [100, 100, 110, 110])).toBe(c)
    expect(landing(t, rect, a, [40, 40, 40, 40])).toBe(c)
    expect(landing(t, rect, b, [100, 100, 110, 110])).toBe(-1)
  })
})
