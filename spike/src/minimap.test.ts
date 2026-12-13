import { describe, expect, it } from 'vitest'
import { Tree, type ModelJson } from './model'
import { globalLevel, localFrame, partOf } from './minimap'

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
