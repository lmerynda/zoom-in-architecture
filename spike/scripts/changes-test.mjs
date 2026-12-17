// End-to-end check of "what changed since the upload before": a copy of the fixture repo is
// published twice with `zoom.mjs publish`, the second time with a new endpoint and its repository
// moved into a component of its own. The first upload shows no changes; the second says how many
// beside the breadcrumb, turns the Changed lens on from there (mouse or keyboard, over a selection
// too), lights the cards and draws the new arrows green, and lists each change in the panel, a new
// one a jump to its card or arrow. Publishes under a name of its own and removes only that import.
// usage: node scripts/changes-test.mjs [outDir]   (dev server running; SPIKE_URL names it)
import { launch } from './browser.mjs'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeIndex } from './store.mjs'

const outDir = process.argv[2] ?? 'shots/changes'
const base = process.env.SPIKE_URL ?? 'http://localhost:5180/'
// A name no developer's map has, so the clean-up below never removes one.
const NAME = `zoom-changes-test-${process.pid}`
mkdirSync(outDir, { recursive: true })
const repo = join(mkdtempSync(join(tmpdir(), 'zoom-')), 'shop')
cpSync('test/fixtures/polyglot', repo, { recursive: true })
const scratch = join(repo, '..', 'map.json')
const cli = join(import.meta.dirname, 'zoom.mjs')
const zoom = (...args) => {
  try { return { code: 0, out: execFileSync(process.execPath, [cli, ...args, '--to', base], { encoding: 'utf8', cwd: join(repo, '..') }) } } catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` } }
}
const map = JSON.parse(readFileSync('test/fixtures/polyglot-map.json', 'utf8'))

const browser = await launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--window-size=1600,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const shot = name => page.screenshot({ path: join(outDir, `${name}.png`) })
const results = {}
const check = (name, ok, detail = '') => { results[name] = ok ? 'pass' : `FAIL ${detail}`; console.log(ok ? 'pass' : 'FAIL', name, detail) }
const open = async (q = '') => {
  await page.goto(`${base}?model=${NAME}${q}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await page.evaluate(() => { const w = document.getElementById('welcome'); if (w && !w.hidden) w.querySelector('.ok')?.click() })
  await sleep(800)
}
const chip = () => page.evaluate(() => { const a = document.getElementById('changes'); return a && !a.hidden && a.getBoundingClientRect().width > 0 ? { text: a.textContent, on: a.getAttribute('aria-pressed') } : null })
const lensNames = () => page.evaluate(() => [...document.querySelectorAll('.lens-menu button')].map(b => b.dataset.lens))

