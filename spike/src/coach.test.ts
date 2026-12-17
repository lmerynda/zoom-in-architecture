import { describe, expect, it } from 'vitest'
import { coachLesson, demoWire, demoWords, wentOn, type Bearing } from './coach'
import { Tree, type ModelJson } from './model'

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

describe('the demonstration opens on a call and what answers it', () => {
  const el = (id: string, parent: string | null, extra = {}) => ({ id, parent, title: id.split('.').pop()!, kind: 'component', description: '', technology: '', tags: [], color: 'primary', shape: 'rectangle', ...extra })
  const ev = (at: string, code: string) => ({ at, line: Number(at.split(':').pop()), code })
  const elements = [
    el('web', null, { title: 'Viewer', kind: 'webapp' }), el('web.code', 'web', { metadata: { path: 'web/code.ts' } }), el('web.main', 'web', { metadata: { path: 'web/main.ts' } }),
    el('svc', null, { title: 'Viewer service' }), el('svc.store', 'svc', { metadata: { path: 'svc/store.mjs' } }),
    el('cli', null, { title: 'Mapper' }), el('cli.zoom', 'cli', { metadata: { path: 'cli/zoom.mjs' } }),
  ]
  // The store writes models the page fetches later, cited on six lines: a hand-off, not a call.
  const handoff = { source: 'svc.store', target: 'web.main', title: 'keeps models', kind: 'runtime' as const, via: 'HTTP', through: 'models/*.json', evidence: ['svc/store.mjs:39', 'svc/store.mjs:52', 'web/main.ts:69', 'web/main.ts:169', 'web/main.ts:180', 'web/main.ts:1704'].map(a => ev(a, 'x')) }
  const source = { source: 'web.code', target: 'svc.store', title: 'reads a file’s source (/source)', kind: 'runtime' as const, via: 'HTTP', evidence: [ev('web/code.ts:336', 'fetch(`${base}source/${model}?path=${path}`)'), ev('vite.config.ts:107-114', "server.middlewares.use('/source', (req, res) => {")] }
  const upload = { source: 'cli.zoom', target: 'svc.store', title: 'uploads bundles', kind: 'runtime' as const, via: 'HTTP', evidence: [ev('cli/zoom.mjs:65', 'fetch(upload)')] }
  const model = (relations: ModelJson['relations']): ModelJson => ({ name: 'm', elements, relations })

  it('counts only calls: a hand-off cited on more lines does not make its pair the demonstration', () => {
    // Mapper → service has one call cited on one end; Viewer ↔ service one call cited on both, and a hand-off.
    const tree = new Tree(model([handoff, upload, source]))
    const d = demoWire(tree)!
    expect([tree.els[d.s].title, tree.els[d.t].title]).toEqual(['Viewer', 'Viewer service'])
    expect({ calls: d.calls, both: d.both, handoffs: d.handoffs, via: d.via }).toEqual({ calls: 1, both: 1, handoffs: 1, via: 'HTTP' })
    expect(demoWords(tree, d)).toEqual({ question: 'How does Viewer talk to Viewer service?', promise: '1 HTTP call and 1 hand-off; follow a call to the line that makes it and the line that answers it.' })
  })

  it('offers nothing to follow on a map whose only cited runtime link is a hand-off', () => {
    expect(demoWire(new Tree(model([handoff])))).toBeNull()
    expect(demoWire(new Tree(model([])))).toBeNull()
  })

  it('says a link with no hand-off as its calls alone, in the plural past one', () => {
    const tree = new Tree(model([source, { ...source, source: 'web.main', title: 'reads cited lines (/source)', evidence: [ev('web/main.ts:970', 'fetch(source)'), ev('vite.config.ts:107', "server.middlewares.use('/source', (req, res) => {")] }]))
    const d = demoWire(tree)!
    expect(d.handoffs).toBe(0)
    expect(demoWords(tree, d).promise).toBe('2 HTTP calls; follow a call to the line that makes it and the line that answers it.')
  })
})

describe('the coach teaches a followed first link inside the wire, never over its evidence', () => {
  it('says the list of strands, the call and the hand-off in the wire', () => {
    expect(coachLesson({ call: null }, '', 2)).toEqual({ text: 'Each strand is one call or hand-off: pick one to see the code on both ends', key: '', where: 'wire' })
    expect(coachLesson({ call: null }, '', 0).text).toBe('Each strand is one call: pick one to see the code on both ends')
    expect(coachLesson({ call: 0 }, '', 2)).toEqual({ text: 'The call, and what answers it · back a step at a time', key: 'Esc', where: 'wire' })
    // Call 0 is a call like any other, not "no call"; a large index too.
    expect(coachLesson({ call: 12345 }, '', 0).where).toBe('wire')
    // A hand-off names what it passes as written, non-ASCII kept.
    expect(coachLesson({ call: 3 }, 'models/ünï.json', 1)).toEqual({ text: 'What one side writes, and where the other reads it (models/ünï.json) · back a step at a time', key: 'Esc', where: 'wire' })
  })

  it('says the way back onto the map as a toast, the wire gone', () => {
    expect(coachLesson(null, '', 2)).toEqual({ text: 'Back where you started: scroll for depth, click an arrow to follow it · every control', key: '?', where: 'toast' })
    expect(coachLesson(null, 'x', -1).where).toBe('toast')
  })
})
