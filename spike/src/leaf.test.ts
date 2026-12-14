import { describe, expect, it } from 'vitest'
import { LEAF_FILL, LEAF_PLACE, leafDossier, leafIsPlace, leafRest, restsAtLeaf, scaleReadout } from './leaf'
import { Tree, type ElementJson, type ModelJson } from './model'

const el = (id: string, parent: string | null, title: string, extra: Partial<ElementJson> = {}): ElementJson =>
  ({ id, parent, kind: 'module', color: 'amber', shape: 'rectangle', tags: [], title, technology: '', description: '', ...extra })

const model: ModelJson = {
  elements: [
    el('c', null, 'Ledger Controller', { kind: 'component' }),
    el('c.a', 'c', 'Search Module'),
    el('c.b', 'c', 'Search Validator'),
    el('c.f', 'c', 'Ledger Module', { metadata: { path: 'src/ledger.ts' } }),
    el('h', null, 'Orders Handler', { kind: 'component' }),
    el('h.x', 'h', 'Consent Validator'),
    el('h.y', 'h', 'Größenprüfer'),
  ],
  relations: [
    { source: 'c.a', target: 'c.b', title: 'writes to' },
    { source: 'c.a', target: 'c.b', title: 'reads from' },
    { source: 'h.x', target: 'c.a', title: 'queries' },
    { source: 'h.y', target: 'c.a', title: 'queries' },
  ],
} as ModelJson

describe('a leaf at the end of the map', () => {
  const t = new Tree(model)
  const id = (s: string) => t.byId.get(s)!
  const rels = (i: number) => {
    const out: { other: number; title: string }[] = [], inn: typeof out = []
    for (let k = 0; k < t.rels.length; k += 2) {
      if (t.rels[k] === i) out.push({ other: t.rels[k + 1], title: t.relTitles[k >> 1] })
      if (t.rels[k + 1] === i) inn.push({ other: t.rels[k], title: t.relTitles[k >> 1] })
    }
    return [out, inn] as const
  }

  it('rests only on a card with nothing inside and no file to read on into', () => {
    expect(restsAtLeaf(t, id('c.a'))).toBe(true)
    expect(restsAtLeaf(t, id('h.y'))).toBe(true)
    expect(restsAtLeaf(t, id('c'))).toBe(false)
    expect(restsAtLeaf(t, id('c.f'))).toBe(false)
    expect(restsAtLeaf(t, 0)).toBe(false)
  })

  it('is framed LEAF_FILL of the free frame on its tighter axis, centred in the frame, not the screen', () => {
    // A 1440 × 900 screen whose frame stops under a 60 px bar and above a minimap at 690.
    const frame = [0, 60, 1440, 690] as const
    const v = leafRest([100, 200, 155, 135], frame, 1440, 900)
    expect(v.z).toBeCloseTo((LEAF_FILL * 630) / 135, 9)
    const sx = (100 + 155 / 2 - v.x) * v.z + 720, sy = (200 + 135 / 2 - v.y) * v.z + 450
    expect(sx).toBeCloseTo(720, 6)
    expect(sy).toBeCloseTo(375, 6)
    // A wide leaf is held by its width; a frame narrowed to nothing still gives a finite zoom.
    expect(leafRest([0, 0, 1000, 10], frame, 1440, 900).z).toBeCloseTo((LEAF_FILL * 1440) / 1000, 9)
    expect(Number.isFinite(leafRest([0, 0, 1, 1], [500, 500, 500, 500], 1440, 900).z)).toBe(true)
  })

  it('becomes a place at its rest, and not where a search frames it', () => {
    const W = 1440, H = 900, frameH = 630
    expect(leafIsPlace(100, LEAF_FILL * frameH, W, H)).toBe(true)
    expect(leafIsPlace(0.4 * W, 0.4 * H, W, H)).toBe(false)
    expect(leafIsPlace(LEAF_PLACE * W, 0, W, H)).toBe(true)
    expect(leafIsPlace(0, 0, W, H)).toBe(false)
  })

  it('says where it stands and names each neighbour once, with every way they talk and where it lives', () => {
    const [out, inn] = rels(id('c.a'))
    expect(leafDossier(t, id('c.a'), out, inn).split('\n')).toEqual([
      '1 of 3 parts in Ledger Controller',
      '',
      'USES',
      '→ Search Validator · writes to, reads from',
      '',
      'USED BY',
      '← Consent Validator (Orders Handler) · queries',
      '← Größenprüfer (Orders Handler) · queries',
    ])
  })

  it('cuts a long list short and says how many more, and says so when it talks to nothing', () => {
    const [out, inn] = rels(id('c.a'))
    expect(leafDossier(t, id('c.a'), out, inn, 1).split('\n').slice(-2)).toEqual(['← Consent Validator (Orders Handler) · queries', '  … 1 more'])
    expect(leafDossier(t, id('c.f'), [], [])).toBe('3 of 3 parts in Ledger Controller\n\nTalks to nothing else on this map')
  })
})

describe('the zoom readout', () => {
  const module = { kind: 'module' }
  it('is a percentage of the whole map up to ten times it', () => {
    expect(scaleReadout(1, 1, module).text).toBe('100%')
    expect(scaleReadout(0.5, 1, module).text).toBe('50%')
    expect(scaleReadout(9.994, 1, module).text).toBe('999%')
  })
  it('names the level past that, keeping the percentage for the tooltip', () => {
    expect(scaleReadout(10, 1, module)).toEqual({ text: 'Module', title: 'Zoom 1000% of the whole map, at a module' })
    expect(scaleReadout(2280, 1, module)).toEqual({ text: 'Module', title: 'Zoom 228k% of the whole map, at a module' })
    expect(scaleReadout(20, 1, { kind: 'x', metadata: { method: 'GET' } }).text).toBe('Endpoint')
  })
  it('keeps the percentage where there is no place to name', () => {
    expect(scaleReadout(163, 1, null).text).toBe('16.3k%')
    expect(scaleReadout(2280, 1, { kind: '' }).text).toBe('228k%')
  })
})
