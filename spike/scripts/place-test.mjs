// Black-box checks that the viewer keeps your place: the address names it, a link opens there,
// the browser's Back and Forward move between places, a view switch keeps the subject, and a file
// opens to read in one scrolling column, at the line asked for.
// usage: node scripts/place-test.mjs [outDir]   (dev server running)
import { launch } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv[2] ?? 'shots/place'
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
const ready = async () => {
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await page.evaluate(() => { try { localStorage.setItem('zoom.introSeen', '1') } catch { /* */ } })
  await sleep(300)
}
const open = async q => { await page.goto(`${base}?${q}`, { waitUntil: 'load' }); await ready() }
const landed = async () => { await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 }); await sleep(400) }
const selected = () => page.evaluate(() => { const s = window.__spike, i = s.renderer.selected; return i > 0 ? s.tree.els[i].id : null })
const query = () => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)))
/** Wheel notches at a screen point every `gap` ms, as a real wheel sends them: one continuous scroll. */
const spin = (x, y, n, gap = 30) => page.evaluate(async (x, y, n, gap) => {
  const c = document.querySelector('#stage canvas')
  for (let k = 0; k < n; k++) {
    c.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: x, clientY: y, bubbles: true, cancelable: true }))
    await new Promise(r => setTimeout(r, gap))
  }
}, x, y, n, gap)
/** The code on the map now: the reading column's font, the file offered, the caption, and whether the reader is open. */
const codeNow = () => page.evaluate(() => {
  const s = window.__spike, col = [...document.querySelectorAll('.code-read')].find(c => !c.hidden), o = s.code.offer(), cap = document.querySelector('.code-cap')
  const gut = col?.querySelector('.code-gut').getBoundingClientRect()
  return { font: col ? parseFloat(col.querySelector('.code-lines').style.fontSize) : null, gutLeft: gut?.left ?? null, offer: o && { i: o.i, line: o.line, y: o.at?.y ?? null }, cap: cap.hidden ? null : cap.textContent, reader: !document.querySelector('.reader').hidden, cam: [s.cam.x, s.cam.y, s.cam.z], selected: s.renderer.selected }
})
const sameCam = (a, b) => a.every((v, k) => Math.abs(v - b[k]) <= 1e-9 * Math.max(1, Math.abs(v)))

/**
 * A wheel on a fresh page names the file it turns over, even before the pointer has moved, and
 * while that file's source is still on its way the caption names no neighbour in its place.
 */
async function captionWaitsForPointedFile() {
  await page.setViewport({ width: 1440, height: 900 })
  await page.setRequestInterception(true)
  const hold = r => { const u = r.url(); if (u.includes('/source/') && u.endsWith(encodeURIComponent('spike/src/code.ts'))) setTimeout(() => r.continue(), 2500); else r.continue() }
  page.on('request', hold)
  await open('model=zoom-in-architecture&in=viewer.code')
  await landed()
  const i = await page.evaluate(() => window.__spike.tree.els.findIndex(e => e.metadata?.path === 'spike/src/code.ts'))
  const named = new Set()
  for (let k = 0; k < 40; k++) {
    const [x, y] = await page.evaluate(i => { const r = window.__spike.renderer.screenRectOf(i); return [r[0] + r[2] / 2, r[1] + r[3] * 0.75] }, i)
    await spin(x, y, 1)
    await page.waitForFunction(() => window.__spike.cam.settled, { timeout: 5000 })
    const o = await page.evaluate(() => window.__spike.code.offer()?.i ?? null)
    if (o !== null) named.add(o)
    if (o === i) break
  }
  page.off('request', hold)
  await page.setRequestInterception(false)
  check('a wheel on a fresh page names the file it turns over, and no neighbour while that file loads', named.size === 1 && named.has(i), JSON.stringify({ want: i, named: [...named] }))
}

/**
 * From a file card to reading its code, on this repository's own map: line counts agree, Enter
 * reads the file the caption names, the wheel grows text only to the reading size, scrolling on
 * past the end reads the file in place, Esc returns to the same camera and line, and a cited line's
 * glyph opens its arrow.
 */
