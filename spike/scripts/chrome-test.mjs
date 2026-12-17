// Black-box checks of the chrome: a one-row bar, a map full width until a panel is asked for, the
// zoom control, the inspector that keeps its card in view, pinning, and a phone's three-height sheet.
// usage: node scripts/chrome-test.mjs [outDir]   (dev server running)
import { launch } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv[2] ?? 'shots/chrome'
const base = process.env.SPIKE_URL ?? 'http://localhost:5180/'
mkdirSync(outDir, { recursive: true })
const browser = await launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()) })
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('zoom.introSeen', '1') } catch { /* */ } })
// A ResizeObserver loop reaches no page error, only the window's error event: counted here.
await page.evaluateOnNewDocument(() => { window.__roLoops = 0; addEventListener('error', e => { if (/ResizeObserver loop/.test(e.message)) window.__roLoops++ }) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const shot = name => page.screenshot({ path: join(outDir, `${name}.png`) })
let failed = 0
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'pass' : 'FAIL', name, ok ? '' : detail) }
const landed = async () => { await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 }); await sleep(300) }
const open = async (q, viewport) => {
  await page.setViewport(viewport)
  await page.goto(`${base}?${q}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await sleep(500)
  await landed()
}
/** Where a card is on screen against the map the panels leave free. */
const inFree = i => page.evaluate(i => {
  const s = window.__spike, [l, t, r, b] = s.freeFrames()[0], [x, y, w, h] = s.renderer.screenRectOf(i)
  return { inside: x >= l - 1 && y >= t - 1 && x + w <= r + 1 && y + h <= b + 1, card: [x, y, w, h].map(Math.round), free: [l, t, r, b].map(Math.round) }
}, i)
const titled = (t, under = 0) => page.evaluate((t, under) => window.__spike.tree.children[under].find(i => window.__spike.tree.els[i].title === t) ?? -1, t, under)

try {
  // A wide screen: no panel until asked, the whole map filling most of the map's room.
  await open('model=knights-of-darkness', { width: 1440, height: 900 })
  const desk = await page.evaluate(() => {
    const s = window.__spike, kids = s.tree.children[0].map(i => s.renderer.screenRectOf(i))
    const [l, t, r, b] = s.freeFrames()[0]
    const x0 = Math.min(...kids.map(k => k[0])), x1 = Math.max(...kids.map(k => k[0] + k[2])), y0 = Math.min(...kids.map(k => k[1])), y1 = Math.max(...kids.map(k => k[1] + k[3]))
    return { panel: !document.getElementById('details').hidden, bar: document.getElementById('top').getBoundingClientRect().height, fill: Math.max((x1 - x0) / (r - l), (y1 - y0) / (b - t)), outline: document.getElementById('outline').getAttribute('aria-expanded'), zoom: document.querySelector('#zoombar .z-pct').textContent }
  })
  check('at 1440 × 900 no panel is open at load and the bar is one 52 px row', !desk.panel && desk.bar <= 56 && desk.outline === 'false', JSON.stringify(desk))
  check('the whole map fills 75–88% of the map', desk.fill >= 0.75 && desk.fill <= 0.88, JSON.stringify(desk))
  check('the zoom control reads 100% on the whole map', desk.zoom === '100%', JSON.stringify(desk))
  await shot('01-desk')

  // The zoom control: + zooms in about the middle of the map, Fit goes back to the whole map.
  await page.click('#zoombar .z-in')
  await landed()
  await sleep(300)
  const zin = await page.evaluate(() => ({ z: window.__spike.cam.z, pct: document.querySelector('#zoombar .z-pct').textContent }))
  check('+ zooms in and the control says by how much', parseInt(zin.pct) > 100, JSON.stringify(zin))
  await page.click('#zoombar .z-fit')
  await landed()
  await sleep(300)
  check('Fit goes back to the whole map', await page.evaluate(() => document.querySelector('#zoombar .z-pct').textContent) === '100%')

  // Outline: opens from the bar, stays, closes from the bar or its ✕.
  await page.evaluate(() => document.getElementById('outline').click())
  await sleep(300)
  const ol = await page.evaluate(() => ({ shown: !document.getElementById('details').hidden, outline: !!document.querySelector('#details .d-outline'), expanded: document.getElementById('outline').getAttribute('aria-expanded') }))
  check('Outline opens the outline of the place, and says so', ol.shown && ol.outline && ol.expanded === 'true', JSON.stringify(ol))
  await page.click('#details .d-close')
  await sleep(300)
  check('its ✕ closes it and the map takes the room back', await page.evaluate(() => document.getElementById('details').hidden && document.getElementById('outline').getAttribute('aria-expanded') === 'false'))

  // The inspector opening keeps the selected card in view: a card under the column comes out.
  const right = await page.evaluate(() => { const s = window.__spike; return s.tree.children[0].map(i => [i, s.renderer.screenRectOf(i)]).sort((a, b) => b[1][0] + b[1][2] - a[1][0] - a[1][2])[0][0] })
  await page.evaluate(i => window.__spike.select(i), right)
  await sleep(200)
  await landed()
  const shown = await inFree(right)
  check('selecting a card under where the inspector opens brings it out from under it', shown.inside, JSON.stringify(shown))
  const head = await page.evaluate(() => ({ kind: document.querySelector('#details .d-kind')?.textContent, primary: document.querySelector('#details .d-actions .primary')?.textContent, stats: document.querySelectorAll('#details .d-stats > *').length, out: document.querySelector('#details .d-rels.out')?.previousElementSibling?.textContent ?? document.querySelector('#details h3')?.textContent }))
  check('the inspector leads with kind, a way in, a stat row and its connections', !!head.kind && /^Enter /.test(head.primary ?? '') && head.stats === 3, JSON.stringify(head))
  await shot('02-inspector')

  // Hovering a connection lights its wire; leaving puts it out.
  const row = await page.$('#details .d-rels li')
  const box = await row.boundingBox()
  await page.mouse.move(box.x + 30, box.y + 10)
  await sleep(200)
  const hot = await page.evaluate(() => window.__spike.renderer.hot)
  check('over a connection row its wire is lit', !!hot && hot.a === right && hot.b > 0 && /^(out|in)$/.test(hot.dir), JSON.stringify(hot))
  await page.mouse.move(200, 600)
  await sleep(200)
  check('leaving the row puts the wire out', await page.evaluate(() => window.__spike.renderer.hot === null))

  // Pin: the panel stays beside the next selection.
  const pinnedTitle = await page.evaluate(() => document.querySelector('#details h2').textContent)
  await page.click('#details .d-pin')
  await sleep(300)
  const other = await page.evaluate(sel => window.__spike.tree.children[0].find(i => i !== sel), right)
  await page.evaluate(i => window.__spike.select(i), other)
  await sleep(300)
  await landed()
  const pin = await page.evaluate(() => {
    const p = document.getElementById('pinned').getBoundingClientRect(), d = document.getElementById('details').getBoundingClientRect()
    return { shown: !document.getElementById('pinned').hidden, pinned: document.querySelector('#pinned h2')?.textContent, now: document.querySelector('#details h2')?.textContent, apart: p.right <= d.left + 1, hasRows: document.querySelectorAll('#pinned .d-rels li').length }
  })
  check('a pinned panel stays beside the next selection, side by side', pin.shown && pin.pinned === pinnedTitle && pin.now !== pinnedTitle && pin.apart && pin.hasRows > 0, JSON.stringify(pin))
  const free = await inFree(other)
  check('with two panels up the selected card is still in the map left free', free.inside, JSON.stringify(free))
  await shot('03-pinned')
  await page.click('#pinned .d-tools button')
  await sleep(200)
  check('Unpin takes the pinned panel away', await page.evaluate(() => document.getElementById('pinned').hidden))

  // A phone: a fixed one-row bar, a sheet with three heights, its way in kept in its head.
  await open('model=knights-of-darkness', { width: 390, height: 844, isMobile: true, hasTouch: true })
  const phoneBar = await page.evaluate(() => ({ h: document.getElementById('top').getBoundingClientRect().height, more: !document.getElementById('more').hidden }))
  check('on a phone the bar is one row of 52–56 px with a More button', phoneBar.h >= 52 && phoneBar.h <= 56 && phoneBar.more, JSON.stringify(phoneBar))
  const server = await titled('Game server')
  await page.evaluate(i => window.__spike.select(i), server)
  await sleep(300)
  await landed()
  const sheet = () => page.evaluate(() => { const d = document.getElementById('details'); return { cls: d.className, h: Math.round(d.getBoundingClientRect().height), act: d.querySelector('.d-grip .d-grip-act')?.textContent, actTop: d.querySelector('.d-grip-act')?.getBoundingClientRect().top } })
  const half = await sheet()
  check('a selection opens the sheet at half the screen', !/collapsed|full/.test(half.cls) && half.h >= 844 * 0.4 && half.h <= 844 * 0.52, JSON.stringify(half))
  check('the head holds the way in', /^Enter /.test(half.act ?? ''), JSON.stringify(half))
  await page.evaluate(() => document.getElementById('details').scrollTop = 400)
  await sleep(200)
  const scrolled = await sheet()
  check('the way in stays in view as the sheet scrolls', Math.abs(scrolled.actTop - half.actTop) < 2, JSON.stringify({ half, scrolled }))
  const above = await inFree(server)
  check('the selected card sits above the sheet', above.card[1] < above.free[3], JSON.stringify(above))
  await shot('04-phone-half')
  await page.click('.d-grip-down')
  await sleep(300)
  const folded = await sheet()
  check('▾ folds the sheet to its head', /collapsed/.test(folded.cls) && folded.h <= 60, JSON.stringify(folded))
  await page.click('.d-grip-up')
  await page.click('.d-grip-up')
  await sleep(300)
  const full = await sheet()
  check('▴ twice raises it to full', /full/.test(full.cls), JSON.stringify(full))
  // Dragging the head down settles on the nearest height.
  const grip = await (await page.$('.d-grip')).boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 4)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2, 844 - 70, { steps: 8 })
  await page.mouse.up()
  await sleep(300)
  check('dragging the head to the foot folds the sheet', /collapsed/.test((await sheet()).cls), JSON.stringify(await sheet()))
  // Going in: Back rides above the sheet at the thumb.
  await page.click('.d-grip-act')
  await sleep(300)
  await landed()
  const back = await page.evaluate(() => { const b = document.getElementById('thumb-back'), r = b.getBoundingClientRect(), d = document.getElementById('details'); return { shown: !b.hidden, left: r.left, bottom: r.bottom, sheetTop: d.hidden ? innerHeight : d.getBoundingClientRect().top } })
  check('inside a part, Back sits at the bottom left above the sheet', back.shown && back.left < 40 && back.bottom <= back.sheetTop + 1, JSON.stringify(back))
  await page.click('#thumb-back')
  await sleep(300)
  await landed()
  check('Back goes back to the whole map', await page.evaluate(() => window.__spike.renderer.breadcrumb().length <= 1))
  await shot('05-phone-back')

  // 200% zoom (720 × 450 CSS px): one row, and the inspector leaves a strip of map to work in.
  await open('model=zoom-in-architecture', { width: 720, height: 450, deviceScaleFactor: 2 })
  await page.evaluate(i => window.__spike.controls.enterPlace(i), await titled('Viewer'))
  await landed()
  await page.click('#travel')
  await page.keyboard.type('code.ts')
  await sleep(300)
  await page.keyboard.press('Enter')
  await sleep(300)
  await landed()
  const zoomed = await page.evaluate(() => {
    const s = window.__spike, [l, t, r, b] = s.freeFrames()[0], d = document.getElementById('details').getBoundingClientRect()
    return { bar: document.getElementById('top').getBoundingClientRect().height, more: [...document.querySelectorAll('#more-menu > *')].length, strip: Math.round(r - l), height: Math.round(b - t), panel: Math.round(d.width), sel: s.tree.els[s.renderer.selected]?.title, minimap: getComputedStyle(document.getElementById('minimap')).display }
  })
  check('at 200% the bar stays one row, the rest behind More', zoomed.bar <= 56 && zoomed.more > 0, JSON.stringify(zoomed))
  check('at 200% the inspector leaves a working strip of map, minimap aside', zoomed.sel === 'code' && zoomed.strip >= 360 && zoomed.height >= 300 && zoomed.minimap === 'none', JSON.stringify(zoomed))
  const code = await inFree(await page.evaluate(() => window.__spike.renderer.selected))
  check('at 200% the selected file is in the strip', code.inside, JSON.stringify(code))
  await shot('06-zoom200')

  // The lens legend under the bar and the inspector never overlap: the column steps down for the
  // legend as tall as it is (its range wraps on a narrow one, and the journey bar pushes it down),
  // and a phone's sheet raised full stops short of it.
  for (const [name, viewport, full] of [
    ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }, false],
    ['900 × 700', { width: 900, height: 700 }, false],
    ['1440 × 900', { width: 1440, height: 900 }, false],
    ['a phone, the sheet full', { width: 390, height: 844, isMobile: true, hasTouch: true }, true],
  ]) {
    await open('model=zoom-in-architecture&in=viewer&lens=changed', viewport)
    await page.evaluate(() => { const s = window.__spike; s.select(s.tree.children[s.id('viewer')][0]) })
    await sleep(300)
    await landed()
    if (full) { await page.click('.d-grip-up'); await sleep(300) }
    const apart = await page.evaluate(() => {
      const L = document.querySelector('.lens-legend'), D = document.getElementById('details'), l = L.getBoundingClientRect(), d = D.getBoundingClientRect()
      return { roLoops: window.__roLoops, lens: window.__spike.renderer.lens?.name, shown: !L.hidden && !D.hidden, full: D.classList.contains('full'), legend: [l.left, l.top, l.right, l.bottom].map(Math.round), details: [d.left, d.top, d.right, d.bottom].map(Math.round), clear: l.bottom + 4 <= d.top || d.bottom <= l.top || l.right <= d.left || d.right <= l.left }
    })
    check(`${name}: the Changed legend and the inspector do not overlap`, apart.roLoops === 0 && apart.lens === 'changed' && apart.shown && apart.full === full && apart.clear, JSON.stringify(apart))
    await shot(`07-legend-${name.replace(/\W+/g, '-')}`)
  }

  // The investigation's path (a request's route, the problems previewed, Petclinic's note) and the
  // inspector never overlap: short of the full layout the path keeps its own row and the column
  // stands under it, a phone's sheet raised full stops below it. Every control of the path drawn in
  // view is the one a pointer there hits, and Next, focused and pressed where it is drawn, steps on.
  const stripClear = () => page.evaluate(() => {
    const J = document.getElementById('journey'), D = document.getElementById('details'), j = J.getBoundingClientRect(), d = D.getBoundingClientRect()
    const stops = J.querySelector('.j-stops')?.getBoundingClientRect()
    const covered = [...J.querySelectorAll('button')].filter(b => {
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
      // A stop scrolled out of the row is not drawn: only those in view are asked.
      if (!r.width || (stops && b.closest('.j-stops') && (x < stops.left || x > stops.right))) return false
      const h = document.elementFromPoint(x, y)
      return !h || !b.contains(h)
    }).map(b => b.getAttribute('aria-label') ?? b.textContent.trim().slice(0, 24))
    return { journey: !J.hidden, details: !D.hidden, full: D.classList.contains('full'), covered, j: [j.left, j.top, j.right, j.bottom].map(Math.round), d: [d.left, d.top, d.right, d.bottom].map(Math.round), clear: j.bottom <= d.top || d.bottom <= j.top || j.right <= d.left || d.right <= j.left }
  })
  for (const [name, viewport, full] of [
    ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }, false],
    ['900 × 700', { width: 900, height: 700 }, false],
    ['1440 × 900', { width: 1440, height: 900 }, false],
    ['a phone, the sheet full', { width: 390, height: 844, isMobile: true, hasTouch: true }, true],
  ]) {
    for (const [what, q] of [
      ['GET /kingdom', 'model=knights-of-darkness&view=requests&at=backend.kingdom.e1'],
      ['the cycle preview', 'model=zoom-in-architecture&in=viewer&problem=cycle~viewer.controls~viewer.shell'],
      ['Petclinic’s older request', 'model=petclinic&view=requests&at=petclinic.owners.e1'],
    ]) {
      await open(q, viewport)
      await page.waitForFunction(() => !document.getElementById('journey').hidden && !document.getElementById('details').hidden, { timeout: 15000 })
      await sleep(400)
      if (full) { await page.click('.d-grip-up'); await sleep(400); if (!(await page.evaluate(() => document.getElementById('details').classList.contains('full')))) { await page.click('.d-grip-up'); await sleep(400) } }
      const s = await stripClear()
      check(`${name}, ${what}: the path and the inspector do not overlap and every control of the path is hit where it is drawn`, s.journey && s.details && s.full === full && s.clear && s.covered.length === 0, JSON.stringify(s))
      await shot(`08-strip-${name.replace(/\W+/g, '-')}-${what.replace(/\W+/g, '-')}`)
    }
  }
  // At 200%, Next reached by Tab is in view, and pressed where it is drawn it steps to the next stop.
  await open('model=knights-of-darkness&view=requests&at=backend.kingdom.e1', { width: 720, height: 450, deviceScaleFactor: 2 })
  await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 })
  await page.focus('#journey .j-next')
  const stepAt = () => page.evaluate(() => [...document.querySelectorAll('#journey .j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step'))
  const before = await stepAt()
  const next = await page.evaluate(() => { const b = document.activeElement, r = b.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { focused: b.classList.contains('j-next'), hit: !!h && b.contains(h), x: r.left + r.width / 2, y: r.top + r.height / 2 } })
  await page.mouse.click(next.x, next.y)
  await sleep(500)
  const after = await stepAt()
  check('at 200% Next, focused, is the control drawn there, and a press where it is drawn steps on', next.focused && next.hit && after !== before && after >= 0, JSON.stringify({ ...next, before, after }))
} catch (e) {
  failed++
  console.log('FAIL', e.stack ?? e)
} finally {
  if (errors.length) { failed++; console.log('FAIL page errors', errors.slice(0, 5)) }
  await browser.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