try {
  // The first upload has nothing to compare with: no count, no Changed lens.
  writeFileSync(scratch, JSON.stringify(map))
  const first = zoom('publish', repo, scratch, '--name', NAME)
  check('the first version publishes', first.code === 0, first.out.trim().split('\n').pop())
  await open()
  check('a first upload shows no changes and has no Changed lens', (await chip()) === null && !(await lensNames()).includes('changed'), JSON.stringify(await lensNames()))
  await shot('1-first-upload')

  // Version two: a new endpoint in the controller, and the repository moved into a component of its own.
  const ctl = join(repo, 'server/src/main/java/com/shop/orders/OrderController.java')
  writeFileSync(ctl, readFileSync(ctl, 'utf8').replace(/\n}\s*$/, `\n\n    @DeleteMapping("/api/orders/{id}")\n    public void remove(long id) { repository.deleteById(id); }\n}\n`))
  const v2 = structuredClone(map)
  v2.nodes.splice(v2.nodes.findIndex(n => n.id === 'server.orders') + 1, 0, { id: 'server.store', kind: 'component', title: 'Order store', files: ['server/src/main/java/com/shop/orders/OrderRepository.java'] })
  writeFileSync(scratch, JSON.stringify(v2))
  // The open viewer swaps the model in place and gains the count and the lens without a reload.
  await page.evaluate(() => { window.__sameDocument = true })
  const second = zoom('publish', repo, scratch, '--name', NAME)
  check('the second version publishes', second.code === 0, second.out.trim().split('\n').pop())
  await page.waitForFunction(() => !document.getElementById('changes').hidden, { timeout: 15000 }).catch(() => {})
  const live = await chip()
  check('the open viewer gains the count without a reload', !!live && /^\d+ changes?$/.test(live.text) && (await page.evaluate(() => window.__sameDocument === true)) && (await lensNames()).includes('changed'), JSON.stringify(live))
  const stored = JSON.parse(readFileSync(`public/models/${NAME}.json`, 'utf8')).changed
  check('the store compared it with the first upload', stored?.endpoints.added.some(e => e.title === 'DELETE /api/orders/{id}') && stored.dependencies.added.some(d => d.from === 'server.orders' && d.to === 'server.store') && stored.dependencies.added.some(d => d.from === 'server.store' && d.to === 'db'), JSON.stringify(stored))
  await shot('2-second-upload-structure')

  // The count turns the lens on, by keyboard too (Space), and keeps the focus; over a selection, the
  // list replaces it in the panel.
  await page.evaluate(() => window.__spike.select(window.__spike.id('web')))
  await sleep(300)
  await page.focus('#changes')
  await page.keyboard.press('Space')
  await sleep(900)
  check('Space on the count turns the lens on, keeps the focus there and puts the selection down', await page.evaluate(() => document.activeElement?.id === 'changes' && window.__spike.renderer.selected <= 0 && !!document.querySelector('#details .d-changes')))
  const lit = await page.evaluate(() => {
    const s = window.__spike, t = s.tree, lens = s.renderer.lens
    const heat = id => lens?.heat[t.byId.get(id)]
    return { lens: lens?.name, server: heat('server'), store: heat('server.store'), web: heat('web'), on: document.getElementById('changes').getAttribute('aria-pressed'), legend: document.querySelector('.lens-legend')?.textContent }
  })
  check('the count turns the Changed lens on, lighting the cards where something changed', lit.lens === 'changed' && lit.server === 1 && lit.store === 1 && lit.web === 0 && lit.on === 'true' && /lit where something changed/.test(lit.legend), JSON.stringify(lit))
  const list = await page.evaluate(() => ({ head: document.querySelector('#details h2')?.textContent, sections: [...document.querySelectorAll('#details .d-changes h3')].map(h => h.textContent), rows: [...document.querySelectorAll('#details .d-changes .d-rel')].map(b => b.textContent) }))
  check('the panel lists what changed, by kind', /changes since/.test(list.head ?? '') && list.sections.includes('New endpoints · 1') && list.sections.some(s => s.startsWith('New dependencies between components')) && list.rows.some(r => r.startsWith('DELETE /api/orders/{id}')), JSON.stringify(list))
  // Enter the server, where the new arrows are, and see them drawn green.
  await page.evaluate(() => window.__spike.fly(window.__spike.id('server')))
  await sleep(1500)
  const fresh = await page.evaluate(() => ({ known: window.__spike.tree.relNew.filter(Boolean).length, drawn: window.__spike.last().fresh }))
  check('the arrows new since then are drawn green', fresh.known >= 2 && fresh.drawn >= 2, JSON.stringify(fresh))
  await shot('3-changed-lens')

  check('the store names the part that came and the file that moved', stored.parts?.added.some(p => p.id === 'server.store') && stored.moved?.some(m => m.path.endsWith('OrderRepository.java') && m.from === 'server.orders' && m.to === 'server.store'), JSON.stringify({ parts: stored.parts, moved: stored.moved }))
  // What is gone: the arrow Orders → PostgreSQL, drawn as a ghost route between the two cards still here.
  const drawn = await page.evaluate(() => {
    const s = window.__spike, id = i => s.tree.els[i].id
    return { ghosts: s.inv.drawn.routes.filter(r => r.ghost).map(r => `${id(r.a)}>${id(r.b)}`), reveal: s.renderer.freshReveal }
  })
  check('a removed arrow whose ends are still on the map is drawn as a ghost route', drawn.ghosts.includes('server.orders>db'), JSON.stringify(drawn))
  check('the new arrows have drawn into place', drawn.reveal === 1, JSON.stringify(drawn))
  // The changes as a journey under the bar, each a stop.
  const jbar = () => page.evaluate(() => { const j = document.getElementById('journey'); return { shown: !j.hidden, kind: j.className, stops: [...j.querySelectorAll('.j-stop')].map(b => b.className.replace('j-stop ', '') + ':' + b.querySelector('.j-label').textContent), current: [...j.querySelectorAll('.j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step') } })
  const jb = await jbar()
  check('the Changed lens puts every change on the journey bar, new, removed and moved told apart', jb.shown && jb.kind === 'j-changes' && jb.stops.length === Number(live.text.split(' ')[0]) && jb.stops.some(s => s.startsWith('t-removed:Orders → PostgreSQL')) && jb.stops.some(s => s.startsWith('t-moved:OrderRepository')) && jb.stops.some(s => s.startsWith('t-added:Order store')), JSON.stringify(jb))
  // Holding C shows the structure before: the new arrows go, the removed one is back, the new part veiled, the moved file points home.
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.down('c')
  await sleep(400)
  const held = await page.evaluate(() => {
    const s = window.__spike, id = i => s.tree.els[i].id
    return { mute: s.renderer.mute?.size ?? 0, fresh: s.tree.relNew.filter(Boolean).length, drawnFresh: s.last().fresh, banner: document.querySelector('.compare-banner')?.hidden === false ? document.querySelector('.compare-banner').textContent : null, legend: getComputedStyle(document.querySelector('.lens-legend')).visibility, solid: s.inv.drawn.routes.filter(r => !r.ghost).map(r => `${id(r.a)}>${id(r.b)}`), veils: s.inv.drawn.veils.map(id), moved: s.inv.drawn.routes.filter(r => r.ghost && r.color === 0xc084fc).map(r => `${id(r.a)}>${id(r.b)}`) }
  })
  check('holding C takes the new arrows off the map and says the structure before is showing, in place of the lens legend', held.mute === held.fresh && held.fresh > 0 && held.drawnFresh === 0 && /^The structure before/.test(held.banner ?? '') && held.legend === 'hidden', JSON.stringify(held))
  check('held, the removed arrow is drawn as it was, the new part veiled and the moved file pointing back to the part it left', held.solid.includes('server.orders>db') && held.veils.includes('server.store') && held.moved.some(m => m.endsWith('>server.orders')), JSON.stringify(held))
  await shot('3b-hold-c')
  await page.keyboard.up('c')
  await sleep(300)
  const released = await page.evaluate(() => ({ legend: getComputedStyle(document.querySelector('.lens-legend')).visibility, mute: window.__spike.renderer.mute, banner: document.querySelector('.compare-banner').hidden, fresh: window.__spike.last().fresh }))
  check('letting go of C brings the structure now back', released.mute === null && released.banner && released.fresh > 0 && released.legend === 'visible', JSON.stringify(released))
  // The panel's hold button does the same for a pointer or a finger.
  const btn = await page.evaluate(() => { const b = document.querySelector('#details .d-hold'); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })
  await page.mouse.move(btn[0], btn[1])
  await page.mouse.down()
  await sleep(300)
  const pressed = await page.evaluate(() => window.__spike.renderer.mute?.size ?? 0)
  await page.mouse.up()
  await sleep(200)
  check('pressing and holding the panel’s button shows the structure before, letting go ends it', pressed > 0 && (await page.evaluate(() => window.__spike.renderer.mute === null)), String(pressed))
  // A moved file's stop selects the file, and outlines it and the part it left.
  await page.evaluate(() => [...document.querySelectorAll('#journey .j-stop')].find(b => b.classList.contains('t-moved')).click())
  await sleep(1200)
  const mv = await page.evaluate(() => { const s = window.__spike, id = i => s.tree.els[i].id; return { sel: s.tree.els[s.renderer.selected]?.metadata?.path ?? null, rings: s.inv.drawn.rings.length, current: [...document.querySelectorAll('#journey .j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step') } })
  check('a moved file’s stop selects it, outlines it and the part it left, and marks it current', mv.sel?.endsWith('OrderRepository.java') && mv.rings === 2 && mv.current >= 0, JSON.stringify(mv))
  await page.evaluate(() => [...document.querySelectorAll('#journey .j-stop')].find(b => b.classList.contains('t-removed')).click())
  await sleep(1300)
  const rm = await page.evaluate(() => { const s = window.__spike, id = i => s.tree.els[i].id; return s.inv.drawn.rings.map(r => id(r.i)).sort() })
  check('a removed arrow’s stop frames its two ends, outlined, with its ghost between them', JSON.stringify(rm) === JSON.stringify(['db', 'server.orders']), JSON.stringify(rm))
  await shot('3c-removed-stop')
  // A new arrow's stop, picked from the whole map where its two cards sit closed inside the server,
  // opens the server and frames both cards, as an open problem does, with the arrow in the panel.
  const ends = () => page.evaluate(() => {
    const s = window.__spike, r = s.renderer, frames = s.freeFrames()
    return ['server.orders', 'server.store'].map(id => {
      const i = s.id(id), [x, y, w, h] = r.screenRectOf(i)
      return { id, itself: r.rep(i) === i, w: Math.round(w), named: frames.some(f => x >= f[0] - 1 && y >= f[1] - 1 && x + Math.min(w, 160) <= f[2] + 1 && y + Math.min(h, 40) <= f[3] + 1) }
    })
  })
  await page.evaluate(() => { window.__spike.select(0); window.__spike.fit(0) })
  await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 })
  await sleep(500)
  const closed = await ends()
  check('at the whole map the new arrow’s two cards are inside the closed server', closed.every(e => !e.itself || e.w < 40), JSON.stringify(closed))
  await page.evaluate(() => [...document.querySelectorAll('#journey .j-stop')].find(b => b.querySelector('.j-label').textContent === 'Orders → Order store').click())
  await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 })
  await sleep(600)
  const framed = await ends()
  const opened = await page.evaluate(() => ({ h2: document.querySelector('#details h2')?.textContent ?? '', current: [...document.querySelectorAll('#journey .j-stop')].find(b => b.getAttribute('aria-current') === 'step')?.querySelector('.j-label').textContent }))
  check('a new arrow’s stop frames its two cards open, each drawn as itself with its name in the room the panel leaves, its arrow in the panel', framed.every(e => e.itself && e.named && e.w >= 40) && /Orders/.test(opened.h2) && /Order store/.test(opened.h2) && opened.current === 'Orders → Order store', JSON.stringify({ framed, ...opened }))
  await shot('3d-added-stop-framed')
  await page.evaluate(() => window.__spike.select(0))
  await sleep(300)

  // A new endpoint in the list is a jump to the file that serves it.
  const jumped = await page.evaluate(async () => {
    const b = [...document.querySelectorAll('#details .d-changes button')].find(x => x.textContent.startsWith('DELETE'))
    b?.click()
    await new Promise(r => setTimeout(r, 1200))
    const s = window.__spike
    return s.tree.els[s.renderer.selected]?.metadata?.path ?? null
  })
  check('a new endpoint jumps to the file that serves it', jumped === 'server/src/main/java/com/shop/orders/OrderController.java', jumped)
  await shot('4-jump-to-endpoint')
  // A new dependency jumps to its arrow.
  await page.evaluate(() => window.__spike.select(0))
  await sleep(500)
  const arrow = await page.evaluate(async () => {
    const b = [...document.querySelectorAll('#details .d-changes button')].find(x => x.textContent.startsWith('Orders → Order store'))
    b?.click()
    await new Promise(r => setTimeout(r, 1200))
    return document.querySelector('#details h2')?.textContent ?? null
  })
  check('a new dependency opens its arrow', !!arrow && /Orders/.test(arrow) && /Order store/.test(arrow), arrow)
  await shot('5-jump-to-arrow')
  // Over an open arrow, the count brings the list back.
  await page.click('#changes')
  await page.click('#changes')
  await sleep(600)
  check('the count shows the list over an open arrow', await page.evaluate(() => !!document.querySelector('#details .d-changes') && window.__spike.renderer.lens?.name === 'changed'))

  // A narrow screen still shows the count, at the whole map too.
  await page.setViewport({ width: 390, height: 800 })
  await open()
  const narrow = await chip()
  check('a narrow screen shows the count at the whole map', !!narrow, JSON.stringify(narrow))
  await shot('5b-narrow')
  await page.setViewport({ width: 1600, height: 1000 })

  // The requests view marks the endpoint itself.
  await open('&view=requests&lens=changed')
  const req = await page.evaluate(() => ({ chip: (document.getElementById('changes').hidden ? null : document.getElementById('changes').textContent), rows: [...document.querySelectorAll('#details .d-changes .d-rel')].map(b => b.textContent) }))
  check('the requests view lists the new endpoint too, from the address', !!req.chip && req.rows.some(r => r.startsWith('DELETE /api/orders/{id}')), JSON.stringify(req))
  await shot('6-requests-view')

  // The count turns the lens off again.
  await open('&lens=changed')
  await page.click('#changes')
  await sleep(500)
  const off = await page.evaluate(() => ({ lens: window.__spike.renderer.lens?.name ?? null, outline: !!document.querySelector('#details .d-outline:not(.d-changes)'), panel: !document.getElementById('details').hidden }))
  // The changes list goes with the lens; the outline was not asked for, so the map takes the room back.
  check('the count turns the lens off, and the panel goes with its list', off.lens === null && !off.outline && !off.panel, JSON.stringify(off))

  // The change gone to is part of the place: picked, its evidence followed and the wire closed again,
  // the address names it and a reload comes back to it, the arrow in the panel and its stop current,
  // on a phone, at 200% and on a desktop. A link naming a change no longer listed says so.
  const changeNow = () => page.evaluate(() => ({
    change: new URLSearchParams(location.search).get('change'),
    h2: document.querySelector('#details h2')?.textContent ?? '',
    current: [...document.querySelectorAll('#journey .j-stop')].find(b => b.getAttribute('aria-current') === 'step')?.querySelector('.j-label').textContent ?? null,
    edge: (e => (e ? [window.__spike.tree.els[e.s].id, window.__spike.tree.els[e.t].id].sort().join('~') : null))(window.__spike.renderer.edge),
  }))
  const kept = c => c.change === 'dependency~server.orders~server.store' && c.current === 'Orders → Order store' && /Orders/.test(c.h2) && /Order store/.test(c.h2) && c.edge === 'server.orders~server.store'
  for (const [label, vp] of [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 800, height: 500, deviceScaleFactor: 2 }], ['desktop', { width: 1600, height: 1000 }]]) {
    await page.setViewport(vp)
    await open('&lens=changed')
    await page.evaluate(() => [...document.querySelectorAll('#journey .j-stop')].find(b => b.querySelector('.j-label').textContent === 'Orders → Order store').click())
    await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 })
    await sleep(500)
    await page.evaluate(() => document.querySelector('#details .d-follow')?.click())
    await page.waitForFunction(() => { const w = document.querySelector('.wire'); return w && !w.hidden }, { timeout: 15000 }).catch(() => {})
    await sleep(600)
    const followed = await page.evaluate(() => new URLSearchParams(location.search).get('wire'))
    await page.click('.wire .w-close')
    await page.waitForFunction(() => document.querySelector('.wire')?.hidden, { timeout: 15000 }).catch(() => {})
    await sleep(900)
    const closedNow = await changeNow()
    await shot(`7-change-closed-${label.replace('%', 'pct')}`)
    check(`${label}: a change followed and folded back is in the address, its arrow in the panel`, !!followed && kept(closedNow), JSON.stringify({ followed, closedNow }))
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 })
    await sleep(900)
    const reloadedNow = await changeNow()
    await shot(`7-change-reloaded-${label.replace('%', 'pct')}`)
    check(`${label}: a reload comes back to the change, its stop current and its arrow in the panel`, kept(reloadedNow), JSON.stringify(reloadedNow))
  }
  await open('&lens=changed&change=dependency~server.nothing~db')
  const goneNow = await page.evaluate(() => ({ toast: document.querySelector('.toast')?.textContent ?? '', change: new URLSearchParams(location.search).get('change') }))
  check('a link naming a change no longer listed says so, and the address drops it', /no longer in the list/.test(goneNow.toast) && goneNow.change === null, JSON.stringify(goneNow))
  await page.setViewport({ width: 1600, height: 1000 })

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
} finally {
  await browser.close()
  rmSync(join(repo, '..'), { recursive: true, force: true })
  rmSync(join('imports', NAME), { recursive: true, force: true })
  for (const f of [`${NAME}.json`, `${NAME}.requests.json`]) rmSync(join('public/models', f), { force: true })
  writeIndex()
}
const failed = Object.entries(results).filter(([, v]) => v !== 'pass')
console.log(`${Object.keys(results).length - failed.length}/${Object.keys(results).length} pass`)
if (failed.length) process.exitCode = 1