async function readingThreshold(name, viewport) {
  await page.setViewport(viewport)
  await open('model=zoom-in-architecture&in=viewer.code')
  await landed()
  const i = await page.evaluate(() => window.__spike.tree.els.findIndex(e => e.metadata?.path === 'spike/src/code.ts'))
  const counts = await page.evaluate(async i => { const s = window.__spike; return { card: Number(s.tree.els[i].metadata.lines), source: (await s.code.measure(i))?.lines } }, i)
  check(`${name}: a file's card and its source give one line count`, counts.card > 0 && counts.card === counts.source, JSON.stringify(counts))

  // Wheel into the file without selecting it until the caption names it, then Enter reads that file.
  const at = () => page.evaluate(i => { const r = window.__spike.renderer.screenRectOf(i); return [r[0] + r[2] / 2, r[1] + r[3] * 0.75] }, i)
  let [x, y] = await at()
  let shown = await codeNow()
  for (let k = 0; k < 40 && !shown.cap; k++) { await spin(x, y, 1); await page.waitForFunction(() => window.__spike.cam.settled, { timeout: 5000 }); [x, y] = await at(); shown = await codeNow() }
  check(`${name}: wheeling into a file, the caption names it and Read file before anything is selected`, !!shown.cap && shown.cap.includes('spike/src/code.ts') && /Read file/.test(shown.cap) && shown.selected <= 0 && shown.offer?.i === i, JSON.stringify(shown))
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 }).catch(() => {})
  const entered = await page.evaluate(() => ({ open: !document.querySelector('.reader').hidden, where: document.querySelector('.reader-where').textContent }))
  check(`${name}: Enter reads the file the caption names`, entered.open && entered.where.startsWith('spike/src/code.ts:'), JSON.stringify(entered))
  await page.keyboard.press('Escape')
  await sleep(500)
  check(`${name}: Esc returns from it to the same camera`, sameCam(shown.cam, (await codeNow()).cam), JSON.stringify([shown.cam, (await codeNow()).cam]))

  // One continuous scroll: the code unfolds into a column whose text stops at the reading size, and stays on the map.
  ;[x, y] = await at()
  await spin(x, y, 80)
  const grown = await codeNow()
  await spin(x, y, 40)
  await page.waitForFunction(() => window.__spike.cam.settled, { timeout: 5000 })
  const more = await codeNow()
  await shot(`code-${name}-column`)
  check(`${name}: the wheel grows the code only to the reading size, in one column with its numbers in view`, grown.font >= 14 && grown.font <= 15 && more.font === 15 && grown.gutLeft >= 0 && grown.gutLeft < viewport.width / 2, JSON.stringify({ grown, more }))
  check(`${name}: a scroll that zoomed up to the end stops there, on the map`, !grown.reader && !more.reader && Math.abs(more.cam[2] / grown.cam[2] - 1) < 0.01, JSON.stringify({ grown: grown.cam, more: more.cam }))

  // Scrolling on past the end reads the file in place: the line named at the same height, a note that the wheel changed.
  await sleep(900)
  const before = await codeNow()
  await spin(x, y, 12)
  await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 }).catch(() => {})
  await sleep(500)
  const read = await page.evaluate(() => {
    const r = document.querySelector('.reader'), line = r.querySelector('pre .at'), hint = r.querySelector('.reader-hint')
    return { open: !r.hidden, line: Number(r.querySelector('.reader-where').textContent.split(':').pop()), top: line?.getBoundingClientRect().top, hint: hint.hidden ? null : hint.textContent, back: r.querySelector('.reader-close').getAttribute('aria-label') }
  })
  await shot(`code-${name}-reader`)
  check(`${name}: scrolling on past the end reads the file in place, the same line at the same height`, read.open && read.line === before.offer.line && Math.abs(read.top - before.offer.y) <= 3, JSON.stringify({ before: before.offer, read }))
  check(`${name}: the reader says the wheel now scrolls the code, and Back to map stays in view`, /wheel now scrolls the code/.test(read.hint ?? '') && /Back to map/.test(read.back), JSON.stringify(read))

  // Esc goes back to the same camera, the line last read where the reader left it.
  await page.evaluate(() => { document.querySelector('.reader-scroll').scrollTop += 22 * 25 })
  await sleep(400)
  const left = await page.evaluate(() => { const r = document.querySelector('.reader'), n = Number(r.querySelector('.reader-where').textContent.split(':').pop()); const sc = r.querySelector('.reader-scroll'), top = sc.getBoundingClientRect().top + 8 + (n - 1) * 22 - sc.scrollTop; return { n, top } })
  await page.keyboard.press('Escape')
  await sleep(600)
  const back = await page.evaluate(n => { const g = [...document.querySelectorAll('.code-read:not([hidden]) .code-gut span')].find(s => s.textContent.replace(/\D/g, '') === String(n)), d = document.getElementById('details'); return { top: g?.getBoundingClientRect().top ?? null, reader: !document.querySelector('.reader').hidden, sheet: !d.hidden && innerWidth < 1100 ? d.getBoundingClientRect().top : innerHeight } }, left.n)
  const after = await codeNow()
  await shot(`code-${name}-back`)
  // A phone's sheet, open again over the map, does not cover it: the line stands just above the sheet then.
  check(`${name}: Esc returns to the same camera, the line last read at the height the reader left it`, !back.reader && sameCam(before.cam, after.cam) && back.top != null && Math.abs(back.top - Math.min(left.top, back.sheet - 66)) <= 3, JSON.stringify({ left, back, cam: [before.cam, after.cam] }))

  // A cited line's glyph opens the arrow it is evidence for, from the reader and from the map.
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.reader pre .cite'), { timeout: 15000 }).catch(() => {})
  // Past the reader's growing out of the column.
  await sleep(500)
  const glyph = await page.evaluate(() => { const g = document.querySelector('.reader pre .cite'); return g && { line: Number(g.dataset.line), label: g.getAttribute('aria-label') } })
  await page.evaluate(() => { const g = document.querySelector('.reader pre .cite'); g.scrollIntoView({ block: 'center' }) })
  await page.click('.reader pre .cite').catch(() => {})
  await sleep(500)
  const fromReader = await page.evaluate(() => ({ edge: !!window.__spike.renderer.edge, heading: document.querySelector('#details h2')?.textContent ?? '' }))
  check(`${name}: a cited line's glyph in the reader opens its arrow`, !!glyph && /Open the arrow/.test(glyph.label) && fromReader.edge, JSON.stringify({ glyph, fromReader }))
  if (!(await page.evaluate(() => document.querySelector('.reader').hidden))) await page.keyboard.press('Escape')
  await sleep(300)
  // Back on the map at that cited line (the reader left there), its glyph is in the column's gutter.
  await page.evaluate(() => window.__spike.select(-1))
  await page.keyboard.press('Escape')
  await sleep(300)
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.reader').hidden && document.querySelector('.reader pre .cite'), { timeout: 15000 }).catch(() => {})
  await page.evaluate(n => { const r = document.querySelector('.reader'); [...r.querySelectorAll('.reader-rail button')].find(b => b.dataset.line === String(n))?.click() }, glyph?.line ?? 0)
  await sleep(300)
  await page.keyboard.press('Escape')
  await sleep(700)
  const colGlyph = await page.evaluate(() => { const g = document.querySelector('.code-read:not([hidden]) .code-gut .cite'); if (!g) return null; const r = g.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, over = document.elementFromPoint(x, y); return { x, y, line: g.dataset.line, over: over === g ? 'glyph' : `${over?.tagName}.${over?.className} #${over?.id}`, frames: window.__spike.frames().delta.slice(-10).map(Math.round) } })
  if (colGlyph) await page.mouse.click(colGlyph.x, colGlyph.y)
  await sleep(500)
  const fromMap = await page.evaluate(() => !!window.__spike.renderer.edge)
  check(`${name}: on the map, the cited line's glyph in the column's gutter opens its arrow`, !!colGlyph && fromMap, JSON.stringify({ colGlyph, fromMap }))

  // A touch screen reads with the caption's Read file.
  if (viewport.hasTouch) {
    await page.keyboard.press('Escape')
    await sleep(300)
    await page.tap('.code-cap .cap-read')
    await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 }).catch(() => {})
    check(`${name}: tapping Read file reads the file in place`, await page.evaluate(() => !document.querySelector('.reader').hidden && document.querySelector('.reader-where').textContent.startsWith('spike/src/code.ts')))
    await shot(`code-${name}-tapped`)
    await page.keyboard.press('Escape')
    await sleep(500)
    // A double-tap on the code reads it too: two taps sent at a finger's pace (puppeteer's own taps wait on frames).
    const [tx, ty] = await page.evaluate(() => { const b = [...document.querySelectorAll('.code-read')].find(c => !c.hidden).getBoundingClientRect(); return [b.left + b.width * 0.6, b.top + b.height * 0.5] })
    const under = await page.evaluate((x, y) => { const e = document.elementFromPoint(x, y); return `${e?.tagName}.${e?.className} #${e?.id}` }, tx, ty)
    const cdp = await page.createCDPSession(), pt = [{ x: tx, y: ty }]
    await Promise.all(['touchStart', 'touchEnd', 'touchStart', 'touchEnd'].map(type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? pt : [] })))
    await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 }).catch(() => {})
    check(`${name}: a double-tap on the code reads it in place`, await page.evaluate(() => !document.querySelector('.reader').hidden && document.querySelector('.reader-where').textContent.startsWith('spike/src/code.ts')), JSON.stringify({ under, tx, ty, selected: await page.evaluate(() => window.__spike.renderer.selected), journey: await page.evaluate(() => window.__spike.inv?.bar?.height) }))
    await page.keyboard.press('Escape')
  }
}

