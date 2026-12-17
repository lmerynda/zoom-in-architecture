// Black-box checks of the controls: few of them, each doing one thing, none acting behind a
// dialog, readable text, and motion that is short and stops when asked.
// usage: node scripts/controls-test.mjs [outDir]   (dev server running)
import { launch } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv[2] ?? 'shots/controls'
const base = process.env.SPIKE_URL ?? 'http://localhost:5180/'
mkdirSync(outDir, { recursive: true })
const browser = await launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  // Software GL: headless Chrome on the GPU stalls mid-flight on some machines; these checks need no speed.
  args: ['--window-size=1600,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const shot = name => page.screenshot({ path: join(outDir, `${name}.png`) })
let failed = 0
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'pass' : 'FAIL', name, ok ? '' : detail) }
const open = async q => {
  await page.goto(`${base}?${q}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await page.evaluate(() => { try { localStorage.setItem('zoom.introSeen', '1') } catch { /* */ } })
  await sleep(300)
}
const landed = async () => { await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 }); await sleep(200) }
const camera = () => page.evaluate(() => { const c = window.__spike.cam; return [c.x, c.y, c.z] })
const sameCam = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 1e-6 * Math.max(1, Math.abs(v)))
/** Opens the outline from the bar (behind More when the bar is full). */
const outline = async () => { await page.evaluate(() => { if (document.getElementById('outline').getAttribute('aria-expanded') !== 'true') document.getElementById('outline').click() }); await sleep(200) }
/** Clicks a bar control, opening More first when it went behind it. */
const barClick = async sel => { if (await page.evaluate(sel => !!document.querySelector('#more-menu')?.querySelector(sel) && document.getElementById('more-menu').hidden, sel)) await page.click('#more-btn'); await page.click(sel) }
const focusMap = () => page.evaluate(() => document.querySelector('#stage canvas').focus())

try {
  await open('model=knights-of-darkness')

  // An unknown map says so and lists the maps there are.
  await page.goto(`${base}?model=no-such-map`, { waitUntil: 'load' })
  await page.waitForFunction(() => !document.getElementById('failed').hidden, { timeout: 30000 })
  const failedText = await page.evaluate(() => ({ h: document.querySelector('#failed h2').textContent, maps: document.querySelectorAll('#failed a').length }))
  check('an unknown map says so and offers the maps there are', /No map named/.test(failedText.h) && failedText.maps > 0, JSON.stringify(failedText))
  await open('model=knights-of-darkness')

  // The minimap waits while the whole map is in view, and shows once you go in.
  await sleep(600)
  const wholeHidden = await page.evaluate(() => getComputedStyle(document.getElementById('minimap')).visibility === 'hidden')
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend')))
  await landed()
  await sleep(400)
  const inShown = await page.evaluate(() => getComputedStyle(document.getElementById('minimap')).visibility !== 'hidden')
  check('the minimap hides on the whole map and shows inside it', wholeHidden && inShown, JSON.stringify({ wholeHidden, inShown }))

  {
  // Deep in a map the minimap says where you are among your siblings, and Space looks up and comes back.
  await open('model=synthetic&n=2000')
  const deep = await page.evaluate(() => { const t = window.__spike.tree; let i = 0; while (t.children[i].length) i = t.children[i][t.children[i].length - 1]; return t.parent[i] })
  await page.evaluate(i => window.__spike.fly(i), deep)
  await landed()
  await sleep(400)
  const local = await page.evaluate(() => {
    const s = window.__spike, t = s.tree, here = s.renderer.breadcrumb().at(-1), frame = t.parent[here]
    return { here: t.els[here].title, frame: t.els[frame].title, siblings: t.children[frame].map(c => t.els[c].title), top: t.els[s.renderer.breadcrumb()[0]].title, said: document.getElementById('minimap').getAttribute('aria-label') }
  })
  check('the minimap\'s local map names the place\'s parent and every sibling', local.said.startsWith(`Minimap: in ${local.frame} ${local.siblings.join(', ')}; you are in ${local.here}; part of ${local.top}`), JSON.stringify(local))
  await shot('02-minimap-deep')

  await focusMap()
  const held = await camera()
  await page.keyboard.down(' ')
  await landed()
  const up = await camera()
  const mark = await page.evaluate(() => !document.querySelector('.overview-mark').hidden)
  await shot('03-space-held')
  await page.keyboard.up(' ')
  await landed()
  check('holding Space pulls back, with a box on the view to return to', up[2] < held[2] * 0.8 && mark, JSON.stringify({ held, up, mark }))
  check('letting go of Space returns to the identical camera', sameCam(held, await camera()), JSON.stringify({ held, back: await camera() }))
  check('the box is gone once Space is let go', await page.evaluate(() => document.querySelector('.overview-mark').hidden))

  // Let go mid-flight: it turns back at once and still lands exactly.
  await page.keyboard.down(' ')
  await sleep(120)
  await page.keyboard.up(' ')
  await landed()
  check('Space let go mid-flight still returns to the identical camera', sameCam(held, await camera()), JSON.stringify({ held, back: await camera() }))

  // Moving yourself while holding keeps you where you went.
  await page.keyboard.down(' ')
  await landed()
  await page.mouse.move(400, 400)
  await page.mouse.wheel({ deltaY: 300 })
  await sleep(300)
  await page.keyboard.up(' ')
  await sleep(800)
  const moved = await camera()
  check('a wheel while holding Space takes over: letting go stays', !sameCam(held, moved) && moved[2] < held[2], JSON.stringify({ held, moved }))

  // Space on a button is the button's.
  await page.evaluate(i => window.__spike.fly(i), deep)
  await landed()
  const atButton = await camera()
  await page.focus('#help')
  await page.keyboard.down(' ')
  await sleep(300)
  const buttonOverview = await page.evaluate(() => !document.querySelector('.overview-mark').hidden)
  await page.keyboard.up(' ')
  await sleep(200)
  const helpOpen = await page.evaluate(() => !document.querySelector('.help-overlay').hidden)
  check('Space on a button presses it and leaves the camera alone', helpOpen && !buttonOverview && sameCam(atButton, await camera()), JSON.stringify({ helpOpen, buttonOverview }))
  await page.keyboard.press('Escape')

  // Reduced motion: the overview cuts there and back.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  // The page hears of the change by an event: wait until its camera cuts, not a guess at how long that takes.
  await page.waitForFunction(() => window.__spike.cam.maxFlightMs === 0, { timeout: 5000 })
  await focusMap()
  // A flight still under way (closing Help under load) is not the overview's: let it land first.
  await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 15000 })
  await page.keyboard.down(' ')
  const cut = await page.evaluate(() => ({ flying: window.__spike.cam.flying, z: window.__spike.cam.z }))
  await page.keyboard.up(' ')
  const cutBack = await page.evaluate(() => window.__spike.cam.flying)
  check('with reduced motion Space cuts out and back, no flight', !cut.flying && cut.z < atButton[2] * 0.8 && !cutBack && sameCam(atButton, await camera()), JSON.stringify({ cut, cutBack }))
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])

  // Pressing a part on the minimap previews it and the jump waits for release: on the locator,
  // releasing off the minimap cancels; on the local map a press that moves steers instead.
  const spot = (which, pick) => page.evaluate((which, pick) => {
    const s = window.__spike, t = s.tree, here = s.renderer.breadcrumb().at(-1), top = s.renderer.breadcrumb()[0]
    const other = pick === 'sibling' ? t.children[t.parent[here]].find(c => c !== here) : t.children[0].find(c => c !== top)
    const r = document.getElementById('minimap').getBoundingClientRect(), p = s.minimap[which], wr = s.world.rect
    return { title: t.els[other].title, x: r.left + p.ox + (wr[other * 4] + wr[other * 4 + 2] / 2) * p.s, y: r.top + p.oy + (wr[other * 4 + 1] + wr[other * 4 + 3] / 2) * p.s }
  }, which, pick)
  const before = await camera()
  const far = await spot('global', 'top')
  await page.mouse.move(far.x, far.y)
  await page.mouse.down()
  await sleep(300)
  const aiming = await page.evaluate(() => ({ title: document.getElementById('minimap').title, said: document.getElementById('minimap').getAttribute('aria-label') }))
  await shot('05-minimap-press-locator')
  check('pressing a far part on the locator names it, previews its inside and moves nothing', aiming.title.startsWith(far.title) && aiming.said.startsWith(`Minimap: pressing on ${far.title}`) && sameCam(before, await camera()), JSON.stringify({ aiming, far: far.title }))
  await page.mouse.move(5, 5)
  await page.mouse.up()
  await sleep(400)
  check('releasing off the minimap cancels the jump', sameCam(before, await camera()))
  const sib = await spot('local', 'sibling')
  await page.mouse.move(sib.x, sib.y)
  await page.mouse.down()
  await sleep(300)
  const pressing = await page.evaluate(() => document.getElementById('minimap').title)
  check('pressing a sibling on the minimap names it and moves nothing yet', pressing.startsWith(sib.title) && sameCam(before, await camera()), JSON.stringify({ pressing, sib: sib.title }))
  await page.mouse.up()
  await landed()
  const arrived = await page.evaluate(() => window.__spike.renderer.breadcrumb().map(i => window.__spike.tree.els[i].title))
  check('releasing on a sibling goes there', !sameCam(before, await camera()) && arrived.includes(sib.title), JSON.stringify({ arrived, sib: sib.title }))

  // Dragging on the local map from where you are to a sibling keeps the frame pressed in, though the
  // view crosses the gap between them (where you are is then their parent), and lands on the sibling.
  const own = await page.evaluate(() => {
    const s = window.__spike, t = s.tree, here = s.renderer.breadcrumb().at(-1), r = document.getElementById('minimap').getBoundingClientRect(), p = s.minimap.local, wr = s.world.rect
    const at = i => [r.left + p.ox + (wr[i * 4] + wr[i * 4 + 2] / 2) * p.s, r.top + p.oy + (wr[i * 4 + 1] + wr[i * 4 + 3] / 2) * p.s]
    const sibs = t.children[t.parent[here]].filter(c => c !== here), [hx, hy] = at(here)
    const to = sibs.map(c => [c, ...at(c)]).sort((a, b) => Math.hypot(b[1] - hx, b[2] - hy) - Math.hypot(a[1] - hx, a[2] - hy))[0]
    return { frame: `Minimap: in ${t.els[t.parent[here]].title} `, x: hx, y: hy, to: { title: t.els[to[0]].title, x: to[1], y: to[2] } }
  })
  await page.mouse.move(own.x, own.y)
  await page.mouse.down()
  const frames = []
  for (let k = 1; k <= 12; k++) {
    await page.mouse.move(own.x + (own.to.x - own.x) * k / 12, own.y + (own.to.y - own.y) * k / 12)
    await sleep(80)
    frames.push(await page.evaluate(() => document.getElementById('minimap').getAttribute('aria-label').slice(0, 80)))
  }
  await shot('06-minimap-drag')
  await page.mouse.up()
  await sleep(500)
  const dragged = await page.evaluate(() => ({ crumbs: window.__spike.renderer.breadcrumb().map(i => window.__spike.tree.els[i].title), inView: window.__spike.last().inView, empty: !document.getElementById('empty').hidden }))
  check('a drag on the local map keeps the frame it was pressed in', frames.every(f => f.startsWith(own.frame)), JSON.stringify({ frame: own.frame, frames }))
  check('a drag on the local map lands on the sibling dragged to, not empty space', dragged.crumbs.includes(own.to.title) && dragged.inView > 0 && !dragged.empty, JSON.stringify({ dragged, to: own.to.title }))
  // Resting on an ancestor's crumb shows it among its siblings.
  const crumb = (await page.$$('#crumbs button'))[1]
  await crumb.hover()
  await sleep(200)
  const near = await page.evaluate(() => { const c = document.querySelector('.neighbourhood'); return !!c && !c.hidden && c.getBoundingClientRect().top >= document.getElementById('crumbs').getBoundingClientRect().bottom })
  await shot('04-crumb-neighbourhood')
  await page.mouse.move(600, 500)
  await sleep(100)
  check('resting on a crumb shows its neighbourhood under it, gone on leaving', near && (await page.evaluate(() => document.querySelector('.neighbourhood').hidden)), JSON.stringify({ near }))

  // Deep in the 10k landscape, an open part whose corner is off the screen (Search API, after a drag on the
  // minimap) keeps its name tab off the frames' tabs held at the top left (Orders Area, Pricing Hub).
  await page.setViewport({ width: 1440, height: 900 })
  await open('model=synthetic&n=10000')
  await page.evaluate(() => window.__spike.cam.set(183.895, 178.7005, 59.8492))
  await sleep(600)
  const tabs = await page.evaluate(() => window.__spike.renderer.badges.filter(b => b[3] >= 15 && b[1] < 220).map(b => b.map(Math.round)))
  const stacked = tabs.flatMap((a, k) => tabs.slice(k + 1).filter(b => a[0] < b[0] + b[2] - 1 && b[0] < a[0] + a[2] - 1 && a[1] < b[1] + b[3] - 1 && b[1] < a[1] + a[3] - 1).map(b => [a, b]))
  check('name tabs at the top of the map never sit on one another', tabs.length >= 3 && stacked.length === 0, JSON.stringify({ tabs, stacked }))

  // In Search API, a drag on the local map released in the gap before Catalog Service settles on a
  // part, not on the empty space between them.
  await open('model=synthetic&n=10000')
  const searchApi = await page.evaluate(() => { const t = window.__spike.tree, at = (i, n) => t.els[i].title === n; for (let i = 1; i < t.size; i++) if (at(i, 'Search API') && at(t.parent[i], 'Pricing Hub') && at(t.parent[t.parent[i]], 'Orders Area')) return i; return -1 })
  await page.evaluate(i => window.__spike.fly(i), searchApi)
  await landed()
  const gapDrag = await page.evaluate(i => {
    const s = window.__spike, t = s.tree, wr = s.world.rect, r = document.getElementById('minimap').getBoundingClientRect(), p = s.minimap.local
    const cat = t.children[t.parent[i]].find(c => t.els[c].title === 'Catalog Service')
    const sx = r.left + p.ox, sy = r.top + p.oy, cy = wr[i * 4 + 1] + wr[i * 4 + 3] / 2
    return { x: sx + (wr[i * 4] + wr[i * 4 + 2] / 2) * p.s, y: sy + cy * p.s, tx: sx + ((wr[i * 4] + wr[i * 4 + 2] + wr[cat * 4]) / 2) * p.s, ty: sy + cy * p.s }
  }, searchApi)
  await page.mouse.move(gapDrag.x, gapDrag.y)
  await page.mouse.down()
  for (let k = 1; k <= 10; k++) { await page.mouse.move(gapDrag.x + (gapDrag.tx - gapDrag.x) * k / 10, gapDrag.y + (gapDrag.ty - gapDrag.y) * k / 10); await sleep(60) }
  await page.mouse.up()
  await sleep(300)
  await landed()
  const settled = await page.evaluate(i => {
    const s = window.__spike, t = s.tree, wr = s.world.rect, cam = s.cam, [x0, y0] = cam.toWorld(0, 0), [x1, y1] = cam.toWorld(cam.w, cam.h)
    const share = c => Math.max(0, Math.min(x1, wr[c * 4] + wr[c * 4 + 2]) - Math.max(x0, wr[c * 4])) * Math.max(0, Math.min(y1, wr[c * 4 + 1] + wr[c * 4 + 3]) - Math.max(y0, wr[c * 4 + 1])) / ((x1 - x0) * (y1 - y0))
    const cover = Math.max(...t.children[t.parent[i]].map(share))
    return { cover: +cover.toFixed(2), crumbs: s.renderer.breadcrumb().map(k => t.els[k].title) }
  }, searchApi)
  await shot('06b-minimap-gap-drop')
  check('a drag on the local map released in a gap settles on the part nearest, not the space between', settled.cover >= 0.4 && ['Search API', 'Catalog Service'].includes(settled.crumbs.at(-1)), JSON.stringify(settled))

  // Zoomed further into Search API, the frames' tabs held at the top left stand in a strip of their
  // own across the frame: the cards pass under it, so nothing of them shows beside or under the tabs.
  await page.evaluate(i => window.__spike.fly(i), searchApi)
  await landed()
  for (let k = 0; k < 4; k++) { await page.mouse.move(176, 552); await page.mouse.wheel({ deltaY: -120 }); await sleep(90) }
  await sleep(900)
  const heldTabs = await page.evaluate(() => { const R = window.__spike.renderer; return { right: Math.round(R.frameTabs.right), bottom: Math.round(R.frameTabs.bottom), framed: R.framed.map(i => window.__spike.tree.els[i].title), tops: R.framed.map(i => Math.round(R.screenRectOf(i)[1])) } })
  const png = await page.screenshot({ encoding: 'base64' })
  const strip = await page.evaluate(async (png, h) => {
    const img = new Image()
    img.src = `data:image/png;base64,${png}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width; c.height = img.height
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    // Right of the tabs to near the screen's edge, from below the bar to the tabs' foot, above and
    // below the place's own top line (held 32 px under the bar).
    const x0 = h.right + 6, keys = new Map()
    let px = 0
    for (const [y0, y1] of [[70, 89], [96, h.bottom - 2]]) {
      const d = g.getImageData(x0, y0, img.width - 24 - x0, y1 - y0).data
      for (let k = 0; k < d.length; k += 4) { const key = `${d[k] >> 3},${d[k + 1] >> 3},${d[k + 2] >> 3}`; keys.set(key, (keys.get(key) ?? 0) + 1) }
      px += d.length / 4
    }
    return { off: +(1 - Math.max(...keys.values()) / px).toFixed(4), px }
  }, png, heldTabs)
  await shot('06c-held-tabs-strip')
  check('the frames\' tabs held at the top left stand in a strip no card shows through', heldTabs.tops.length === 2 && heldTabs.tops.every(y => y < 92) && strip.px > 2000 && strip.off < 0.01, JSON.stringify({ heldTabs, strip }))

  // The wheel on a leaf with nothing inside and no file (Search Module, in Ledger Controller) stops
  // with it framed at rest among its siblings: whole on screen at about two thirds of the frame,
  // centred after a pause though the wheel turned near its corner, naming the level, not 228k%;
  // its neighbours marked and the siblings out of its play receding. A real map's leaf (acme's
  // Product DB) rests the same way.
  const restOn = async (leaf, corner) => {
    await page.evaluate(i => window.__spike.fly(window.__spike.tree.parent[i]), leaf)
    await landed()
    for (let k = 0; k < 40; k++) {
      const [x, y] = await page.evaluate((i, corner) => { const r = window.__spike.renderer.screenRectOf(i); return corner ? [r[0] + r[2] * 0.15, r[1] + r[3] * 0.2] : [r[0] + r[2] / 2, r[1] + r[3] / 2] }, leaf, corner)
      await page.mouse.move(Math.max(5, Math.min(1435, x)), Math.max(70, Math.min(860, y)))
      await page.mouse.wheel({ deltaY: -200 })
      await sleep(60)
    }
    await sleep(1400)
    await landed()
    return page.evaluate(i => {
      const s = window.__spike, R = s.renderer, t = s.tree, [x, y, w, h] = R.screenRectOf(i), [l, top, r, b] = s.freeFrames()[0], p = t.parent[i]
      return {
        z: s.cam.z, fill: +Math.max(w / (r - l), h / (b - top)).toFixed(3), dx: Math.round(x + w / 2 - (l + r) / 2), dy: Math.round(y + h / 2 - (top + b) / 2),
        whole: x >= l - 1 && y >= top - 1 && x + w <= r + 1 && y + h <= b + 1, readout: document.querySelector('#zoombar .z-pct').textContent,
        crumb: t.els[R.breadcrumb().at(-1)]?.title, rest: R.restLeaf === i,
        sibs: t.children[p].filter(c => c !== i).map(c => ({ title: t.els[c].title, dimmed: R.dimmed(c), linked: R.linked(c) })),
      }
    }, leaf)
  }
  const searchModule = await page.evaluate(() => { const t = window.__spike.tree, at = (i, n) => t.els[i].title === n; for (let i = 1; i < t.size; i++) if (at(i, 'Search Module') && at(t.parent[i], 'Ledger Controller') && at(t.parent[t.parent[i]], 'Search API')) return i; return -1 })
  const rested = await restOn(searchModule, true)
  await shot('06e-leaf-rest')
  // On, where the pointer was left (beside the leaf once it was centred), then on the leaf itself.
  for (let k = 0; k < 5; k++) { await page.mouse.wheel({ deltaY: -200 }); await sleep(60) }
  await page.mouse.move(...await page.evaluate(i => { const r = window.__spike.renderer.screenRectOf(i); return [r[0] + r[2] / 2, r[1] + r[3] / 2] }, searchModule))
  for (let k = 0; k < 5; k++) { await page.mouse.wheel({ deltaY: -200 }); await sleep(60) }
  await sleep(900)
  const further = await page.evaluate(() => window.__spike.cam.z)
  check('the wheel on a leaf with nothing further rests with it whole, centred at two thirds of the frame, and goes no deeper',
    searchModule > 0 && rested.whole && Math.abs(rested.fill - 0.66) < 0.03 && Math.abs(rested.dx) <= 3 && Math.abs(rested.dy) <= 3 && further <= rested.z * 1.0001, JSON.stringify({ rested, further }))
  check('the leaf rested on is the place: named in the breadcrumb and by the zoom readout as a Module, not a magnification',
    rested.rest && rested.crumb === 'Search Module' && rested.readout === 'Module', JSON.stringify(rested))
  check('round the leaf rested on, its neighbours are marked and the siblings out of its play recede',
    rested.sibs.some(s => s.linked && !s.dimmed) && rested.sibs.filter(s => !s.linked).every(s => s.dimmed) && rested.sibs.some(s => s.dimmed), JSON.stringify(rested.sibs))
  await open('model=acme')
  const acmeRest = await restOn(await page.evaluate(() => window.__spike.id('acme.catalog.productDb')), false)
  await shot('06f-acme-leaf-rest')
  check('a real map\'s leaf rests the same way, its readout naming it', acmeRest.whole && Math.abs(acmeRest.fill - 0.66) < 0.03 && acmeRest.crumb === 'Product DB' && acmeRest.readout === 'Database', JSON.stringify(acmeRest))
  // An ordinary off-centre wheel journey, the pointer never moved toward the middle (the reviewer's
  // own, at 1440×900): the leaf the last turn stopped on rests, named by the breadcrumb and the
  // readout, as a centred approach does.
  await page.setViewport({ width: 1440, height: 900 })
  await open('model=synthetic&n=10000')
  for (const [x, y, d, n] of [[303, 373, -125, 5], [303, 373, -125, 6], [239, 623, -120, 6], [822, 535, -121, 5], [831, 540, -122, 6]]) {
    await page.mouse.move(x, y)
    for (let k = 0; k < n; k++) { await page.mouse.wheel({ deltaY: d }); await sleep(50) }
    await sleep(900)
    await landed()
  }
  await sleep(600)
  await landed()
  const leafView = () => page.evaluate(() => {
    const s = window.__spike, R = s.renderer, t = s.tree, i = R.restLeaf, [l, top, r, b] = s.freeFrames()[0]
    const sm = (() => { for (let k = 1; k < t.size; k++) if (t.els[k].title === 'Search Module' && t.els[t.parent[k]].title === 'Ledger Controller') return k; return -1 })()
    const [x, y, w, h] = R.screenRectOf(sm)
    return { crumbs: R.breadcrumb().map(k => t.els[k].title).join(' › '), readout: document.querySelector('#zoombar .z-pct').textContent, rest: i > 0 ? t.els[i].title : '', whole: x >= l - 1 && y >= top - 1 && x + w <= r + 1 && y + h <= b + 1, fill: +Math.max(w / (r - l), h / (b - top)).toFixed(3), dx: Math.round(x + w / 2 - (l + r) / 2), dy: Math.round(y + h / 2 - (top + b) / 2) }
  })
  const offCentre = await leafView()
  await shot('06g-leaf-rest-off-centre')
  check('an off-centre wheel journey to Search Module rests on it as a centred one does: breadcrumb, readout and framing agree',
    offCentre.crumbs === 'Orders Area › Pricing Hub › Search API › Ledger Controller › Search Module' && offCentre.readout === 'Module' && offCentre.rest === 'Search Module' && offCentre.whole && Math.abs(offCentre.fill - 0.66) < 0.03 && Math.abs(offCentre.dx) <= 3 && Math.abs(offCentre.dy) <= 3, JSON.stringify(offCentre))
  // A drag in the pause after the wheel stopped on a leaf is the reader moving on: no rest pulls the view back.
  const sm = await page.evaluate(() => { const t = window.__spike.tree; for (let k = 1; k < t.size; k++) if (t.els[k].title === 'Search Module' && t.els[t.parent[k]].title === 'Ledger Controller') return k; return -1 })
  await page.evaluate(i => window.__spike.fly(window.__spike.tree.parent[i]), sm)
  await landed()
  let at = [0, 0]
  for (let k = 0; k < 30; k++) {
    const [x, y] = await page.evaluate(i => { const r = window.__spike.renderer.screenRectOf(i); return [r[0] + r[2] * 0.15, r[1] + r[3] * 0.2] }, sm)
    at = [Math.max(5, Math.min(1435, x)), Math.max(70, Math.min(860, y))]
    await page.mouse.move(...at)
    await page.mouse.wheel({ deltaY: -200 })
    await sleep(40)
  }
  await page.mouse.down()
  await page.mouse.move(at[0] + 260, at[1] + 200, { steps: 6 })
  await sleep(150)
  await page.mouse.up()
  await sleep(1200)
  await landed()
  const draggedOff = await leafView()
  check('a drag in the pause after the wheel stops on a leaf keeps where the drag left it, uncentred', Math.hypot(draggedOff.dx, draggedOff.dy) > 120, JSON.stringify(draggedOff))
  await page.setViewport({ width: 1600, height: 1000 })
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness')
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend')))
  await landed()
  }

  // Gone: the command wheel, routes, pins, sound, the shortcut sentence.
  const gone = await page.evaluate(() => ({ radial: !!document.querySelector('.radial'), route: !!document.querySelector('.routepanel'), help: document.getElementById('help').tagName }))
  check('no command wheel or route panel; Help is a button', !gone.radial && !gone.route && gone.help === 'BUTTON', JSON.stringify(gone))

  // The closed search box is out of the tab order: Tab never lands in it, typing never fills it.
  await focusMap()
  for (let k = 0; k < 6; k++) await page.keyboard.press('Tab')
  const tabbed = await page.evaluate(() => ({ inPalette: !!document.activeElement?.closest('.palette'), value: document.querySelector('.palette input').value }))
  await page.keyboard.type('war')
  check('Tab never reaches the closed search box', !tabbed.inPalette && (await page.evaluate(() => document.querySelector('.palette input').value)) === '', JSON.stringify(tabbed))

  // Help is a dialog: focus moves in, map keys do nothing behind it, Esc closes it.
  await focusMap()
  await page.keyboard.press('?')
  await sleep(100)
  const before = await camera()
  const dialog = await page.evaluate(() => { const d = document.querySelector('.help-overlay'); return { open: !d.hidden, role: d.getAttribute('role'), modal: d.getAttribute('aria-modal'), focusIn: d.contains(document.activeElement) } })
  for (const k of ['.', ']', 'Backspace', 'ArrowRight']) await page.keyboard.press(k)
  await sleep(300)
  check('Help opens as a modal dialog holding focus', dialog.open && dialog.role === 'dialog' && dialog.modal === 'true' && dialog.focusIn, JSON.stringify(dialog))
  check('map keys do nothing under Help', sameCam(before, await camera()))
  await shot('01-help')
  await page.keyboard.press('Escape')
  check('Esc closes Help', await page.evaluate(() => document.querySelector('.help-overlay').hidden))

  // Esc closes one layer at a time and never moves the camera.
  await page.evaluate(() => { const s = window.__spike; s.select(s.id('backend.military')) })
  await page.click('.model-current')
  await page.keyboard.press('Escape')
  const afterMenu = await page.evaluate(() => ({ menu: document.querySelector('.model-menu').hidden, selected: window.__spike.renderer.selected }))
  check('Esc on the model menu closes it and keeps the selection', afterMenu.menu && afterMenu.selected > 0, JSON.stringify(afterMenu))
  await focusMap()
  await page.keyboard.press('Escape')
  const cam0 = await camera()
  await page.keyboard.press('Escape')
  await sleep(500)
  check('Esc clears the selection, then does nothing', (await page.evaluate(() => window.__spike.renderer.selected)) === -1 && sameCam(cam0, await camera()))

  // . and , belong to the Coupling layout.
  await page.keyboard.press('.')
  await sleep(200)
  check('. does not select in the Architecture view', (await page.evaluate(() => window.__spike.renderer.selected)) === -1)

  // Alt+↑ goes up a level; Back is the previous place.
  await page.evaluate(() => { const s = window.__spike; s.controls.goSelect(s.id('backend.military')) })
  await landed()
  await focusMap()
  await page.keyboard.down('Alt'); await page.keyboard.press('ArrowUp'); await page.keyboard.up('Alt')
  await landed()
  check('Alt+↑ goes to the parent', (await page.evaluate(() => window.__spike.tree.els[window.__spike.renderer.selected]?.id)) === 'backend')

  // Search puts features and named parts first: "spy" finds the Spies feature before any loose match.
  await focusMap()
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await page.keyboard.type('spy')
  await sleep(200)
  const spy = await page.evaluate(() => [...document.querySelectorAll('.palette .row')].slice(0, 3).map(r => r.querySelector('.kind').textContent + ':' + r.querySelector('b').textContent))
  check('search ranks the Spies feature first for "spy"', spy[0] === 'feature:Spies', JSON.stringify(spy))
  await shot('03-search')
  // Nothing found: the features are offered, and picking one searches it with the box still open.
  await page.evaluate(() => { const i = document.querySelector('.palette input'); i.value = 'zzqx'; i.dispatchEvent(new Event('input')) })
  await sleep(100)
  await page.keyboard.press('Enter')
  await sleep(300)
  const retry = await page.evaluate(() => ({ open: !document.querySelector('.palette').hidden, value: document.querySelector('.palette input').value, rows: document.querySelectorAll('.palette .row').length }))
  check('picking an offered feature searches it, box open', retry.open && retry.value.length > 0 && retry.rows > 0, JSON.stringify(retry))
  await page.keyboard.press('Escape')
  // An empty search lists the map's features and the places you were.
  await focusMap()
  await page.keyboard.press('/')
  await sleep(150)
  const empty = await page.evaluate(() => [...document.querySelectorAll('.palette .group')].map(g => g.textContent))
  check('an empty search lists recent places and features', empty.includes('Features of this map') && empty.includes('Recent places'), JSON.stringify(empty))
  await page.keyboard.press('Escape')

  // Search frames a container it finds without selecting it.
  await page.evaluate(() => window.__spike.select(-1))
  await focusMap()
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await page.keyboard.type('Game server')
  await sleep(150)
  await page.keyboard.press('Enter')
  await landed()
  const found = await page.evaluate(() => ({ selected: window.__spike.renderer.selected, here: window.__spike.renderer.breadcrumb().map(i => window.__spike.tree.els[i].id) }))
  check('search frames a container without selecting it', found.selected === -1 && found.here.includes('backend'), JSON.stringify(found))

  // Right-click is a plain menu: go in, or read code and copy a path.
  const [mx, my] = await page.evaluate(() => { const s = window.__spike, i = s.id('backend.military'), r = s.renderer.screenRectOf(i); return [r[0] + r[2] / 2, r[1] + r[3] / 2] })
  await page.mouse.click(mx, my, { button: 'right' })
  await sleep(150)
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu button span')].map(s => s.textContent))
  await shot('02-menu')
  check('right-click opens a plain menu with Go in', menu.includes('Go in'), JSON.stringify(menu))
  await page.keyboard.press('Escape')

  // Flights are short, and any press ends one where it is.
  const ms = await page.evaluate(() => { const s = window.__spike; s.fit(0); return s.cam.flightMs })
  check('a flight takes at most 700 ms', ms > 0 && ms <= 700, String(ms))
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.military')))
  await sleep(80)
  await page.mouse.down({ button: 'left' }); await page.mouse.up({ button: 'left' })
  check('a click ends a flight', !(await page.evaluate(() => window.__spike.cam.flying)))

  // Reduced motion: no flight at all.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await sleep(100)
  const cut = await page.evaluate(() => { const s = window.__spike; s.fit(s.id('backend')); return s.cam.flying })
  check('reduced motion cuts instead of flying', cut === false)
  await page.emulateMediaFeatures([])

  // Keyboard only: find War, name what it uses, open a cited line, return to War.
  await open('model=knights-of-darkness')
  await focusMap()
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await page.keyboard.type('War')
  await page.keyboard.press('Enter')
  await landed()
  const tabTo = async (test, max = 80) => {
    for (let k = 0; k < max; k++) {
      await page.keyboard.press('Tab')
      if (await page.evaluate(test)) return true
    }
    return false
  }
  const title = await page.evaluate(() => document.title)
  // The outline opens from the bar, by Tab and Enter like any button.
  const reachedOutline = await tabTo(() => document.activeElement?.id === 'outline')
  await page.keyboard.press('Enter')
  const reachedShow = await tabTo(() => document.activeElement?.textContent === 'Show what it uses')
  await page.keyboard.press('Enter')
  await landed()
  const sel = await page.evaluate(() => window.__spike.tree.els[window.__spike.renderer.selected]?.title)
  const reachedCite = await tabTo(() => document.activeElement?.classList.contains('d-cite'))
  const dependency = await page.evaluate(() => document.activeElement.closest('li').querySelector('b').textContent)
  await page.keyboard.press('Enter')
  const reachedLine = await tabTo(() => document.activeElement?.classList.contains('cite'), 10)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 }).catch(() => {})
  const reading = await page.evaluate(() => !document.querySelector('.reader').hidden)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Backspace')
  await sleep(300)
  await landed()
  const backTo = await page.evaluate(() => window.__spike.tree.els[window.__spike.renderer.selected]?.title)
  const kb = { title, reachedOutline, reachedShow, sel, reachedCite, dependency, reachedLine, reading, backTo }
  check('keyboard only: find War, name a dependency, open its citation, return to War', /^War · /.test(title) && reachedOutline && reachedShow && sel === 'War' && reachedCite && !!dependency && reachedLine && reading && backTo === 'War', JSON.stringify(kb))
  await shot('04-keyboard')

  // A lens legend never sits on the details panel.
  await open('model=knights-of-darkness&in=backend&lens=size')
  const legend = await page.evaluate(() => { const l = document.querySelector('.lens-legend').getBoundingClientRect(), d = document.getElementById('details').getBoundingClientRect(); return { shown: l.height > 0, clear: l.bottom <= d.top || l.right <= d.left || l.left >= d.right } })
  check('the lens legend keeps off the details panel', legend.shown && legend.clear, JSON.stringify(legend))

  // Small text reads at AA contrast on the panels.
  const contrast = await page.evaluate(() => {
    const lum = c => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const probe = document.createElement('span')
    document.body.append(probe)
    const out = {}
    // The panels' ground as drawn: --panel over the canvas.
    probe.style.color = 'var(--panel)'
    const p = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number)
    probe.style.color = 'var(--canvas)'
    const c = getComputedStyle(probe).color.match(/\d+/g).map(Number)
    const ground = `rgb(${[0, 1, 2].map(k => p[k] * (p[3] ?? 1) + c[k] * (1 - (p[3] ?? 1))).join(', ')})`
    for (const v of ['--dim', '--faint']) { probe.style.color = `var(${v})`; out[v] = (lum(getComputedStyle(probe).color) + 0.05) / (lum(ground) + 0.05) }
    probe.remove()
    return out
  })
  check('dim text is at least 4.5:1 on the panels', Object.values(contrast).every(r => r >= 4.5), JSON.stringify(contrast))

  // Assistive technology: search is a combobox whose highlighted result is the active option, and
  // putting it away gives focus back to where it was.
  await open('model=knights-of-darkness')
  await focusMap()
  await page.keyboard.press('/')
  await page.keyboard.type('market')
  await sleep(300)
  await page.keyboard.press('ArrowDown')
  const combo = await page.evaluate(() => {
    const i = document.querySelector('.palette input'), on = document.querySelector('.palette .row.on')
    const sub = on?.querySelector('.sub')
    // The path's contrast on the highlight, composited over the palette as drawn.
    const rgba = c => { const m = c.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] ?? 1] }
    const over = (fg, bg) => fg.slice(0, 3).map((v, k) => v * fg[3] + bg[k] * (1 - fg[3]))
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    const box = over(rgba(getComputedStyle(document.querySelector('.palette')).backgroundColor), [13, 33, 48]), row = over(rgba(getComputedStyle(on).backgroundColor), box), text = over(rgba(getComputedStyle(sub).color), row)
    // The highlight itself is marked by an edge, at 3:1 against the row.
    const edge = getComputedStyle(on).boxShadow.match(/rgba?\([^)]*\)/)?.[0]
    return { role: i.getAttribute('role'), expanded: i.getAttribute('aria-expanded'), list: document.getElementById(i.getAttribute('aria-controls'))?.getAttribute('role'), active: i.getAttribute('aria-activedescendant') === on?.id && on?.getAttribute('role') === 'option' && on?.getAttribute('aria-selected') === 'true', second: [...document.querySelectorAll('.palette .row')].indexOf(on) === 1, subRatio: ratio(text, row), edgeRatio: edge ? ratio(rgba(edge), row) : 0 }
  })
  await sleep(500)
  combo.status = await page.evaluate(() => document.querySelector('.palette [role=status]')?.textContent)
  check('search is a combobox over a listbox, its highlight the active option, its count announced', combo.role === 'combobox' && combo.expanded === 'true' && combo.list === 'listbox' && combo.active && combo.second && /\d+ results?/.test(combo.status), JSON.stringify(combo))
  check('the highlighted result path reads at 4.5:1, and the highlight has a 3:1 edge', combo.subRatio >= 4.5 && combo.edgeRatio >= 3, JSON.stringify(combo))
  await page.keyboard.press('Escape')
  check('Esc gives focus back to the map it was opened from', await page.evaluate(() => document.activeElement === document.querySelector('#stage canvas')))
  // Assistive technology activates an option with a click, not a mousedown.
  await page.click('#travel')
  await page.keyboard.type('Market and merchant bots')
  await sleep(300)
  await page.evaluate(() => document.querySelector('.palette .row.on').click())
  await sleep(300)
  const ran = await page.evaluate(() => ({ open: !document.querySelector('.palette').hidden, focus: document.activeElement?.id }))
  check('a click on an option runs it and gives focus back to the Search button', !ran.open && ran.focus === 'travel', JSON.stringify(ran))
  await open('model=knights-of-darkness')

  // One visible focus ring everywhere, and selecting from the outline keeps focus in the panel.
  await outline()
  await page.evaluate(() => document.querySelector('#details .d-outline button').focus())
  await page.keyboard.press('ArrowDown')
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return { cls: document.activeElement.className, style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor } })
  check('an outline row shows a 2 px white focus ring', ring.style === 'solid' && ring.width === '2px' && ring.color === 'rgb(248, 250, 252)', JSON.stringify(ring))
  await page.keyboard.press('Enter')
  await sleep(600)
  const after = await page.evaluate(() => ({ focus: document.activeElement?.tagName, inPanel: document.getElementById('details').contains(document.activeElement), said: document.getElementById('announce').textContent }))
  check('selecting from the outline moves focus to the new heading and announces it', after.focus === 'H2' && after.inPanel && /^Selected .+: uses \d+, used by \d+$/.test(after.said), JSON.stringify(after))
  await page.keyboard.press('Escape')
  await sleep(300)
  const putDown = await page.evaluate(() => ({ inPanel: document.getElementById('details').contains(document.activeElement), on: document.activeElement?.tagName, said: document.getElementById('announce').textContent }))
  check('Esc puts the selection down with focus kept in the panel, and says so', putDown.inPanel && putDown.said === 'Selection cleared', JSON.stringify(putDown))

  // State in words: the open view, and whether a menu is open.
  const state = await page.evaluate(async () => {
    const current = [...document.querySelectorAll('#views a[aria-current="page"], #layout a[aria-current="page"]')].map(a => a.textContent)
    const lens = document.querySelector('.lens-current'), model = document.querySelector('.model-current')
    const before = [lens.getAttribute('aria-expanded'), model.getAttribute('aria-expanded')]
    lens.click(); await new Promise(r => setTimeout(r, 50))
    const lensOpen = lens.getAttribute('aria-expanded')
    document.body.click(); model.click(); await new Promise(r => setTimeout(r, 50))
    const modelOpen = model.getAttribute('aria-expanded')
    document.body.click(); await new Promise(r => setTimeout(r, 50))
    return { current, before, lensOpen, modelOpen, after: [lens.getAttribute('aria-expanded'), model.getAttribute('aria-expanded')] }
  })
  // Menus: the map list opens on the open map, Tab out of either menu closes it, and the card menu gives focus back.
  await page.click('.model-current')
  const onOpen = await page.evaluate(() => document.activeElement?.classList.contains('on'))
  await page.evaluate(() => [...document.querySelectorAll('.model-menu a')].at(-1).focus())
  await page.keyboard.press('Tab')
  const modelClosed = await page.evaluate(() => document.querySelector('.model-menu').hidden)
  await page.click('.lens-current')
  for (let k = 0; k < 8; k++) await page.keyboard.press('Tab')
  const lensClosed = await page.evaluate(() => document.querySelector('.lens-menu').hidden && document.querySelector('.lens-current').getAttribute('aria-expanded') === 'false')
  await focusMap()
  await page.evaluate(() => window.__spike.select(window.__spike.id('backend')))
  await page.keyboard.down('Shift'); await page.keyboard.press('F10'); await page.keyboard.up('Shift')
  await sleep(200)
  const menuOpen = await page.evaluate(() => !document.querySelector('.menu').hidden)
  await page.keyboard.press('Escape')
  const menuBack = await page.evaluate(() => document.activeElement === document.querySelector('#stage canvas'))
  check('the map list opens on the open map and Tab out closes it; Colour by closes on Tab out; the card menu gives focus back', onOpen && modelClosed && lensClosed && menuOpen && menuBack, JSON.stringify({ onOpen, modelClosed, lensClosed, menuOpen, menuBack }))
  check('the open view and layout are aria-current and menus say whether they are open', state.current.join() === 'Architecture,As mapped' && state.before.join() === 'false,false' && state.lensOpen === 'true' && state.modelOpen === 'true' && state.after.join() === 'false,false', JSON.stringify(state))

  // A phone, and 200% zoom (800 CSS px): the bar stays one row, what does not fit behind More, every
  // control reachable; the arrow legend folds into one button; cards and labels start below the bar.
  for (const [width, height] of [[390, 800], [320, 568], [800, 500]]) {
    await page.setViewport({ width, height, isMobile: width < 700, hasTouch: width < 700 })
    await open('model=knights-of-darkness&in=backend')
    const bar = await page.evaluate(() => {
      const top = document.getElementById('top').getBoundingClientRect()
      const off = [...document.querySelectorAll('#top button, #top a')].filter(e => e.getClientRects().length && !e.closest('[hidden]')).map(e => [e.textContent.trim().slice(0, 20), e.getBoundingClientRect()]).filter(([, r]) => r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > top.bottom + 0.5).map(([t]) => t)
      // Each control is in the bar, or behind More.
      const reach = e => !!e && (e.getClientRects().length > 0 || !!e.closest('#more-menu'))
      const want = ['travel', 'help', 'outline', 'models', 'layout'].filter(id => !reach(document.getElementById(id)))
      if (!reach(document.querySelector('#views a'))) want.push('views')
      const lens = reach(document.querySelector('.lens-current'))
      const legend = [...document.querySelectorAll('#arrows > *')].filter(e => e.getClientRects().length).map(e => e.textContent)
      return { off, want, lens, legend, height: top.height, more: [...document.querySelectorAll('#more-menu > *')].map(e => e.id || e.className), welcome: !document.getElementById('welcome').hidden, barBottom: top.bottom, bar: getComputedStyle(document.documentElement).getPropertyValue('--bar') }
    })
    check(`at ${width} px the bar is one row, every control on screen or behind More`, bar.height <= 56 && !bar.off.length && !bar.want.length && bar.lens && Math.abs(parseFloat(bar.bar) - bar.barBottom) < 1.5, JSON.stringify(bar))
    // Sticky titles and off-screen chips start below the bar.
    const safe = await page.evaluate(() => ({ safeTop: window.__spike.safeTop(), bar: document.getElementById('top').getBoundingClientRect().bottom }))
    check(`at ${width} px titles and chips keep below the bar`, safe.safeTop >= safe.bar, JSON.stringify(safe))
    // The lens menu opens on screen, from the bar or from inside More.
    if (await page.evaluate(() => !!document.querySelector('#more-menu .lens-current'))) {
      await page.click('#more-btn')
      check(`at ${width} px More opens its menu, focus inside it`, await page.evaluate(() => !document.getElementById('more-menu').hidden && document.getElementById('more-btn').getAttribute('aria-expanded') === 'true' && document.getElementById('more-menu').contains(document.activeElement)))
    }
    await page.click('.lens-current')
    const lensMenu = await page.evaluate(() => { const r = document.querySelector('.lens-menu').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), r.height > 0] })
    await page.keyboard.press('Escape')
    check(`at ${width} px the Colour by menu opens on screen`, lensMenu[0] >= 0 && lensMenu[1] <= width && lensMenu[2], JSON.stringify(lensMenu))
    await page.keyboard.press('Escape')
    check(`at ${width} px Esc closes the lens menu, then More`, await page.evaluate(() => document.querySelector('.lens-menu').hidden && document.getElementById('more-menu').hidden))
    check(`at ${width} px the arrow legend is one button until opened`, bar.legend.length === 1 && bar.legend[0] === 'Arrows', JSON.stringify(bar))
    await page.click('#arrows .a-toggle')
    const opened = await page.evaluate(() => ({ items: [...document.querySelectorAll('#arrows > *')].filter(e => e.getClientRects().length).length, expanded: document.querySelector('#arrows .a-toggle').getAttribute('aria-expanded') }))
    check(`at ${width} px the arrow legend opens on its button`, opened.items > 2 && opened.expanded === 'true', JSON.stringify(opened))

    // Help keeps all its columns on screen: one column, scrolling, nothing cut on either side.
    await barClick('#help')
    await sleep(200)
    const help = await page.evaluate(() => [...document.querySelectorAll('.help-col')].map(c => { const r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)] }))
    check(`at ${width} px Help keeps every column on screen`, help.length >= 3 && help.every(([l, r]) => l >= 0 && r <= width), JSON.stringify(help))
    const helpTop = await page.evaluate(() => Math.round(document.querySelector('.help-overlay h2').getBoundingClientRect().top))
    check(`at ${width} px Help opens at its top`, helpTop >= 0, String(helpTop))
    await page.keyboard.press('Escape')

    // Search keeps a file's path readable, so two files of one name stay apart.
    await focusMap()
    await page.keyboard.press('/')
    await page.keyboard.type('MarketTransaction')
    await sleep(400)
    const paths = await page.evaluate(() => [...document.querySelectorAll('.palette .row .sub')].map(s => Math.round(s.getBoundingClientRect().width)))
    check(`at ${width} px search rows show each path`, paths.length > 1 && paths.every(w => w > 100), JSON.stringify(paths))
    await page.keyboard.press('Escape')

    // The reader names the file and line on a row of its own, clear of Copy.
    await open('model=knights-of-darkness&file=backend/src/main/java/com/knightsofdarkness/web/market/MarketController.java&line=67')
    await page.waitForFunction(() => !document.querySelector('.reader')?.hidden, { timeout: 15000 }).catch(() => {})
    const reader = await page.evaluate(() => {
      const r = s => { const e = document.querySelector(s); const b = e?.getBoundingClientRect(); return b ? [b.left, b.top, b.right, b.bottom] : null }
      const where = r('.reader-where'), title = r('.reader-title'), acts = r('.reader-actions')
      const overlap = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
      return { where: where && where[2] - where[0], titleOverActions: overlap(title, acts), whereOverActions: overlap(where, acts), right: acts && acts[2] }
    })
    check(`at ${width} px the reader names file and line clear of its buttons`, reader.where > 100 && !reader.titleOverActions && !reader.whereOverActions && reader.right <= width, JSON.stringify(reader))

    // A first visit: Got it is the topmost thing at its centre, not the outline bar.
    await page.evaluate(() => localStorage.removeItem('zoom.introSeen'))
    await page.goto(`${base}?model=knights-of-darkness`, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready && !document.getElementById('welcome').hidden, { timeout: 60000 })
    const ok = await page.evaluate(() => { const b = document.querySelector('#welcome .ok').getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2; return { top: document.elementFromPoint(x, y)?.className, y: Math.round(y), legend: document.getElementById('arrows').getClientRects().length } })
    check(`at ${width} px the welcome's Got it can be pressed, and the legend waits`, ok.top === 'ok' && ok.legend === 0, JSON.stringify(ok))
    await page.click('#welcome .ok')
    check(`at ${width} px Got it puts the welcome away`, await page.evaluate(() => document.getElementById('welcome').hidden))
  }
  await page.setViewport({ width: 1600, height: 1000 })

  // A plain first visit: the welcome waits while nothing is done, and steps aside for good on the
  // reader's first purposeful move (a key, Changes, Problems, a search, a deep wheel), on a desktop,
  // a phone and at 200%. A reload of that tab does not bring it back.
  const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true }, '200%': { width: 720, height: 450, deviceScaleFactor: 2 } }
  const firstVisit = async (vp, move) => {
    const ctx = await browser.createBrowserContext(), p = await ctx.newPage()
    p.on('pageerror', e => errors.push(String(e)))
    await p.setViewport(vp)
    await p.goto(`${base}?model=zoom-in-architecture&layout=coupling`, { waitUntil: 'load' })
    await p.waitForFunction(() => window.__spike?.ready && !document.getElementById('welcome').hidden, { timeout: 60000 })
    await p.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 })
    await sleep(800)
    const up = () => p.evaluate(() => !document.getElementById('welcome').hidden)
    const idle = await up()
    await move(p)
    await sleep(900)
    return { p, ctx, idle, after: await up() }
  }
  /** A point on the map itself inside card id (the whole map for null), clear of the welcome and the panels. */
  const mapPoint = (p, id) => p.evaluate(id => {
    const s = window.__spike, r = id ? s.renderer.screenRectOf(s.id(id)) : [0, 0, innerWidth, innerHeight], canvas = document.querySelector('#stage canvas')
    for (let fy = 0.5; fy < 1; fy += 0.1) for (const fx of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const x = r[0] + r[2] * fx, y = r[1] + r[3] * fy
      if (document.elementFromPoint(x, y) === canvas) return [x, y]
    }
    return null
  }, id)
  for (const [label, vp] of Object.entries(sizes)) {
    const { p, ctx, idle, after } = await firstVisit(vp, async p => {
      await p.evaluate(() => document.querySelector('#stage canvas').focus())
      await p.keyboard.press('.')
    })
    check(`at ${label} a first visit keeps its welcome while untouched, and . puts it away`, idle && !after, JSON.stringify({ idle, after }))
    // Why #1? and its comparison open with nothing over them.
    const why = await p.evaluate(() => { const w = [...document.querySelectorAll('#details summary')].find(e => /Why #/.test(e.textContent)); w?.click(); return !!w })
    await sleep(600)
    check(`at ${label} Why #1? opens with no welcome over it`, why && await p.evaluate(() => document.getElementById('welcome').hidden))
    await p.reload({ waitUntil: 'load' })
    await p.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await sleep(1500)
    check(`at ${label} the welcome stays away for the rest of the visit, unmarked as seen`, await p.evaluate(() => document.getElementById('welcome').hidden && localStorage.getItem('zoom.introSeen') === null))
    await ctx.close()
  }
  const moves = [
    ['phone', 'the Changes button', p => p.evaluate(() => document.getElementById('changes').click())],
    ['200%', 'the Problems button', p => p.evaluate(() => document.getElementById('problems').click())],
    ['desktop', 'a search picked', async p => {
      await p.evaluate(() => document.querySelector('#stage canvas').focus())
      await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control')
      await p.keyboard.type('investigations')
      await sleep(300)
      await p.keyboard.press('Enter')
    }],
    ['desktop', 'a wheel deep into a card', async p => {
      const at = await mapPoint(p, 'viewer')
      for (let k = 0; k < 14; k++) { await p.mouse.move(at[0], at[1]); await p.mouse.wheel({ deltaY: -240 }); await sleep(60) }
    }],
    ['desktop', 'a shallow wheel and a pan (not a move)', async p => {
      const [x, y] = await mapPoint(p, null)
      await p.mouse.move(x, y); await p.mouse.wheel({ deltaY: -100 }); await sleep(100)
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x - 60, y - 30, { steps: 5 }); await p.mouse.up()
    }],
  ]
  for (const [label, what, move] of moves) {
    const { ctx, idle, after } = await firstVisit(sizes[label], move)
    const stays = /not a move/.test(what)
    check(`at ${label} the welcome ${stays ? 'stays through' : 'steps aside on'} ${what}`, idle && after === stays, JSON.stringify({ idle, after }))
    await ctx.close()
  }

  // Layout: a container of parts fills its body with them, however few they are. Files keep to a
  // 2 × 2 grid's card size, so a one-file app opens with its siblings (publish-test checks that).
  await open('model=knights-of-darkness')
  const fill = await page.evaluate(() => {
    const { tree: t, world } = window.__spike, r = world.rect, out = []
    for (let i = 1; i < t.size; i++) {
      const c = t.children[i]
      if (!c.length) continue
      const w = r[i * 4 + 2], h = r[i * 4 + 3], bw = w - 2 * 0.045 * w, bh = h - 0.14 * h - 1.5 * 0.045 * w
      const x0 = Math.min(...c.map(k => r[k * 4])), x1 = Math.max(...c.map(k => r[k * 4] + r[k * 4 + 2]))
      const y0 = Math.min(...c.map(k => r[k * 4 + 1])), y1 = Math.max(...c.map(k => r[k * 4 + 1] + r[k * 4 + 3]))
      out.push({ title: t.els[i].title, n: c.length, parts: c.every(k => t.children[k].length), cover: Math.round((100 * (x1 - x0) * (y1 - y0)) / (bw * bh)) })
    }
    // A lone part keeps to a 2 × 2 grid's card, as a lone file does: levels of two or more fill.
    const parts = out.filter(o => o.parts && o.n >= 2).sort((a, b) => a.cover - b.cover)
    return { least: parts[0], many: parts.filter(o => o.n >= 3), few: parts.filter(o => o.n === 2) }
  })
  // On main they covered 19-74%.
  check('a container of parts is filled by them: none under 55%, those of three or more over 80%', fill.least.cover >= 55 && fill.many.length > 0 && fill.many.every(f => f.cover >= 80), JSON.stringify(fill))
  check('a container of two parts is filled, not a small cluster', fill.few.length > 0 && fill.few.every(f => f.cover >= 55), JSON.stringify(fill.few))

  // The whole map is laid out for the stage's shape: it fills the stage on one side, at 1920 wide
  // and on a phone held sideways, and the cards inside Game server carry readable titles at 1920.
  for (const [width, height, mobile] of [[1920, 1080, false], [844, 390, true]]) {
    await page.setViewport({ width, height, isMobile: mobile, hasTouch: mobile })
    await open('model=knights-of-darkness')
    await landed()
    await sleep(600)
    const whole = await page.evaluate(() => {
      const s = window.__spike, r = s.world.rect, z = s.cam.z, stage = document.getElementById('stage').getBoundingClientRect()
      const top = document.getElementById('top').getBoundingClientRect().bottom + 8, bottom = stage.bottom - (innerWidth < 1100 ? 58 : 28)
      // The titles as drawn: each card of the server's, on one line or two, its size on screen.
      const titles = s.tree.children[s.id('backend')].map(k => { const v = s.renderer.views[k], t = v?.title2?.visible ? v.title2 : v?.title; return t?.visible ? +(t.scale.y * 32).toFixed(1) : 0 })
      return { across: +((r[2] * z) / stage.width).toFixed(2), down: +((r[3] * z) / (bottom - top)).toFixed(2), titles }
    })
    // The whole map opens at about four fifths of the stage on one side (a phone on its side, its width), with room round it.
    // (How much room is left round the cards is chrome-test's check: this rect is the layout's, margins and all.)
    const fills = mobile ? whole.across >= 0.75 : Math.max(whole.across, whole.down) >= 0.75
    check(`at ${width}×${height} the whole map fills the stage${mobile ? "'s width" : ' on one side'}`, fills, JSON.stringify(whole))
    if (width === 1920) check('at 1920 every card inside the server is titled at 10 px or more', whole.titles.every(px => px >= 10), JSON.stringify(whole))
  }

  // A request's path: a step's long name takes two lines, its code starting below them; the types
  // it names stand on a shorter row, with their own glyph.
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness&view=requests')
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.kingdom.e1')))
  await landed()
  await sleep(600)
  const path = await page.evaluate(() => {
    const s = window.__spike, t = s.tree, r = s.world.rect, z = s.cam.z, rd = s.renderer
    const kids = t.children[s.id('backend.kingdom.e1')]
    const steps = kids.filter(k => t.els[k].metadata?.role === 'step' && /Repository$/.test(t.els[k].title) && t.els[k].title.length <= 28).map(k => {
      const v = rd.views[k], two = !!v?.title2?.visible, label = two ? v.title2 : v?.title
      const slot = rd.codeSlots.find(c => c.i === k)
      return { title: t.els[k].title, two, cut: !two && /…$/.test(v?.title?.text ?? ''), under: !!slot && label.y + label.height <= slot.y + 1 }
    })
    const h = k => r[k * 4 + 3] * z
    const types = kids.filter(k => t.els[k].metadata?.role === 'type')
    const step = kids.find(k => t.els[k].metadata?.role === 'step')
    return { steps, typeH: types.map(h).map(Math.round), stepH: Math.round(h(step)), glyphs: types.map(k => rd.glyphs[k]) }
  })
  check('a step\'s long name is whole on two lines, its code below them', path.steps.length >= 3 && path.steps.every(p => p.two && !p.cut && p.under), JSON.stringify(path.steps))
  check('the types a request names stand on a shorter row, with their own glyph', path.typeH.length > 0 && path.typeH.every(x => x < path.stepH * 0.75) && path.glyphs.every(g => g === 'type'), JSON.stringify(path))

  // A phone: every control in the bar and the crumbs is a finger tall, the reader's head is one row
  // at 320 px, and a container held wider than the screen keeps its kind on it.
  for (const [width, height] of [[390, 844], [375, 667], [320, 568]]) {
    await page.setViewport({ width, height, isMobile: true, hasTouch: true })
    await open('model=knights-of-darkness&in=backend.kingdom')
    await landed()
    await sleep(500)
    const touch = await page.evaluate(() => [...document.querySelectorAll('#top button, #top a, #crumbs button')].filter(e => e.getClientRects().length && !e.closest('[hidden]') && !e.closest('.model-menu') && !e.closest('.layout-menu')).map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) } }).filter(x => x.h < 44 || x.w < 44))
    check(`at ${width} px every bar and crumb control is at least 44 × 44 px`, touch.length === 0, JSON.stringify(touch))
    // The place a link opened at keeps its title in view once the bar has settled (the crumbs make it taller).
    const held = await page.evaluate(() => { const s = window.__spike, v = s.renderer.views[s.id('backend.kingdom')]; return { title: !!v?.title?.visible, meta: v?.meta?.visible ? { text: v.meta.text, right: Math.round(v.meta.x + v.meta.width), w: s.cam.w } : null } })
    check(`at ${width}×${height} the place a link opened at shows its title`, held.title, JSON.stringify(held))
    check(`at ${width} px the held container's kind is shown, on the screen`, !!held.meta && /^COMPONENT/.test(held.meta.text) && held.meta.right <= held.meta.w, JSON.stringify(held))
    await open('model=knights-of-darkness&file=backend/src/main/java/com/knightsofdarkness/web/market/MarketController.java&line=67')
    await page.waitForFunction(() => !document.querySelector('.reader')?.hidden, { timeout: 15000 })
    const head = await page.evaluate(() => {
      const h = document.querySelector('.reader-head').getBoundingClientRect(), r = s => document.querySelector(s).getBoundingClientRect()
      // Where the line number is drawn: inside the row's box, not cut off, whatever the path is.
      const where = document.querySelector('.reader-where'), digits = where.querySelector('.rw-line').getBoundingClientRect(), box = where.getBoundingClientRect()
      return { h: Math.round(h.height), back: Math.round(r('.reader-back').height), copy: Math.round(r('.reader-copy').height), close: Math.round(r('.reader-close').height), where: where.textContent, lineShown: digits.left >= box.left - 0.5 && digits.right <= box.right + 0.5, fileWhole: where.querySelector('.rw-file').scrollWidth <= where.querySelector('.rw-file').clientWidth + 1 }
    })
    if (width === 320) check('at 320 px the reader\'s head is one row of 44 px controls, its file name whole and line number in view', head.h <= 56 && head.back >= 44 && head.copy >= 44 && head.close >= 44 && /MarketController\.java:\d+$/.test(head.where) && head.lineShown && head.fileWhole, JSON.stringify(head))
  }

  // A one-word crumb is a finger wide too (Excalidraw's "AI").
  await page.setViewport({ width: 320, height: 568, isMobile: true, hasTouch: true })
  await open('model=excalidraw&in=app.ai')
  await landed()
  const shortCrumb = await page.evaluate(() => [...document.querySelectorAll('#crumbs > button')].map(b => ({ t: b.textContent, w: Math.round(b.getBoundingClientRect().width) })))
  check('at 320 px a one-word crumb is 44 px wide', shortCrumb.some(c => c.t === 'AI' && c.w >= 44) && shortCrumb.every(c => c.w >= 44 || !c.w), JSON.stringify(shortCrumb))

  // Under a lens, an edge chip keeps off a container's value as it does off a card's text.
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness&in=backend')
  await landed()
  await page.evaluate(() => window.__spike.setLens('size'))
  await sleep(800)
  const chipOnValue = await page.evaluate(() => { const rd = window.__spike.renderer; return rd.chipRects.filter(([x, y, w, h]) => rd.badges.some(([bx, by, bw, bh]) => x < bx + bw && bx < x + w && y < by + bh && by < y + h)).length })
  check('an edge chip never sits on a lens value', chipOnValue === 0, String(chipOnValue))
  await page.evaluate(() => window.__spike.setLens('structure'))

  // Arrows: the landscape's few arrows never run on top of each other; a selection keeps each
  // arrow's kind (a runtime call's violet rim under its direction's colour); cards inside an open
  // container keep a visible edge.
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness')
  await landed()
  const lanes = await page.evaluate(() => {
    const L = window.__spike.world.local.get(0), segs = []
    for (const r of L.routes) for (let k = 0; k + 1 < r.pts.length / 2; k++) {
      const [x0, y0, x1, y1] = r.pts.slice(k * 2, k * 2 + 4), v = Math.abs(x0 - x1) < 0.5
      if (v || Math.abs(y0 - y1) < 0.5) segs.push({ r: r.s + '>' + r.t, v, at: v ? x0 : y0, a: Math.min(v ? y0 : x0, v ? y1 : x1), b: Math.max(v ? y0 : x0, v ? y1 : x1) })
    }
    return segs.flatMap((p, i) => segs.slice(i + 1).filter(q => q.r !== p.r && q.v === p.v && Math.abs(q.at - p.at) < 0.5 && q.a < p.b - 0.5 && p.a < q.b - 0.5).map(q => [p.r, q.r]))
  })
  check('the landscape\'s arrows each keep a lane of their own', lanes.length === 0, JSON.stringify(lanes))
  await page.evaluate(() => window.__spike.select(window.__spike.id('backend')))
  await sleep(500)
  const rims = await page.evaluate(() => {
    // The focus's strokes, read off the graphics: a violet stroke under the coloured ones.
    const g = window.__spike.renderer.hotEdgeG, colors = (g.context?.instructions ?? []).filter(i => i.action === 'stroke').map(i => i.data.style.color)
    return { violet: colors.filter(c => c === 0xc4b5fd).length, all: colors.length }
  })
  check('a selection keeps a runtime call\'s kind: a violet rim under its colour', rims.violet > 0, JSON.stringify(rims))

  // The Coupling layout's link carries what you just picked, and the code you are reading; the tab
  // names the map and how it is shown, in every view, by the map's own name.
  await open('model=knights-of-darkness')
  await page.evaluate(() => window.__spike.select(window.__spike.id('backend')))
  await page.click('.layout-current')
  const picked = await page.evaluate(() => [...document.querySelectorAll('.layout-menu a')].find(a => a.textContent === 'By coupling').href)
  check('the By coupling link carries a selection made a moment ago', picked.includes('layout=coupling') && picked.includes('at=backend'), picked)
  await open('model=knights-of-darkness&file=backend/src/main/java/com/knightsofdarkness/web/market/MarketController.java&line=67')
  await page.waitForFunction(() => !document.querySelector('.reader')?.hidden, { timeout: 15000 })
  await page.click('.layout-current')
  const readingLink = await page.evaluate(() => [...document.querySelectorAll('.layout-menu a')].find(a => a.textContent === 'By coupling').href)
  check('the By coupling link keeps the file being read and its line', /file=[^&]*MarketController\.java/.test(readingLink) && /line=\d+/.test(readingLink), readingLink)
  // Its top too (line 1); and once the reader is closed, the link no longer reopens it.
  await open('model=knights-of-darkness&file=backend/src/main/java/com/knightsofdarkness/web/market/MarketController.java&line=1')
  await page.waitForFunction(() => !document.querySelector('.reader')?.hidden, { timeout: 15000 })
  await page.click('.layout-current')
  const topLink = await page.evaluate(() => [...document.querySelectorAll('.layout-menu a')].find(a => a.textContent === 'By coupling').href)
  await page.keyboard.press('Escape')
  const stillOpen = await page.evaluate(() => !document.querySelector('.reader').hidden)
  await page.evaluate(() => document.querySelector('.reader-close').click())
  await page.click('.layout-current')
  const closedLink = await page.evaluate(() => [...document.querySelectorAll('.layout-menu a')].find(a => a.textContent === 'By coupling').href)
  check('Esc closes the Layout menu only; the link keeps a file read at its first line, and drops one just closed', stillOpen && /line=1(&|$)/.test(topLink) && !/file=/.test(closedLink), JSON.stringify({ stillOpen, topLink, closedLink }))
  const tabs = []
  for (const q of ['model=knights-of-darkness', 'model=knights-of-darkness&layout=coupling', 'model=knights-of-darkness&view=requests']) {
    await open(q)
    await outline()
    await sleep(400)
    tabs.push(await page.evaluate(() => ({ tab: document.title, heading: document.querySelector('#details h2')?.textContent })))
  }
  check('the tab names the map by its own name and how it is shown', tabs[0].tab === 'Knights of Darkness: Architecture' && tabs[1].tab === 'Knights of Darkness: Architecture, laid out by coupling' && tabs[2].tab === 'Knights of Darkness: Requests' && tabs.every(t => t.heading === 'Knights of Darkness'), JSON.stringify(tabs))

  // The visual system: one meaning per accent (amber only for what goes out), text no smaller than
  // 11 px in the panel, the column running to the foot while the minimap is away, and a lens legend
  // that does not put the map's numbers on a per-level scale.
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness&at=backend')
  await sleep(400)
  const look = await page.evaluate(() => {
    const c = s => { const e = document.querySelector(s); return e ? getComputedStyle(e).color : null }, bg = s => { const e = document.querySelector(s); return e ? getComputedStyle(e).backgroundColor : null }
    const sizes = [...document.querySelectorAll('#details *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length).map(e => parseFloat(getComputedStyle(e).fontSize))
    return { out: c('#details .d-rels.out h3'), kind: bg('#details .d-kind'), primary: bg('#details .d-actions button.primary'), smallest: Math.min(...sizes) }
  })
  const amber = 'rgb(251, 191, 36)'
  check('amber marks what goes out, not the kind badge or the action to take', look.out === amber && look.kind !== amber && look.primary !== amber, JSON.stringify(look))
  check('no text in the panel is under 11 px', look.smallest >= 11, JSON.stringify(look))
  await open('model=knights-of-darkness')
  await outline()
  await sleep(800)
  const column = await page.evaluate(() => ({ bottom: Math.round(innerHeight - document.getElementById('details').getBoundingClientRect().bottom), whole: document.getElementById('minimap').classList.contains('whole') }))
  check('with the minimap away, the details column runs to the foot', column.whole && column.bottom <= 14, JSON.stringify(column))
  await page.evaluate(() => window.__spike.setLens('size'))
  await sleep(300)
  const lensKey = await page.evaluate(() => ({ lo: document.querySelector('.lens-lo')?.textContent, hi: document.querySelector('.lens-hi')?.textContent, range: document.querySelector('.lens-range')?.textContent }))
  check('the lens legend runs from 0 to a level\'s most, the map\'s range apart', lensKey.lo === '0' && lensKey.hi === 'most at its level' && /across the map \d/.test(lensKey.range), JSON.stringify(lensKey))
  await page.evaluate(() => window.__spike.setLens('structure'))

  // The reader's rail is one keyboard stop whose arrows walk the ticks in line order.
  // A file with many cited lines close together (61 ticks), at 200% zoom: the ticks overlap.
  await page.setViewport({ width: 800, height: 500, deviceScaleFactor: 2 })
  await open('model=knights-of-darkness&file=browser/src/api/endpoints.ts&line=39')
  await page.waitForFunction(() => !document.querySelector('.reader')?.hidden, { timeout: 15000 })
  const rail = await page.evaluate(() => {
    const ticks = [...document.querySelectorAll('.reader-rail button')]
    ticks[0]?.focus()
    return { n: ticks.length, stops: ticks.filter(t => t.tabIndex === 0).length, lines: ticks.map(t => Number(t.title.match(/\d+/)[0])), hidden: document.querySelector('.reader-rail').getAttribute('aria-hidden') }
  })
  await page.keyboard.press('ArrowDown')
  const second = await page.evaluate(() => [...document.querySelectorAll('.reader-rail button')].indexOf(document.activeElement))
  check('the rail is one Tab stop, its ticks in line order, the arrows walking them', rail.n > 1 && rail.stops === 1 && rail.hidden === null && rail.lines.every((l, k) => k === 0 || l > rail.lines[k - 1]) && second === 1, JSON.stringify({ ...rail, second }))
  // A press at any tick's centre goes to that tick's line and focuses that tick, however close its
  // neighbours stand; the rail stays one Tab stop after it.
  const ticks = await page.evaluate(() => [...document.querySelectorAll('.reader-rail button')].map(t => { const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, line: Number(t.dataset.line) } }))
  const misses = []
  for (const t of ticks) {
    await page.mouse.click(t.x, t.y)
    const got = await page.evaluate(() => Number(document.activeElement?.dataset?.line))
    if (got !== t.line) misses.push([t.line, got])
  }
  await sleep(500)
  const lastLine = await page.evaluate(() => Number(new URLSearchParams(location.search).get('line')))
  await page.keyboard.press('ArrowUp')
  const stops = await page.evaluate(() => [...document.querySelectorAll('.reader-rail button')].filter(t => t.tabIndex === 0).length)
  check('a press on any tick goes to its line and focuses it, and the rail stays one Tab stop', ticks.length > 1 && misses.length === 0 && lastLine === ticks.at(-1).line && stops === 1, JSON.stringify({ n: ticks.length, misses, lastLine, want: ticks.at(-1).line, stops }))
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 })

  // A resize keeps the reader's place: a pan, a zoom and an arrow being inspected all survive it.
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness')
  await landed()
  await page.mouse.move(800, 700)
  await page.mouse.down()
  await page.mouse.move(660, 700, { steps: 8 })
  await page.mouse.up()
  await sleep(400)
  const panned = await camera()
  await page.setViewport({ width: 1601, height: 1000 })
  await sleep(900)
  const afterNudge = await camera()
  // The stage's centre moves a few px with the column's width; a pan undone would jump back ~140 px.
  check('a one-pixel resize keeps a pan', Math.abs(afterNudge[0] - panned[0]) * panned[2] < 10 && Math.abs(afterNudge[2] / panned[2] - 1) < 1e-3, JSON.stringify({ panned, afterNudge }))
  await page.evaluate(() => { const s = window.__spike; s.cam.set(s.cam.x, s.cam.y, s.cam.z * 3.5) })
  await sleep(300)
  const zoomed = await camera()
  await page.setViewport({ width: 1240, height: 1000 })
  await sleep(1500)
  const afterShape = await camera()
  check('a resize that lays the map out again keeps a zoom the reader chose', afterShape[2] > zoomed[2] * 0.5, JSON.stringify({ zoomed, afterShape }))
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness&at=backend')
  await page.evaluate(() => document.querySelector('#details .d-rels.out .d-inspect').click())
  await sleep(400)
  await page.setViewport({ width: 1240, height: 1000 })
  await sleep(1500)
  const kept = await page.evaluate(() => ({ kind: document.querySelector('#details .d-kind')?.textContent, title: document.querySelector('#details h2')?.textContent }))
  check('a resize keeps an arrow being inspected open', kept.kind === 'Arrow' && kept.title === 'Game server → Game database', JSON.stringify(kept))
  await page.setViewport({ width: 1600, height: 1000 })

  // The visual language: shape says what a card is. On acme's landscape people are round tokens,
  // systems outside are open boundaries, and the closed enterprise shows its parts as regions, not a list.
  await open('model=acme')
  await landed()
  await sleep(500)
  const shapes = await page.evaluate(() => {
    const s = window.__spike, t = s.tree, rd = s.renderer, top = t.children[0]
    const by = kind => top.filter(i => t.els[i].kind === kind)
    const ent = by('enterprise')[0]
    return {
      tokens: by('actor').map(i => !!rd.views[i]?.disc?.visible),
      openBoundaries: by('external').map(i => rd.forms[i] === 'external' && !rd.views[i]?.border?.visible),
      regions: t.children[ent].filter(c => rd.views[c]?.mini?.visible || rd.views[c]?.miniShape?.visible).length,
      parts: t.children[ent].length,
      titles: top.map(i => rd.views[i]?.title?.visible ? +(rd.views[i].title.scale.y * 32).toFixed(1) : 0),
    }
  })
  check('people are round tokens and systems outside open boundaries', shapes.tokens.length === 3 && shapes.tokens.every(Boolean) && shapes.openBoundaries.length === 4 && shapes.openBoundaries.every(Boolean), JSON.stringify(shapes))
  check('a closed container shows its parts as regions where they stand', shapes.regions >= shapes.parts - 1 && shapes.parts === 8, JSON.stringify(shapes))
  check('titles stop growing at their level: none past 21 px on the landscape, none under 11', shapes.titles.every(px => px >= 11 && px <= 21), JSON.stringify(shapes.titles))
  // Inside, the place you are in is a thin boundary with its name in a tab, never a band; the
  // container around it is framed inside the screen with its name in view, and a store is a drum.
  await open('model=acme&in=acme.ordering')
  await landed()
  await sleep(500)
  const inside = await page.evaluate(() => {
    const s = window.__spike, rd = s.renderer, v = rd.views[s.id('acme.ordering')], outer = rd.views[s.id('acme')]
    return {
      band: !!v.header?.visible, place: +(v.title.scale.y * 32).toFixed(1), placeShown: v.title.visible,
      outerShown: !!outer.title?.visible, outerY: Math.round(outer.title?.y ?? -1), safeTop: s.safeTop(), w: s.cam.w, outerRight: Math.round((outer.title?.x ?? 0) + (outer.title?.width ?? 0)),
      stores: ['acme.ordering.orderDb', 'acme.ordering.cartCache'].map(id => rd.forms[s.id(id)] === 'store' && !rd.views[s.id(id)]?.fill?.visible),
    }
  })
  check('the place you are in has a tab, not a band, its name at the place size', !inside.band && inside.placeShown && inside.place >= 24 && inside.place <= 28, JSON.stringify(inside))
  check('the container around the place is framed in view, its name held on the screen', inside.outerShown && inside.outerY >= inside.safeTop - 12 && inside.outerRight <= inside.w, JSON.stringify(inside))
  check('a store is drawn as a drum of layers, not a card', inside.stores.every(Boolean), JSON.stringify(inside))

  // ] steps from the selection to what it uses under the same framing contract as a folded wire:
  // both cards drawn as themselves and named, and the route between them, every bend and the middle
  // of every stretch, in the free frame, clear of the inspector and the minimap (Boutique: Checkout → Cart API).
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
    await page.setViewport(vp)
    await open('model=boutique')
    await landed()
    await page.keyboard.press('/')
    await sleep(300)
    await page.keyboard.type('checkout')
    await sleep(500)
    await page.keyboard.press('Enter')
    await landed()
    await page.keyboard.press(']')
    await sleep(400); await landed(); await sleep(300)
    const pair = await page.evaluate(() => {
      const s = window.__spike, rd = s.renderer, a = rd.selected, b = rd.target, frames = s.freeFrames()
      if (a <= 0 || b <= 0) return { a, b }
      const share = r => Math.max(...frames.map(f => { const iw = Math.max(0, Math.min(r[0] + r[2], f[2]) - Math.max(r[0], f[0])), ih = Math.max(0, Math.min(r[1] + r[3], f[3]) - Math.max(r[1], f[1])); return r[2] > 0 && r[3] > 0 ? (iw * ih) / (r[2] * r[3]) : 0 }))
      const named = i => !!(rd.views[i]?.title?.visible || rd.views[i]?.title2?.visible || rd.tags?.some(t => t.text.visible && t.text.text === s.tree.els[i].title))
      const ends = [a, b].map(i => ({ id: s.tree.els[i].id, itself: rd.rep(i) === i, named: named(i), share: +share(rd.screenRectOf(i)).toFixed(2) }))
      const route = rd.router.route(a, b) ?? []
      const into = (x, y) => frames.some(f => x >= f[0] && x <= f[2] && y >= f[1] && y <= f[3])
      const out = []
      for (let j = 2; j + 3 < route.length; j += 2) { const [x, y] = s.cam.toScreen(route[j], route[j + 1]); if (!into(x, y)) out.push(['bend', Math.round(x), Math.round(y)]) }
      for (let j = 0; j + 3 < route.length; j += 2) { const [x, y] = s.cam.toScreen((route[j] + route[j + 2]) / 2, (route[j + 1] + route[j + 3]) / 2); if (!into(x, y)) out.push(['middle', Math.round(x), Math.round(y)]) }
      return { ends, bends: route.length / 2, out, intent: s.intent.kind }
    })
    await shot(`step-uses-${label.replace('%', '')}`)
    check(`at ${label}, ] from Checkout shows it and what it uses, named, with the route between, clear of the panels`, !!pair.ends && pair.ends[0].id === 'boutique.frontend.checkout' && pair.ends.every(e => e.itself && e.named && e.share >= 0.9) && pair.bends >= 2 && !pair.out.length && pair.intent === 'cards', JSON.stringify(pair))
  }

  // A relation framed whole across the whole of a large map (Synthetic 10k: Search Module → Consent
  // Mapper) is past legibility: its two cards are specks. Both names are pinned at a readable size
  // inside the free frame, the route is drawn above every other, every bend of it in the free frame,
  // and the rest recedes. Enter goes to Consent Mapper; Back returns to the place and camera ] left.
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
    await page.setViewport(vp)
    await page.goto(`${base}?model=synthetic&n=10000`, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 120000 })
    await landed()
    await page.keyboard.press('/'); await sleep(300)
    await page.keyboard.type('Search Module'); await sleep(600)
    await page.keyboard.press('Enter'); await sleep(600); await landed(); await sleep(500)
    const start = await page.evaluate(() => ({ cam: [window.__spike.cam.x, window.__spike.cam.y, window.__spike.cam.z], url: location.search, sel: window.__spike.tree.els[window.__spike.renderer.selected]?.title }))
    await page.keyboard.press(']')
    await sleep(500); await landed(); await sleep(1200)
    const far = await page.evaluate(() => {
      const s = window.__spike, rd = s.renderer, sub = rd.subject, frames = s.freeFrames()
      if (!sub) return { sub: null }
      const into = (x, y) => frames.some(f => x >= f[0] && x <= f[2] && y >= f[1] && y <= f[3])
      const boxIn = p => frames.some(f => p.x >= f[0] && p.y >= f[1] && p.x + p.w <= f[2] && p.y + p.h <= f[3])
      const tags = rd.tags.filter(t => t.text.visible).map(t => ({ text: t.text.text, px: +(t.text.scale.y * 32).toFixed(1) }))
      const out = []
      for (let j = 0; j + 1 < sub.route.length; j += 2) if (!into(sub.route[j], sub.route[j + 1])) out.push([Math.round(sub.route[j]), Math.round(sub.route[j + 1])])
      const layer = o => rd.stage.children.indexOf(o)
      return {
        ends: sub.ends.map(i => s.tree.els[i].title), past: sub.past, target: s.tree.els[rd.target]?.title,
        pins: sub.pins.map(p => ({ name: p.name, px: p.px, inFrame: boxIn(p), edge: p.edge })), tags,
        bends: sub.route.length / 2, out, above: layer(rd.subjectG) > Math.max(layer(rd.edgeG), layer(rd.hotEdgeG)), recede: rd.edgeG.alpha,
      }
    })
    await shot(`step-far-${label.replace('%', '')}`)
    check(`at ${label}, ] from Search Module on Synthetic 10k names both ends at a readable size inside the free frame`, far.past && far.target === 'Consent Mapper' && far.pins?.length === 2 && far.pins.every(p => p.px >= 12 && p.inFrame) && ['Search Module', 'Consent Mapper'].every(n => far.tags.some(t => t.text === n && t.px >= 12)), JSON.stringify(far))
    check(`at ${label}, the far relation's route is drawn above every other, every bend in the free frame, the rest receded`, far.bends >= 3 && !far.out.length && far.above && far.recede < 1, JSON.stringify(far))
    await page.keyboard.press('Enter'); await sleep(500); await landed(); await sleep(600)
    const there = await page.evaluate(() => ({ sel: window.__spike.tree.els[window.__spike.renderer.selected]?.title, sub: window.__spike.renderer.subject }))
    await page.keyboard.press('Backspace'); await sleep(500); await landed(); await sleep(600)
    const back = await page.evaluate(() => ({ cam: [window.__spike.cam.x, window.__spike.cam.y, window.__spike.cam.z], url: location.search, sel: window.__spike.tree.els[window.__spike.renderer.selected]?.title }))
    await shot(`step-far-back-${label.replace('%', '')}`)
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * a[2] < 2 && Math.abs(a[2] / b[2] - 1) < 1e-3
    check(`at ${label}, Enter goes to Consent Mapper with no subject left drawn, and Back returns to Search Module's place and camera`, there.sel === 'Consent Mapper' && !there.sub && back.sel === 'Search Module' && back.url === start.url && near(back.cam, start.cam), JSON.stringify({ start, there, back }))
  }

  // A file found by search, from the keyboard alone: ? and Esc, /, its name, Enter selects it with
  // focus on the panel's heading, which says Enter reads it; the second Enter opens its code, as the
  // controls sheet promises. On a desktop and at 200%.
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture')
    await landed()
    await focusMap()
    await page.keyboard.press('?'); await sleep(300)
    await page.keyboard.press('Escape'); await sleep(200)
    await page.keyboard.press('/'); await sleep(200)
    await page.keyboard.type('install.ts'); await sleep(400)
    await page.keyboard.press('Enter'); await sleep(600)
    await landed()
    const picked = await page.evaluate(() => {
      const a = document.activeElement, primary = [...document.querySelectorAll('#details > .d-actions > .primary, #details .d-grip-act')].find(b => b.offsetParent)
      return { heading: a?.tagName === 'H2' && !!a.closest('#details .d-head'), title: a?.textContent, ring: getComputedStyle(a).outlineStyle !== 'none', hint: primary ? getComputedStyle(primary, '::after').content : null, label: primary?.textContent }
    })
    await shot(`17-file-found-${label.replace('%', '')}`)
    check(`at ${label} a file picked in search has focus on its heading, a ring on it, and its Read code says Enter`, picked.heading && picked.title === 'install' && picked.ring && picked.hint === '"Enter"' && picked.label === 'Read code', JSON.stringify(picked))
    await page.keyboard.press('Enter'); await sleep(900)
    const read = await page.evaluate(() => ({ reader: !!document.querySelector('.reader') && !document.querySelector('.reader').hidden, file: document.querySelector('.reader')?.textContent.includes('controls/install.ts'), focus: !!document.activeElement?.closest('.reader') }))
    await shot(`17-file-read-${label.replace('%', '')}`)
    check(`at ${label} Enter on the found file's heading reads its code, focus in the reader`, read.reader && read.file && read.focus, JSON.stringify(read))
    await page.keyboard.press('Escape'); await sleep(400)
  }
  // Identical names stay findable (review 6, 3.8): the 10k map has 44 Search Modules. Search says
  // how many, the one in the place you are in comes first, each row names its ancestry, More shows
  // the rest (by keys, and by touch on a phone), and the full id or the parent's name finds one.
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=synthetic&n=10000&in=n4.n7.n3.n3.n2')
    await landed()
    const local = await page.evaluate(() => {
      const t = window.__spike.tree, i = t.byId.get('n4.n7.n3.n3.n2'), path = []
      for (let a = t.parent[i]; a > 0; a = t.parent[a]) path.unshift(t.els[a].title)
      return { title: t.els[i].title, path: path.join(' › '), exact: t.els.filter(e => e.title === 'Search Module').length, here: t.els[window.__spike.renderer.breadcrumb().at(-1)].id }
    })
    if (vp.hasTouch) await page.tap('#travel')
    else { await focusMap(); await page.keyboard.press('/') }
    await sleep(200)
    await page.keyboard.type('Search Module')
    await sleep(500)
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.palette .row')].map(r => ({ kind: r.querySelector('.kind').textContent, label: r.querySelector('b').textContent, sub: r.querySelector('.sub').textContent, on: r.classList.contains('on') })))
    const first = await page.evaluate(() => ({ groups: [...document.querySelectorAll('.palette .group')].map(g => g.textContent), status: document.querySelector('.palette [role=status]').textContent }))
    let r = await rows()
    check(`at ${label} search for Search Module says 12 of the map's 44, and a More row offers the rest`, local.exact === 44 && first.groups.includes('Features and parts · 12 of 44') && /^12 of 44 results$/.test(first.status) && r.length === 13 && r.at(-1).kind === 'more' && r.slice(0, 12).every(x => x.label === 'Search Module'), JSON.stringify({ local, first, r: r.slice(-2) }))
    check(`at ${label} the Search Module in the place you are in ranks first, named by its ancestry`, local.here === 'n4.n7.n3.n3.n2' && r[0].sub === local.path && new Set(r.slice(0, 12).map(x => x.sub)).size === 12, JSON.stringify({ local, top: r.slice(0, 3) }))
    // Typing latency on the 10k map: one search and its rows, per key.
    const ms = await page.evaluate(() => { const i = document.querySelector('.palette input'), v = i.value, out = []; for (const q of ['S', 'Se', 'Search M', 'Search Modul', 'Search Module']) { i.value = q; const t0 = performance.now(); i.dispatchEvent(new Event('input')); out.push(performance.now() - t0) } i.value = v; i.dispatchEvent(new Event('input')); return out.sort((a, b) => a - b) })
    console.log(`  at ${label} search per key on 10k, ms (sorted): ${ms.map(x => x.toFixed(1)).join(' ')}`)
    check(`at ${label} a key in search on the 10k map takes under 25 ms`, ms[2] < 25, JSON.stringify(ms))
    if (vp.hasTouch) {
      // By touch: tap More, then scroll the list to its end and tap the last Search Module.
      await page.evaluate(() => [...document.querySelectorAll('.palette .row')].at(-1).scrollIntoView({ block: 'nearest' }))
      await page.tap('.palette .row:last-child')
      await sleep(300)
      r = await rows()
      check(`at ${label} tapping More shows the other 32, the highlight on the first of them`, r.length === 44 && r.every(x => x.label === 'Search Module') && r.findIndex(x => x.on) === 12 && new Set(r.map(x => x.sub)).size === 44, JSON.stringify({ n: r.length, on: r.findIndex(x => x.on) }))
      await page.evaluate(() => { const l = document.querySelector('.palette-list'); l.scrollTop = l.scrollHeight })
      await sleep(200)
      const last = await page.evaluate(() => { const row = [...document.querySelectorAll('.palette .row')].at(-1), b = row.getBoundingClientRect(), l = document.querySelector('.palette-list').getBoundingClientRect(); return { inside: b.top >= l.top - 1 && b.bottom <= l.bottom + 1, top: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('.row') === row, sub: row.querySelector('.sub').textContent } })
      await shot(`search-same-names-last-${label.replace('%', '')}`)
      await page.tap('.palette .row:last-child')
      await sleep(600)
      await landed()
      const went = await page.evaluate(() => { const s = window.__spike, t = s.tree, i = s.renderer.selected > 0 ? s.renderer.selected : s.renderer.breadcrumb().at(-1), path = []; for (let a = t.parent[i]; a > 0; a = t.parent[a]) path.unshift(t.els[a].title); return { title: t.els[i].title, path: path.join(' › '), open: !document.querySelector('.palette').hidden } })
      check(`at ${label} the 44th Search Module can be scrolled to and tapped, and goes there`, last.inside && last.top && went.title === 'Search Module' && went.path === last.sub && !went.open, JSON.stringify({ last, went }))
      await page.tap('#travel')
      await sleep(200)
    } else {
      // By keys: Down to More, Enter shows the rest, Down reaches the 44th, in view.
      for (let k = 0; k < 12; k++) await page.keyboard.press('ArrowDown')
      r = await rows()
      const onMore = r.findIndex(x => x.on) === 12 && r[12].kind === 'more'
      await page.keyboard.press('Enter')
      await sleep(300)
      r = await rows()
      const shown = { n: r.length, on: r.findIndex(x => x.on), open: await page.evaluate(() => !document.querySelector('.palette').hidden) }
      for (let k = 0; k < 40; k++) await page.keyboard.press('ArrowDown')
      await sleep(200)
      r = await rows()
      const last = await page.evaluate(() => { const row = document.querySelector('.palette .row.on'), b = row.getBoundingClientRect(), l = document.querySelector('.palette-list').getBoundingClientRect(), i = document.querySelector('.palette input'); return { inside: b.top >= l.top - 1 && b.bottom <= l.bottom + 1, active: i.getAttribute('aria-activedescendant') === row.id, group: [...document.querySelectorAll('.palette .group')].map(g => g.textContent) } })
      await shot(`search-same-names-last-${label.replace('%', '')}`)
      check(`at ${label} Down to More and Enter shows all 44, Down reaches the 44th, in view`, onMore && shown.n === 44 && shown.on === 12 && shown.open && r.findIndex(x => x.on) === 43 && last.inside && last.active && last.group.includes('Features and parts · 44') && new Set(r.map(x => x.sub)).size === 44, JSON.stringify({ onMore, shown, on: r.findIndex(x => x.on), last }))
    }
    // The full id finds the one it names; the parent's name qualifies the rest.
    const searchFor = async q => { await page.evaluate(() => { const i = document.querySelector('.palette input'); i.value = ''; i.dispatchEvent(new Event('input')) }); await page.keyboard.type(q); await sleep(300); return rows() }
    const byId = await searchFor('n4.n7.n3.n3.n2')
    await shot(`search-same-names-id-${label.replace('%', '')}`)
    check(`at ${label} the full id n4.n7.n3.n3.n2 finds that Search Module first`, byId[0]?.label === 'Search Module' && byId[0].sub === local.path, JSON.stringify(byId.slice(0, 2)))
    const byParent = await searchFor('Routing Handler › Search Module')
    const words = await searchFor('media api search module')
    check(`at ${label} "Routing Handler › Search Module" and "media api search module" find it first`, byParent[0]?.sub === local.path && byParent.length < 12 && words[0]?.sub === local.path, JSON.stringify({ byParent: byParent.slice(0, 3), words: words.slice(0, 2) }))
    await page.keyboard.press('Escape')
  }


  // One Enter in search is one trip, the one picked, whatever control had focus when search opened:
  // the Enter does not also activate the opener focus goes back to (the journey's Next, the wire's
  // Next strand and Read file, the reader's Back to map), so Back returns to where search was opened.
  // Trips are counted as the page adds them to the browser's history (history.length stops at 50).
  const openers = [
    ['the journey\'s Next', 'model=knights-of-darkness&view=requests&at=backend.kingdom.e1', '.j-next', true, 'GET /alliance'],
    ['the wire\'s Next strand', 'model=zoom-in-architecture&wire=viewer~service&call=viewer.code.code~service.store~runtime', '.wire .w-foot .w-step:last-of-type', false, 'install.ts'],
    ['the wire\'s Read file', 'model=zoom-in-architecture&wire=viewer~service&call=viewer.code.code~service.store~runtime', '.wire .w-read:not([hidden])', false, 'install.ts'],
    ['the reader\'s Back to map', 'model=zoom-in-architecture&wire=viewer~service&call=viewer.code.code~service.store~runtime', '.reader .reader-close', false, 'install.ts'],
  ]
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    for (const [who, q, sel, activate, find] of openers) {
      await open(q)
      await landed(); await sleep(1200)
      const reading = sel.startsWith('.reader')
      if (reading) { await page.evaluate(() => document.querySelector('.wire .w-read:not([hidden])')?.click()); await sleep(1500) }
      // Next is reached and used by the keyboard first, as a reader would: the search opens from it.
      if (activate) { await page.waitForSelector(sel, { visible: true, timeout: 20000 }); await page.focus(sel); await page.keyboard.press('Enter'); await sleep(1500) }
      const has = await page.evaluate(sel => { const e = document.querySelector(sel); if (!e || !e.checkVisibility()) return false; e.focus(); return document.activeElement === e }, sel)
      if (!has) { check(`at ${label} search opens from ${who}`, false, `${sel} is not there to focus`); continue }
      const before = await page.evaluate(() => {
        window.__trips = 0
        const push = history.pushState.bind(history)
        history.pushState = (...a) => { window.__trips++; return push(...a) }
        return { url: location.search, at: new URLSearchParams(location.search).get('at'), req: new URLSearchParams(location.search).get('req') }
      })
      // The keys open search from the map's controls; the reader (a dialog) opens it from the bar's Search, focus staying where it was.
      if (reading) await page.evaluate(() => document.getElementById('travel').click())
      else { await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control') }
      await sleep(300)
      await page.keyboard.type(find, { delay: 15 }); await sleep(500)
      const picked = await page.evaluate(() => document.querySelector('.palette .row.on b')?.textContent ?? '')
      await page.keyboard.press('Enter'); await sleep(1500)
      await landed()
      const after = await page.evaluate(() => ({ trips: window.__trips ?? 'page loaded', url: location.search, heading: document.querySelector('#details h2')?.textContent ?? '', reader: !!document.querySelector('.reader:not([hidden])') }))
      await shot(`18-search-from-${who.replace(/W+/g, '-')}-${label.replace('%', '')}`)
      await page.goBack(); await sleep(1500)
      await landed()
      // Back names the place it returns to whole: its selection, and in Requests the request followed there.
      const [back, backReq] = await page.evaluate(() => [new URLSearchParams(location.search).get('at'), new URLSearchParams(location.search).get('req')])
      // Search from over the reader puts it away at the place picked; Back reads the file again.
      const reread = await page.evaluate(() => !!document.querySelector('.reader:not([hidden])'))
      // The heading names what was picked: GET /alliance, or the file install.ts as its card install.
      const named = picked.split(' ').pop().split('.')[0]
      check(`at ${label} one Enter in search opened from ${who} is one trip, to ${picked}, and Back returns to where it opened`, !!picked && after.trips === 1 && after.heading.includes(named) && !after.reader && back === before.at && backReq === before.req && reread === reading, JSON.stringify({ picked, before, after, back, backReq, reread }))
    }
  }
  await page.setViewport({ width: 1600, height: 1000 })
} catch (e) {
  failed++
  console.log('FAIL', e.stack ?? e)
} finally {
  if (errors.length) { failed++; console.log('FAIL page errors', errors.slice(0, 5)) }
  await browser.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