/**
 * A link that names where to open is its own introduction: a first-time visitor, with nothing
 * stored, lands on what it names with no welcome over it, and still gets the welcome on a plain
 * visit later.
 */
/**
 * A leaf the map ends at, rested on by the wheel, is a place to share: its address names the leaf,
 * and that address reloaded (and opened fresh) lands in the leaf, framed as the wheel rested it, the
 * breadcrumb ending at it, not at its parent. On a desktop by review six's own wheel sequence
 * (Synthetic 10k, Search Module), and on every size by a wheel on the leaf from its parent.
 */
async function leafPlaceSurvivesReload() {
  const leaf = 'n0.n4.n4.n2.n1'
  const where = () => page.evaluate(() => {
    const s = window.__spike, path = s.renderer.breadcrumb(), tail = path.at(-1) ?? 0
    return { in: new URLSearchParams(location.search).get('in'), tail: tail > 0 ? s.tree.els[tail].id : null, title: tail > 0 ? s.tree.els[tail].title : null, z: s.cam.z, intent: s.intent.kind }
  })
  const away = async () => { await page.mouse.move(4, 600); await sleep(1500); await landed() }
  const reloadAndRead = async () => { await page.reload({ waitUntil: 'load' }); await ready(); await landed(); await away(); return where() }
  // Review six, section 1.9: five runs of wheel notches at those points, on a 1440 × 900 desktop.
  await page.setViewport({ width: 1440, height: 900 })
  await open('model=synthetic&n=10000')
  await landed()
  for (const [x, y, d, n] of [[303, 373, -125, 5], [303, 373, -125, 6], [239, 623, -120, 6], [822, 535, -121, 5], [831, 540, -122, 6]]) {
    await page.mouse.move(x, y)
    for (let k = 0; k < n; k++) { await page.mouse.wheel({ deltaY: d }); await sleep(40) }
    await sleep(700)
  }
  await landed()
  await away()
  const wheeled = await where()
  await shot('leaf-wheeled-desktop')
  const back = await reloadAndRead()
  await shot('leaf-reloaded-desktop')
  check('desktop: review six\'s wheel sequence rests on Search Module, its address names it, and a reload lands in it again', wheeled.in === leaf && wheeled.tail === leaf && back.in === leaf && back.tail === leaf && back.title === 'Search Module', JSON.stringify({ wheeled, back }))
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    // From its parent: the wheel on the leaf until it rests there.
    await open(`model=synthetic&n=10000&in=${leaf.split('.').slice(0, -1).join('.')}`)
    await landed()
    // On until the wheel stops growing it: the leaf at its last zoom level, where it rests.
    let was = 0
    for (let round = 0; round < 12; round++) {
      const p = await page.evaluate(id => { const s = window.__spike, r = s.renderer.screenRectOf(s.id(id)); return [r[0] + r[2] / 2, r[1] + r[3] / 2] }, leaf)
      await spin(p[0], p[1], 8)
      await sleep(600)
      await landed()
      const now = await where()
      if (now.tail === leaf && was > 0 && Math.abs(Math.log(now.z / was)) < 0.01) break
      was = now.z
    }
    await landed()
    await away()
    const rested = await where()
    await shot(`leaf-rested-${label.replace('%', 'pct')}`)
    const again = await reloadAndRead()
    await shot(`leaf-reloaded-${label.replace('%', 'pct')}`)
    check(`${label}: a leaf rested on names itself in the address, and the reloaded address lands in the leaf, framed as it rested`, rested.in === leaf && rested.tail === leaf && again.in === leaf && again.tail === leaf && Math.abs(Math.log(again.z / rested.z)) < 0.15, JSON.stringify({ rested, again }))
    // Opened fresh in a new visit (a shared link), the same.
    await open(`model=synthetic&n=10000&in=${leaf}`)
    await landed()
    await away()
    const shared = await where()
    await shot(`leaf-shared-${label.replace('%', 'pct')}`)
    check(`${label}: the leaf's link opened fresh is the leaf as a place, the breadcrumb ending at it`, shared.in === leaf && shared.tail === leaf && shared.intent === 'rest', JSON.stringify(shared))
  }
  await page.setViewport({ width: 1600, height: 1000 })
}

async function destinationsSkipWelcome() {
  const links = [
    ['a followed call on the self-map', 'model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.investigations~viewer.model&call=viewer.investigations.investigate~viewer.model.changes~code'],
    ['a PetClinic request', 'model=petclinic&view=requests&at=petclinic.owners.ownerid.e2'],
    ['a Bigbank arrow', 'model=bigbank&wire=customer~bigbank'],
    ['an open problem', 'model=zoom-in-architecture&problem=cycle~viewer.controls~viewer.shell'],
  ]
  for (const [size, viewport] of [['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['a phone', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
    for (const [what, q] of links) {
      const ctx = await browser.createBrowserContext(), fresh = await ctx.newPage()
      fresh.on('pageerror', e => errors.push(String(e)))
      await fresh.setViewport(viewport)
      await fresh.goto(`${base}?${q}`, { waitUntil: 'load' })
      await fresh.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
      // The other view's model arrives after the map: the welcome would be drawn again then.
      await sleep(2500)
      const seen = await fresh.evaluate(() => ({ welcome: !document.getElementById('welcome').hidden, stored: localStorage.getItem('zoom.introSeen') }))
      check(`at ${size}, a first visit to ${what} opens on it with no welcome, and keeps the welcome for later`, !seen.welcome && seen.stored === null, JSON.stringify(seen))
      if (what === links[0][0]) await fresh.screenshot({ path: join(outDir, `first-visit-link-${size === '200%' ? 'zoomed' : 'phone'}.png`) })
      if (what === links[0][0]) {
        await fresh.goto(`${base}?model=zoom-in-architecture`, { waitUntil: 'load' })
        await fresh.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
        await sleep(500)
        check(`at ${size}, a plain visit after it still gets the welcome`, await fresh.evaluate(() => !document.getElementById('welcome').hidden))
      }
      await ctx.close()
    }
  }
}

try {
  await destinationsSkipWelcome()
  await open('model=knights-of-darkness')

  // The address names the selection once the view settles.
  await page.evaluate(() => { const s = window.__spike; s.controls.goSelect(s.id('backend.military')) })
  await landed()
  await sleep(400)
  check('the address names the selection', (await query()).at === 'backend.military', JSON.stringify(await query()))

  // A second place, then the browser's Back returns to the first and Forward to the second.
  await page.evaluate(() => { const s = window.__spike; s.controls.goSelect(s.id('backend.kingdom')) })
  await landed()
  await sleep(400)
  await page.goBack()
  await landed()
  check('the browser\'s Back returns to the previous place', (await selected()) === 'backend.military', String(await selected()))
  await page.goForward()
  await landed()
  check('Forward returns to the later place', (await selected()) === 'backend.kingdom', String(await selected()))

  // A link opens where it names: reloading keeps the place.
  await page.reload({ waitUntil: 'load' })
  await ready()
  const reloaded = await page.evaluate(() => { const s = window.__spike, i = s.renderer.selected, r = s.renderer.screenRectOf(i); return { id: i > 0 ? s.tree.els[i].id : null, onScreen: r[0] >= 0 && r[0] + r[2] <= s.cam.w } })
  check('a link opens at the place it names', reloaded.id === 'backend.kingdom' && reloaded.onScreen, JSON.stringify(reloaded))

  // The view switch keeps the subject.
  await sleep(400)
  // Connections is no view of its own: Architecture lays out by coupling from its Layout menu.
  const views = await page.evaluate(() => [...document.querySelectorAll('#views > a')].map(a => a.textContent))
  check('the views are Architecture and Requests; coupling is a layout of Architecture', views.join(',') === 'Architecture,Requests', JSON.stringify(views))
  const href = await page.evaluate(() => [...document.querySelectorAll('.layout-menu a')].find(a => a.textContent === 'By coupling').href)
  check('the By coupling layout link carries the selection', href.includes('layout=coupling') && href.includes('at=backend.kingdom'), href)
  await page.goto(href, { waitUntil: 'load' })
  await ready()
  check('switching view keeps the subject', (await selected()) === 'backend.kingdom', String(await selected()))

  // Reading a file: Enter opens it in one scrolling column, at its start, named with its path and line.
  await open('model=knights-of-darkness')
  const file = await page.evaluate(() => {
    const s = window.__spike, t = s.tree
    let best = -1
    for (let i = 1; i < t.size; i++) if (t.els[i].metadata?.path && Number(t.els[i].metadata.lines) > 120) { best = i; break }
    s.controls.goSelect(best)
    return { id: t.els[best].id, path: t.els[best].metadata.path }
  })
  await landed()
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.reader').hidden && document.querySelectorAll('.reader pre > span').length > 0, { timeout: 15000 })
  await sleep(300)
  const reader = await page.evaluate(() => {
    const r = document.querySelector('.reader'), sc = r.querySelector('.reader-scroll')
    return { where: r.querySelector('.reader-where').textContent, scrolls: sc.scrollHeight > sc.clientHeight, select: getComputedStyle(r.querySelector('pre')).userSelect, minimap: getComputedStyle(document.getElementById('minimap')).display }
  })
  await shot('01-reader')
  check('Enter opens the file to read, named by path', reader.where.startsWith(file.path), JSON.stringify(reader))
  check('the code scrolls natively and its text is selectable', reader.scrolls && reader.select !== 'none', JSON.stringify(reader))
  check('the minimap steps aside while reading', reader.minimap === 'none', reader.minimap)

  // Scrolling moves the named line; the address follows; Esc closes and keeps the selection.
  await page.evaluate(() => { document.querySelector('.reader-scroll').scrollTop = 20 * 60 })
  await sleep(1200)
  const scrolled = Number((await page.evaluate(() => document.querySelector('.reader-where').textContent)).split(':').pop())
  check('the header names the line scrolled to', scrolled > 60, String(scrolled))
  check('the address names the file and line', (await query()).line === String(scrolled), JSON.stringify(await query()))
  await page.keyboard.press('Escape')
  await sleep(200)
  check('Esc closes the code and keeps the selection', await page.evaluate(() => document.querySelector('.reader').hidden) && (await selected()) === file.id)

  // A cited line opens the reader at that line.
  const cite = await page.evaluate(async () => {
    const s = window.__spike, t = s.tree
    for (let i = 1; i < t.size; i++) {
      if (t.children[i].length) continue
      s.select(i)
      const toggle = document.querySelector('#details .d-cite')
      if (!toggle) continue
      toggle.click()
      const b = document.querySelector('#details .d-ev .cite')
      if (!b) continue
      const want = b.title.match(/:(\d+)/)[1]
      b.click()
      for (let k = 0; k < 200 && document.querySelector('.reader').hidden; k++) await new Promise(r => setTimeout(r, 25))
      await new Promise(r => setTimeout(r, 200))
      return { want, at: document.querySelector('.reader pre .at i')?.textContent.trim(), where: document.querySelector('.reader-where').textContent.split(':').pop() }
    }
    return null
  })
  await shot('02-cited')
  check('a cited line opens the reader at that line, named in its header', !!cite && cite.want === cite.at && cite.where === cite.want, JSON.stringify(cite))
  await page.keyboard.press('Escape')

  // Requests: an endpoint's steps read in order, left to right and down, and its handler opens at
  // its method's first line, not at the route annotation or line 1.
  await open('model=knights-of-darkness&view=requests')
  const lane = await page.evaluate(async () => {
    const s = window.__spike, t = s.tree
    const ep = t.els.findIndex(e => e.title === 'POST /kingdom/pass-turn')
    const steps = t.children[ep].filter(k => t.els[k].metadata?.role === 'step').sort((a, b) => t.els[a].metadata.step - t.els[b].metadata.step)
    const r = s.world.rect, key = k => [Math.round(r[k * 4 + 1]), r[k * 4]]
    const ordered = steps.every((k, j) => !j || (key(k)[0] > key(steps[j - 1])[0] || (key(k)[0] === key(steps[j - 1])[0] && key(k)[1] > key(steps[j - 1])[1])))
    s.select(steps[0])
    const span = t.els[steps[0]].metadata.span
    ;[...document.querySelectorAll('#details .d-actions button')].find(b => b.textContent === 'Read code').click()
    for (let k = 0; k < 200 && document.querySelector('.reader').hidden; k++) await new Promise(r => setTimeout(r, 25))
    await new Promise(r => setTimeout(r, 200))
    return { steps: steps.length, ordered, span, at: document.querySelector('.reader pre .at i')?.textContent.trim() }
  })
  check('an endpoint’s steps read in order', lane.steps > 1 && lane.ordered, JSON.stringify(lane))
  check('a handler opens at its method, not the route line', lane.span?.startsWith('157-') && lane.at === '157', JSON.stringify(lane))
  await shot('03-request-step')
  await page.keyboard.press('Escape')
  await open('model=knights-of-darkness')

  // The wheel never stops silently: zooming in over a file at its limit says how to read it.
  await page.evaluate(() => { const s = window.__spike; s.select(-1) })
  const [fx, fy] = await page.evaluate(id => { const s = window.__spike, i = s.id(id); s.fit(i); return [0, 0] }, file.id)
  await landed()
  const [cx, cy] = await page.evaluate(id => { const s = window.__spike, r = s.renderer.screenRectOf(s.id(id)); return [r[0] + r[2] / 2, r[1] + r[3] * 0.7] }, file.id)
  await page.mouse.move(cx, cy)
  for (let k = 0; k < 60; k++) { await page.mouse.wheel({ deltaY: -400 }); await sleep(20) }
  await sleep(300)
  const said = await page.evaluate(() => document.querySelector('.toast').textContent)
  check('the wheel at its limit over a file says how to read it', /read/i.test(said), said)
  void fx; void fy

  // A long file taking much of the screen while its code is only a thumbnail says what it is and how to read it.
  const cap = await page.evaluate(async () => {
    const s = window.__spike, t = s.tree, r = s.world.rect
    const i = t.els.findIndex(e => Number(e.metadata?.lines) > 500)
    s.select(-1)
    // Nothing pointed at: the caption names the file at the view's middle.
    s.unhover()
    s.cam.set(r[i * 4] + r[i * 4 + 2] / 2, r[i * 4 + 1] + r[i * 4 + 3] * 0.7, (s.cam.w * 0.32) / r[i * 4 + 2])
    // The caption of the frame before the move is not this one's.
    for (let k = 0; k < 3; k++) await new Promise(r => requestAnimationFrame(r))
    for (let k = 0; k < 120 && document.querySelector('.code-cap').hidden; k++) await new Promise(r => setTimeout(r, 50))
    return { path: t.els[i].metadata.path, lines: (await s.code.measure(i))?.lines, cap: document.querySelector('.code-cap').hidden ? null : document.querySelector('.code-cap').textContent }
  })
  check('a file too small to read names its path, size and how to read it', !!cap.cap && cap.cap.includes(cap.path) && cap.cap.includes(`${cap.lines} lines`) && /Read file/.test(cap.cap) && /Enter/.test(cap.cap), JSON.stringify(cap))

  await captionWaitsForPointedFile()
  await readingThreshold('1440', { width: 1440, height: 900 })
  await readingThreshold('200%', { width: 720, height: 450, deviceScaleFactor: 2 })
  await readingThreshold('phone', { width: 390, height: 844, isMobile: true, hasTouch: true })
  await page.setViewport({ width: 1600, height: 1000 })
  await open('model=knights-of-darkness')

  // Empty space offers a way back to the whole map.
  await page.evaluate(() => { const s = window.__spike, c = s.cam; c.set(c.x + 1e6, c.y + 1e6, c.z) })
  await sleep(500)
  const empty = await page.evaluate(() => !document.getElementById('empty').hidden)
  if (empty) await page.click('#fitall')
  await landed()
  const whole = await page.evaluate(() => window.__spike.renderer.breadcrumb().length === 0 && window.__spike.last().inView > 0)
  check('empty space shows Fit whole map, and it works', empty && whole, JSON.stringify({ empty, whole }))

  // Search to a part puts the old selection down: the panel, the address and a reload all name the
  // part found, and Back brings the old selection back.
  await open('model=knights-of-darkness&at=devtools')
  await landed()
  // The outline, asked for from the bar, is the panel that names the place found.
  await page.evaluate(() => document.getElementById('outline').click())
  await page.evaluate(i => window.__spike.select(i), await page.evaluate(() => window.__spike.id('devtools')))
  await landed()
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('War')
  await sleep(300)
  const warRow = await page.evaluate(() => document.querySelector('.palette .row.on b')?.textContent)
  await page.keyboard.press('Enter')
  await landed()
  await sleep(400)
  const foundQ = await page.evaluate(() => ({ at: new URLSearchParams(location.search).get('at'), in: new URLSearchParams(location.search).get('in'), panel: document.querySelector('#details h2')?.textContent }))
  check('search to a part puts the old selection down: panel and address name the part found', warRow === 'War' && foundQ.at === null && foundQ.in === 'backend.military' && foundQ.panel === 'War', JSON.stringify({ warRow, ...foundQ }))
  await page.reload({ waitUntil: 'load' })
  await ready()
  await landed()
  const reopened = await page.evaluate(() => ({ crumb: window.__spike.renderer.breadcrumb().map(i => window.__spike.tree.els[i].id).at(-1), selected: window.__spike.renderer.selected }))
  check('a reload reopens the part found, not the old selection', reopened.crumb === 'backend.military' && reopened.selected <= 0, JSON.stringify(reopened))
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('Backspace')
  await landed()
  await sleep(300)
  check('Back brings the old selection back', await page.evaluate(() => new URLSearchParams(location.search).get('at') === 'devtools'))

  // The reader's "← back to <parent>" goes to the card it names, selected; Close stays on the file.
  await open('model=knights-of-darkness&file=backend/src/main/java/com/knightsofdarkness/web/market/MarketController.java&line=67')
  await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 })
  const backText = await page.evaluate(() => document.querySelector('.reader-back').textContent)
  await page.click('.reader-back')
  await landed()
  await sleep(300)
  const backAt = await page.evaluate(() => ({ reader: document.querySelector('.reader').hidden, at: new URLSearchParams(location.search).get('at'), title: document.querySelector('#details h2')?.textContent }))
  check('"← back to <parent>" closes the reader and selects the parent it names', backAt.reader && backText === `← back to ${backAt.title}` && backAt.at !== null && !backAt.at.endsWith('marketController'), JSON.stringify({ backText, ...backAt }))

  // In Requests, the reader's three ways out: back goes to the endpoint, Close and Esc stay on the step.
  const readStep = async () => {
    await open('model=knights-of-darkness&view=requests&at=backend.market.e1.s1')
    await landed()
    await page.evaluate(() => document.querySelector('#stage canvas').focus())
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 })
    return page.evaluate(() => document.querySelector('.reader-back').textContent)
  }
  const atNow = () => page.evaluate(() => ({ reader: document.querySelector('.reader').hidden, at: new URLSearchParams(location.search).get('at') }))
  const stepBack = await readStep()
  await page.click('.reader-back')
  await landed()
  const viaBack = await atNow()
  await readStep()
  await page.click('.reader-close')
  await sleep(300)
  const viaClose = await atNow()
  await readStep()
  await page.keyboard.press('Escape')
  await sleep(300)
  const viaEsc = await atNow()
  check('in Requests, back goes to the endpoint it names; Close and Esc stay on the step', /← back to POST \/market\/\{id\}\/buy/.test(stepBack) && viaBack.reader && viaBack.at === 'backend.market.e1' && viaClose.reader && viaClose.at === 'backend.market.e1.s1' && viaEsc.reader && viaEsc.at === 'backend.market.e1.s1', JSON.stringify({ stepBack, viaBack, viaClose, viaEsc }))

  // A phone, with the pointer resting on the outline bar (which opens under it): search to a part
  // still names that part, because the bar frames as the bar it is at rest.
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await open('model=knights-of-darkness&at=devtools')
  await landed()
  // The outline, asked for from the bar, is the panel that names the place found.
  await page.evaluate(() => document.getElementById('outline').click())
  await page.evaluate(i => window.__spike.select(i), await page.evaluate(() => window.__spike.id('devtools')))
  await landed()
  await page.mouse.move(200, 820)
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('War')
  await sleep(300)
  await page.keyboard.press('Enter')
  await landed()
  await sleep(600)
  const phone = await page.evaluate(() => ({ in: new URLSearchParams(location.search).get('in'), panel: document.querySelector('#details h2')?.textContent }))
  check('on a phone, with the outline bar open under the pointer, search to a part names that part', phone.in === 'backend.military' && phone.panel === 'War', JSON.stringify(phone))
  await page.setViewport({ width: 1600, height: 1000 })
  await leafPlaceSurvivesReload()
} catch (e) {
  failed++
  console.log('FAIL', e.stack ?? e)
} finally {
  if (errors.length) { failed++; console.log('FAIL page errors', errors.slice(0, 5)) }
  await browser.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
