// Checks following a wire on this repo's own map: a click on the HTTP arrow between the viewer and
// its service splits it into its calls, a call opens on its two cited lines side by side, Esc and
// Back fold it up a step at a time to the same camera, a link reopens it, and a phone stacks it.
// Also: after a search, ] and Enter step from the selection's heading to what it uses; and a first
// visit's one question, followed on a desktop, a phone and at 200%. On those three sizes a cited
// line reads whole, and with the Changed lens and an investigation up the open wire keeps its
// rectangle; the citation shown survives a reload and Back. A line importing many names offers them
// as a choice of their own, scrolling and filtered, that folds to one chip once one is chosen; a use
// opens on a line that uses its name, its import a later citation. The address names a citation by
// its line and what it says, so a link opens the same expression after it moved, and says so when it
// changed. Folding a wire lands on both its cards, named, and the route between, however far apart they stand,
// every bend and its label in view (Bigbank), and a linked relation folded on a desktop is framed again, as Changes frames it, when the window shrinks to 200%.
// usage: node scripts/wire-test.mjs [outDir]   (dev server running)
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { routeOf, routeScore, routeWords } from '../src/pairs.ts'
import { join } from 'node:path'
import { launch } from './browser.mjs'
import { writeIndex } from './store.mjs'

const outDir = process.argv[2] ?? 'shots/wire'
const base = process.env.SPIKE_URL ?? 'http://localhost:5180/'
// The sixth review's shadowing fixture is published under a name no developer's map has, and removed after.
const SHADOW = `zoom-wire-shadowing-${process.pid}`
const ROUTES = `zoom-wire-routes-${process.pid}`
// The call that reads a file's source, as the served map cites it: the line in code.ts that makes it.
const served = await (await fetch(new URL('models/zoom-in-architecture.json', base))).json()
const near = served.relations.find(r => /uploaded source/.test(r.title)).evidence.map(e => e.at).find(at => at.startsWith('spike/src/code.ts:'))
const nearLine = near.split(':').pop()
mkdirSync(outDir, { recursive: true })
const browser = await launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--window-size=1440,900', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1440, height: 900 },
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
  await page.evaluate(() => { try { localStorage.setItem('zoom.introSeen', '1') } catch { /* */ } })
  await page.goto(`${base}?${q}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await sleep(400)
}
const landed = async () => { await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 }); await sleep(300) }
const state = () => page.evaluate(() => {
  const w = document.querySelector('.wire')
  return {
    open: !!w && !w.hidden,
    strands: w ? [...w.querySelectorAll('.w-strand b')].map(b => b.textContent) : [],
    panes: w ? [...w.querySelectorAll('.w-where')].map(e => e.textContent) : [],
    at: w ? [...w.querySelectorAll('.w-at')].map(e => e.querySelector('i')?.textContent.trim()) : [],
    arrow: document.querySelector('#details .d-kind')?.textContent ?? '',
    cam: [window.__spike.cam.x, window.__spike.cam.y, window.__spike.cam.z],
    url: location.search,
  }
})
const sameCam = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 * Math.abs(a[0] || 1) + 1e-9 && Math.abs(a[1] - b[1]) < 1e-6 * Math.abs(a[1] || 1) + 1e-9 && Math.abs(a[2] / b[2] - 1) < 1e-6

// Folding a wire lands on a map that shows the relation: both its cards, each drawn as itself
// and mostly in the free frame, and the route between them, on a phone, at 200% and on a desktop.
// Opened from a link inside Viewer, and from the toolbar's Changes, the change, and its link followed.
const relationShown = (a = 'viewer.controls', b = 'viewer.investigations') => page.evaluate((a, b) => {
  const s = window.__spike, rd = s.renderer, f = s.freeFrames()[0]
  const share = r => { const iw = Math.max(0, Math.min(r[0] + r[2], f[2]) - Math.max(r[0], f[0])), ih = Math.max(0, Math.min(r[1] + r[3], f[3]) - Math.max(r[1], f[1])); return r[2] > 0 && r[3] > 0 ? (iw * ih) / (r[2] * r[3]) : 0 }
  // Named: its own title drawn on it, or a tag beside it with its name.
  const named = i => !!(rd.views[i]?.title?.visible || rd.views[i]?.title2?.visible || rd.tags?.some(t => t.text.visible && t.text.text === s.tree.els[i].title))
  const ends = [a, b].map(id => { const i = s.id(id); return { id, itself: rd.rep(i) === i, named: named(i), share: +share(rd.screenRectOf(i)).toFixed(2) } })
  const route = rd.router.route(s.id(a), s.id(b)) ?? []
  let routeIn = route.length > 0
  for (let j = 0; j < route.length; j += 2) { const [x, y] = s.cam.toScreen(route[j], route[j + 1]); if (x < f[0] - 2 || x > f[2] + 2 || y < f[1] - 2 || y > f[3] + 2) routeIn = false }
  const w = document.querySelector('.wire')
  const title = id => s.tree.els[s.id(id)]?.title ?? id
  return { ends, routeIn, open: !!w && !w.hidden, arrow: document.querySelector('#details h2')?.textContent ?? '', titles: [title(a), title(b)] }
}, a, b)
const shown = r => !r.open && r.routeIn && r.ends.every(e => e.itself && e.named && e.share >= 0.9) && r.titles.every(t => r.arrow.includes(t))
try {
  await open('model=zoom-in-architecture')
  await landed()
  // The arrow between Viewer and Viewer service, clicked where it is drawn: the middle of its stretches,
  // longest first, in screen px. A stretch another drawn arrow shares opens the choice of arrows; that
  // choice is closed with Escape and the next stretch tried.
  const points = await page.evaluate(() => {
    const s = window.__spike, a = s.id('viewer'), b = s.id('service')
    const r = s.renderer.router.route(a, b)
    if (!r || r.length < 4) return []
    const out = []
    for (let j = 2; j < r.length; j += 2) out.push({ d: Math.hypot(r[j] - r[j - 2], r[j + 1] - r[j - 1]), at: s.cam.toScreen((r[j] + r[j - 2]) / 2, (r[j + 1] + r[j - 1]) / 2) })
    return out.sort((x, y) => y.d - x.d).map(x => x.at)
  })
  check('the viewer and its service are joined by an arrow', points.length > 0, JSON.stringify(points))
  const cam0 = (await state()).cam
  let st
  for (const point of points) {
    await page.mouse.click(point[0], point[1])
    await sleep(900)
    st = await state()
    if (st.arrow !== 'Arrows') break
    await page.keyboard.press('Escape')
    await sleep(500)
  }
  check('a click on the arrow splits it into its calls', st.open && st.strands.length === 4, JSON.stringify(st))
  check('the panel still holds the arrow', st.arrow === 'Arrow', st.arrow)
  check('the camera did not move', sameCam(st.cam, cam0), JSON.stringify([st.cam, cam0]))
  check('the address names the wire', /wire=(viewer~service|service~viewer)/.test(decodeURIComponent(st.url)), st.url)
  await shot('01-split')

  // A call: its two ends in code, the cited lines marked.
  const j = st.strands.findIndex(t => t.startsWith("reads a file's uploaded source"))
  check('the call that reads source is listed', j >= 0, JSON.stringify(st.strands))
  await page.evaluate(j => document.querySelectorAll('.wire .w-strand')[j].click(), j)
  // Each end's source arrives on its own request: wait for both, not a guess at how long that takes.
  await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length === 2, { timeout: 15000 }).catch(() => {})
  await sleep(600)
  st = await state()
  check('a call opens on the line that makes it and the line that answers it', st.panes[0]?.startsWith(near) && st.panes[1]?.startsWith('spike/vite.config.ts:107'), JSON.stringify(st.panes))
  check('both cited lines are marked', st.at.includes(nearLine) && st.at.includes('107'), JSON.stringify(st.at))
  // The panes settle after both sources arrive and the overlay is placed again: judge the settled layout.
  await page.waitForFunction(() => { const a = [...document.querySelectorAll('.wire .w-at')].map(e => e.getBoundingClientRect()); return a.length === 2 && Math.abs((a[0].top + a[0].bottom) / 2 - (a[1].top + a[1].bottom) / 2) < 4 }, { timeout: 5000 }).catch(() => {})
  const aligned = await page.evaluate(() => { const a = [...document.querySelectorAll('.wire .w-at')].map(e => e.getBoundingClientRect()); return a.length === 2 ? Math.abs((a[0].top + a[0].bottom) / 2 - (a[1].top + a[1].bottom) / 2) : 999 })
  check('the two cited lines sit on one level', aligned < 4, String(aligned))
  const wired = await page.evaluate(() => document.querySelector('.wire .w-one')?.getAttribute('d') ?? '')
  check('a wire is drawn between them', /^M[\d.]+,[\d.]+ C/.test(wired), wired)
  const covered = await page.evaluate(() => { const w = document.querySelector('.wire').getBoundingClientRect(), l = document.getElementById('arrows').getBoundingClientRect(); return l.width > 0 && l.left < w.right && l.right > w.left && l.top < w.bottom && l.bottom > w.top })
  check('the map’s arrow legend steps aside while the wire is open', !covered, String(covered))
  await shot('02-paired')

  // Read the file and come back: the reader opens over the wire, closing returns to it.
  await page.click('.wire .w-near .w-read')
  await sleep(1200)
  const reading = await page.evaluate(() => document.querySelector('.reader') && !document.querySelector('.reader').hidden)
  check('Read file opens the reader at the cited line', reading)
  await page.keyboard.press('Escape')
  await sleep(500)
  st = await state()
  check('closing the reader returns to the two ends of the call', st.open && st.panes.length === 2 && st.at.includes(nearLine), JSON.stringify(st))

  // Esc folds up a step at a time: the call, then the calls, then the arrow stays in the panel.
  await page.keyboard.press('Escape')
  await sleep(700)
  st = await state()
  check('Esc goes back to the calls', st.open && st.strands.length === 4, JSON.stringify(st))
  await page.keyboard.press('Escape')
  await sleep(900)
  st = await state()
  check('Esc again folds the wire into the map, the arrow still in the panel', !st.open && st.arrow === 'Arrow', JSON.stringify(st))
  const folded = await relationShown('viewer', 'service')
  check('folded, the map shows the relation: both cards, named, and the route between', shown(folded), JSON.stringify(folded))
  // Where the map did not show the relation when the wire opened (a route bending past the free frame), folding frames it;
  // folded again from there, where it already shows, the camera stays (checked below, after Back).
  const camFolded = st.cam

  // Back reopens it as it was, a step at a time.
  await page.keyboard.press('Backspace')
  await sleep(1200)
  st = await state()
  check('Back reopens the calls', st.open && st.strands.length === 4, JSON.stringify(st))
  await page.goBack()
  await sleep(1200)
  st = await state()
  check('Back again reopens the call on its code', st.open && st.at.includes(nearLine), JSON.stringify(st))
  await page.keyboard.press('Escape')
  await sleep(700)
  await page.keyboard.press('Escape')
  await sleep(900)
  st = await state()
  check('folded again where the map already shows the relation, the camera stays', !st.open && sameCam(st.cam, camFolded), JSON.stringify([st.cam, camFolded]))

  // A link opens the call itself.
  await open('model=zoom-in-architecture&wire=viewer~service&call=viewer.code.code~service.store~runtime')
  await sleep(1200)
  st = await state()
  check('a link opens the call on its two cited lines', st.open && st.at.includes(nearLine) && st.at.includes('107'), JSON.stringify(st))

  // A use in code: its far end is where the names it imports are declared.
  const use = await page.evaluate(async () => {
    const s = window.__spike
    for (let k = 0; k < s.tree.relKind.length; k++) {
      if (s.tree.relKind[k] !== 'code' || !s.tree.relTitles[k]) continue
      const a = s.tree.rels[k * 2], b = s.tree.rels[k * 2 + 1]
      if (!s.tree.els[a].metadata?.path || !s.tree.els[b].metadata?.path) continue
      return { a: s.tree.els[a].id, b: s.tree.els[b].id, names: s.tree.relTitles[k] }
    }
    return null
  })
  if (use) {
    await open(`model=zoom-in-architecture&wire=${use.a}~${use.b}&call=${use.a}~${use.b}~code`)
    await sleep(1500)
    st = await state()
    check(`a use opens on where ${use.b} declares what it imports`, st.open && /declares /.test(st.panes[1] ?? ''), JSON.stringify(st))
    await shot('03-use')
  }

  // A phone stacks the two ends, the wire running down between them.
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await open('model=zoom-in-architecture&wire=viewer~service&call=viewer.code.code~service.store~runtime')
  await sleep(1500)
  const stacked = await page.evaluate(() => { const p = [...document.querySelectorAll('.wire .w-pane')].map(e => e.getBoundingClientRect()); const w = document.querySelector('.wire').getBoundingClientRect(); return { narrow: document.querySelector('.wire').classList.contains('narrow'), below: p.length === 2 && p[1].top >= p[0].bottom - 1, inside: w.right <= innerWidth + 1 && w.left >= -1 } })
  check('a phone stacks the two ends inside the screen', stacked.narrow && stacked.below && stacked.inside, JSON.stringify(stacked))
  await shot('04-phone')
  await page.setViewport({ width: 1440, height: 900 })

  // After a search, ] steps from the selection's heading and Enter goes to the card stepped to.
  await open('model=zoom-in-architecture')
  await landed()
  await page.keyboard.press('/')
  await sleep(300)
  await page.keyboard.type('code.ts')
  await sleep(500)
  await page.keyboard.press('Enter')
  await landed()
  const before = await page.evaluate(() => window.__spike.tree.els[window.__spike.renderer.selected]?.id)
  await page.keyboard.press(']')
  await sleep(300)
  const target = await page.evaluate(() => window.__spike.renderer.target)
  await page.keyboard.press('Enter')
  await landed()
  const after = await page.evaluate(() => window.__spike.tree.els[window.__spike.renderer.selected]?.id)
  check('after a search, ] steps to what the file uses and Enter goes there', before === 'viewer.code.code' && target > 0 && after && after !== before, JSON.stringify({ before, target, after }))

  // A first visit asks one question about the best-cited link, and Follow answers it; on a phone and at 200% too.
  const firstVisit = async () => {
    await page.goto(`${base}?model=zoom-in-architecture`, { waitUntil: 'load' })
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
    await page.goto(`${base}?model=zoom-in-architecture`, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await sleep(1500)
    return page.evaluate(() => {
      const w = document.getElementById('welcome'), r = w.getBoundingClientRect(), b = w.querySelector('.follow')?.getBoundingClientRect()
      const hit = b && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      return { shown: !w.hidden, q: w.querySelector('.w-question')?.textContent, promise: w.querySelector('.w-promise')?.textContent, inside: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, reachable: !!hit && hit.closest('.follow') !== null }
    })
  }
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    const w = await firstVisit()
    check(`on ${label}, a first visit asks how the viewer talks to its service, inside the screen, Follow in reach`, w.shown && w.q === 'How does Viewer talk to Viewer service?' && w.inside && w.reachable, JSON.stringify(w))
    // Only calls are promised an answer: the files the service writes for the viewer are counted apart.
    check(`on ${label}, the welcome promises an answer only for its calls, the hand-offs counted apart`, w.promise === '2 HTTP calls and 2 hand-offs; follow a call to the line that makes it and the line that answers it.', w.promise)
    await shot(`05-first-${label.replace('%', 'pct')}`)
    await page.click('#welcome .follow')
    await sleep(1500)
    const followed = await state()
    const after = await page.evaluate(() => {
      const b = document.querySelector('.wire .w-strand')?.getBoundingClientRect()
      const hit = b && document.elementFromPoint(b.left + b.width / 2, Math.min(b.top + b.height / 2, innerHeight - 2))
      return { welcome: !document.getElementById('welcome').hidden, seen: localStorage.getItem('zoom.introSeen'), firstCallInReach: !!hit && hit.closest('.w-strand') !== null }
    })
    check(`on ${label}, the first call is in reach, not under the panel`, after.firstCallInReach, JSON.stringify(after))
    // The demonstration opens on a genuine request and its handler: the /source call leads, the hand-offs after the calls.
    const lead = await page.evaluate(() => [...document.querySelectorAll('.wire .w-strand')].map(b => ({ title: b.querySelector('b')?.textContent, pair: b.querySelector('.w-pair')?.textContent, hand: !!b.querySelector('.w-hand') })))
    check(`on ${label}, the first strand is the /source call from the code view to the service, both ends named, the hand-offs last`, lead[0]?.title === "reads a file's uploaded source (/source)" && lead[0].pair === 'code → store' && !lead[0].hand && !lead[1]?.hand && lead.slice(2).every(x => x.hand), JSON.stringify(lead))
    check(`on ${label}, Follow opens the link's 4 calls and puts the welcome away for good`, followed.open && followed.strands.length === 4 && !after.welcome && after.seen === '1', JSON.stringify({ strands: followed.strands, ...after }))
    await shot(`06-followed-${label.replace('%', 'pct')}`)
  }
  await page.setViewport({ width: 1440, height: 900 })
  await firstVisit()
  await page.click('#welcome .ok')
  await sleep(600)
  const freely = await page.evaluate(() => ({ welcome: !document.getElementById('welcome').hidden, wire: !!document.querySelector('.wire:not([hidden])'), seen: localStorage.getItem('zoom.introSeen') }))
  check('Explore freely puts the welcome away without opening anything', !freely.welcome && !freely.wire && freely.seen === '1', JSON.stringify(freely))

  // Each relation an arrow carries reads across its row: names on one or two lines, never a letter a line.
  const namesRead = () => page.evaluate(() => {
    const rows = [...document.querySelectorAll('#details .d-edge li .d-rel b')].filter(b => b.getClientRects().length)
    const bad = rows.map(b => { const r = b.getBoundingClientRect(), lh = parseFloat(getComputedStyle(b).lineHeight) || parseFloat(getComputedStyle(b).fontSize) * 1.3; return { t: b.textContent, w: Math.round(r.width), lines: Math.round(r.height / lh) } }).filter(x => x.lines > 2 || x.w < 120)
    return { rows: rows.length, bad: bad.slice(0, 4) }
  })
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&wire=viewer~service')
    await sleep(800)
    await page.keyboard.press('Escape')
    await sleep(900)
    const names = await namesRead()
    check(`on ${label}, the arrow's relations read on one or two lines each`, names.rows >= 4 && names.bad.length === 0, JSON.stringify(names))
    await shot(`07-arrow-names-${label.replace('%', 'pct')}`)
  }

  // Opened from the welcome, the call that reads a file's source shows both cited lines at once, settled, on every size.
  const citedInView = () => page.evaluate(() => [...document.querySelectorAll('.wire .w-pane')].map(p => {
    const at = p.querySelector('.w-at'), code = p.querySelector('.w-code')
    if (!at) return { side: p.className, at: false }
    const r = at.getBoundingClientRect(), c = code.getBoundingClientRect(), y = (r.top + r.bottom) / 2
    const hit = document.elementFromPoint(Math.min(r.left + 40, r.right - 2), y)
    return { side: p.className, at: true, line: at.querySelector('i')?.textContent.trim(), inCode: r.top >= c.top - 1 && r.bottom <= c.bottom + 1, onScreen: r.top >= 0 && r.bottom <= innerHeight, hit: !!hit && at.contains(hit) }
  }))
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await firstVisit()
    await page.click('#welcome .follow')
    await sleep(1500)
    const j = (await state()).strands.findIndex(t => t.startsWith("reads a file's uploaded source"))
    await page.evaluate(j => document.querySelectorAll('.wire .w-strand')[j].click(), j)
    await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length === 2, { timeout: 15000 }).catch(() => {})
    // While the reader's eyes arrive on the highlighted lines, the coach teaches in the wire's own head,
    // never in a toast over the evidence or its navigation; both lines read whole from the first moment.
    await sleep(700)
    const taught = await page.evaluate(() => {
      const t = document.querySelector('.toast'), shown = t?.classList.contains('show') && getComputedStyle(t).opacity !== '0', tr = t?.getBoundingClientRect()
      const meets = r => !!tr && r.left < tr.right && tr.left < r.right && r.top < tr.bottom && tr.top < r.bottom
      const lesson = document.querySelector('.wire .w-head .w-lesson')
      return {
        toast: shown ? t.textContent : '',
        overEvidence: !!shown && [...document.querySelectorAll('.wire .w-at, .wire .w-foot button, .wire .w-cites button, .wire .w-read')].some(e => meets(e.getBoundingClientRect())),
        lesson: lesson?.textContent ?? null, lessonInView: !!lesson && lesson.getBoundingClientRect().bottom <= document.querySelector('.wire .w-head').getBoundingClientRect().bottom + 1,
      }
    })
    const early = await citedInView()
    await shot(`08-taught-${label.replace('%', 'pct')}`)
    check(`on ${label}, the coach teaches the call in the wire's head, with no toast over the evidence, both lines whole`, !taught.toast && !taught.overEvidence && /^The call, and what answers it/.test(taught.lesson ?? '') && taught.lessonInView && early.length === 2 && early.every(x => x.at && x.inCode && x.onScreen && x.hit), JSON.stringify({ taught, early }))
    await sleep(2500)
    const seen = await citedInView()
    check(`on ${label}, both cited lines of the source call are in view without scrolling`, seen.length === 2 && seen.every(x => x.at && x.inCode && x.onScreen && x.hit), JSON.stringify(seen))
    await shot(`08-cited-${label.replace('%', 'pct')}`)
    // Both ends named on the trail, the caller and the handler; the handler's answer published whole, not one line.
    const said = await page.evaluate(() => ({ trail: document.querySelector('.wire .w-trail')?.textContent, heads: [...document.querySelectorAll('.wire .w-pane-head .w-kind')].map(e => e.textContent), handler: [...document.querySelectorAll('.wire .w-far .w-code > span')].map(e => e.querySelector('i')?.textContent.trim()).filter(Boolean) }))
    check(`on ${label}, the source call names its caller and its handler, and shows the handler's answer`, said.trail === 'Viewer code.ts:336── HTTP ──►Viewer service vite.config.ts:107'.replace('336', nearLine) && said.heads.join() === 'Calls from,Reaches' && said.handler.join() === '107,108,109,110,111,112,113,114', JSON.stringify(said))
  }

  // The store's models, written then fetched, read as a hand-off: a writer and a reader, never a call and its answer.
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&wire=viewer~service')
    await sleep(800)
    const k = await page.evaluate(() => [...document.querySelectorAll('.wire .w-strand b')].findIndex(b => b.textContent.startsWith('keeps models')))
    const tag = await page.evaluate(k => document.querySelectorAll('.wire .w-strand')[k]?.querySelector('.w-hand')?.textContent, k)
    await page.evaluate(k => document.querySelectorAll('.wire .w-strand')[k].click(), k)
    await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length === 2, { timeout: 15000 }).catch(() => {})
    await sleep(900)
    const hand = await page.evaluate(() => ({ back: document.querySelector('.wire .w-back')?.textContent, count: document.querySelector('.wire .w-count')?.textContent, steps: [...document.querySelectorAll('.wire .w-step')].map(b => b.textContent), trail: document.querySelector('.wire .w-trail')?.textContent, heads: [...document.querySelectorAll('.wire .w-pane-head .w-kind')].map(e => e.textContent), label: document.querySelector('.wire .w-label')?.textContent }))
    check(`on ${label}, the store's models read as a hand-off: written by the service, read by the viewer, over HTTP`, tag === 'Hand-off · models/*.json' && /^Viewer service store\.mjs:\d+── models\/\*\.json, read over HTTP ──►Viewer main\.ts:\d+$/.test(hand.trail) && hand.heads.join() === 'Writes,Reads' && hand.label === 'models/*.json', JSON.stringify({ tag, ...hand }))
    // Its place among the arrow's strands is counted as a strand, never as a call.
    check(`on ${label}, an open hand-off counts and steps strands, not calls`, hand.back === '← All 4 strands' && / · strand 3 of 4$/.test(hand.count) && hand.steps.join() === '‹ Previous strand,Next strand ›' && ![hand.back, hand.count, ...hand.steps].some(t => /\bcalls?\b/i.test(t)), JSON.stringify(hand))
    await shot(`09-handoff-${label.replace('%', 'pct')}`)
  }

  // A runtime strand steps through matched pairs: each request shown with the handler of its route (the
  // mapper's /upload, /maps, /published), each write of the store with the read of the same file, the
  // caller's side never the server's own registration; and the pair shown survives a reload.
  const pairShown = () => page.evaluate(() => {
    const side = k => {
      const p = document.querySelector(`.wire .w-${k}`), at = p?.querySelector('.w-at')
      return { where: p?.querySelector('.w-where')?.textContent ?? '', text: at ? at.textContent.slice((at.querySelector('i')?.textContent ?? '').length) : null }
    }
    return { near: side('near'), far: side('far'), of: document.querySelector('.wire .w-near .w-cites span')?.textContent ?? null, match: document.querySelector('.wire .w-match')?.textContent ?? '', label: document.querySelector('.wire .w-label')?.textContent ?? '', url: location.search }
  })
  const sameRoute = x => { const a = routeOf(x.near.text ?? ''), b = routeOf(x.far.text ?? ''); return !!a && !!b && routeScore(a, b) > 0 }
  const bothShown = () => page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length === 2, { timeout: 15000 }).catch(() => {})
  const strandPairs = async (q, title, n, nearFile, farFile, label) => {
    await open(q)
    await sleep(800)
    const k = await page.evaluate(t => [...document.querySelectorAll('.wire .w-strand b')].findIndex(b => b.textContent.startsWith(t)), title)
    await page.evaluate(k => document.querySelectorAll('.wire .w-strand')[k].click(), k)
    await bothShown()
    await sleep(700)
    const seen = []
    for (let j = 0; j < n; j++) {
      if (j) { await page.click('.wire .w-near .w-cites button:last-child'); await bothShown(); await sleep(500) }
      seen.push(await pairShown())
      await shot(`11-${label}-${title.split(' ')[0]}-${j + 1}`)
    }
    return { seen, ok: seen.every((x, j) => x.of === `${j + 1} of ${n}` && nearFile.test(x.near.where) && farFile.test(x.far.where) && /^Matched · /.test(x.match) && x.label !== 'unmatched' && sameRoute(x)) && new Set(seen.map(x => x.near.where + x.far.where)).size === n }
  }
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    const tag = label.replace('%', 'pct')
    const up = await strandPairs('model=zoom-in-architecture&wire=mapper~service', 'uploads bundles', 3, /^spike\/scripts\/zoom\.mjs:\d+$/, /^spike\/vite\.config\.ts:\d+$/, tag)
    check(`on ${label}, Mapper ↔ Viewer service steps request with handler: each of its 3 pairs names one route on both sides, the caller always zoom.mjs`, up.ok && up.seen.map(x => routeWords(routeOf(x.far.text))).join() === '/upload,/maps,/published', JSON.stringify(up.seen))
    // The third pair, reloaded from its address: the same request and the same handler.
    const last = up.seen.at(-1)
    await open(last.url.slice(1))
    await bothShown()
    await sleep(700)
    const again = await pairShown()
    check(`on ${label}, a pair reloaded from its address shows the same request and handler`, again.near.where === last.near.where && again.far.where === last.far.where && again.of === '3 of 3' && sameRoute(again), JSON.stringify({ last, again }))
    const hand = await strandPairs('model=zoom-in-architecture&wire=viewer~service', 'keeps models', 5, /^spike\/scripts\/store\.mjs:\d+$/, /^spike\/src\/main\.ts:\d+$/, tag)
    // The index write is read only as the index, a model write only as a model.
    const index = x => /index\.json/.test(x.near.text ?? '') === /index\.json/.test(x.far.text ?? '')
    check(`on ${label}, the model hand-off steps a write with the read of the same file: 5 pairs, never a model write with an index read`, hand.ok && hand.seen.every(index), JSON.stringify(hand.seen))
  }
  await page.setViewport({ width: 1440, height: 900 })

  // A phone: the wire's frame is the same however it is reached, and no strand runs through a label.
  const geometry = () => page.evaluate(() => {
    const w = document.querySelector('.wire'), r = w.getBoundingClientRect(), o = r
    const boxes = [...w.querySelectorAll('.w-strand')].map(b => b.getBoundingClientRect())
    let crossings = 0
    for (const p of w.querySelectorAll('.w-svg path.w-line')) {
      const len = p.getTotalLength()
      for (let s = 0; s <= 80; s++) {
        const pt = p.getPointAtLength(len * s / 80), x = pt.x + o.left, y = pt.y + o.top
        if (boxes.some(b => x > b.left + 3 && x < b.right - 3 && y > b.top + 3 && y < b.bottom - 3)) { crossings++; break }
      }
    }
    const f = w.querySelector('.w-foot'), fr = f.getBoundingClientRect(), hit = document.elementFromPoint(fr.left + parseFloat(getComputedStyle(f).paddingLeft) + 2, fr.top + fr.height / 2)
    return { frame: [r.left, r.top, r.width, r.height].map(Math.round), crossings, strands: boxes.length, screen: innerHeight, footClear: !!hit && w.contains(hit) }
  })
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await firstVisit()
  await page.click('#welcome .follow')
  await sleep(3200)
  const first = await geometry()
  await shot('09-phone-first')
  const k = (await state()).strands.findIndex(t => t.startsWith("reads a file's uploaded source"))
  await page.evaluate(j => document.querySelectorAll('.wire .w-strand')[j].click(), k)
  await sleep(1500)
  await page.click('#thumb-back')
  await sleep(1500)
  const again = await geometry()
  await shot('10-phone-back')
  check('on a phone, the calls fill the screen above the folded sheet', first.frame[3] > first.screen * 0.75, JSON.stringify(first))
  check('on a phone, the calls have the same frame on first open and after a call and Back', JSON.stringify(first.frame) === JSON.stringify(again.frame), JSON.stringify({ first: first.frame, again: again.frame }))
  check('on a phone, no strand runs through a call’s label or badges', first.strands === 4 && first.crossings === 0 && again.crossings === 0, JSON.stringify({ first, again }))
  check('on a phone, the thumb Back covers none of the wire’s footer', first.footClear && again.footClear, JSON.stringify({ first, again }))
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&wire=viewer~service')
    await sleep(1500)
    const g = await geometry()
    check(`on ${label}, no strand runs through a call’s label or badges`, g.strands === 4 && g.crossings === 0, JSON.stringify(g))
  }
  await page.setViewport({ width: 1440, height: 900 })

  // A pane with only the cited line uploaded offers no Read file: it could not succeed.
  await open('model=zoom-in-architecture&wire=service~viewer&call=viewer.code.code~service.store~runtime')
  await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length === 2, { timeout: 15000 }).catch(() => {})
  await sleep(600)
  const reads = await page.evaluate(() => [...document.querySelectorAll('.wire .w-pane')].map(p => ({ only: !!p.querySelector('.w-note'), read: !!p.querySelector('.w-read') && !p.querySelector('.w-read').hidden })))
  check('a pane with only its cited line uploaded offers no Read file; one with its file does', reads.length === 2 && reads.some(p => p.only) && reads.every(p => p.read === !p.only), JSON.stringify(reads))
  await shot('11-only-line')

  // A hand-written link in a sample is said to be hand-written, and its panes settle at once on the link itself.
  await open('model=bigbank&wire=customer~bigbank')
  await sleep(1200)
  const hand = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.wire .w-strand')].find(x => x.querySelector('b')?.textContent === 'Withdraws cash using')
    return b ? { tags: [...b.querySelectorAll('.w-prov')].map(x => x.textContent) } : null
  })
  check('a hand-written link is listed as written by hand, not scanned', !!hand && !hand.tags.includes('Scanned') && hand.tags.includes('Hand-written'), JSON.stringify(hand))
  const handPanes = async title => {
    await page.evaluate(t => [...document.querySelectorAll('.wire .w-strand')].find(x => x.querySelector('b')?.textContent === t)?.click(), title)
    await sleep(500)
    const p = await page.evaluate(() => ({ prov: [...document.querySelectorAll('.wire .w-foot .w-prov')].map(x => x.textContent), names: [...document.querySelectorAll('.wire .w-pane .w-name')].map(c => c.textContent), code: [...document.querySelectorAll('.wire .w-pane .w-code')].map(c => c.textContent), read: [...document.querySelectorAll('.wire .w-read')].filter(b => !b.hidden).length }))
    await page.keyboard.press('Escape')
    await sleep(700)
    return p
  }
  const atm = await handPanes('Withdraws cash using'), web = await handPanes('Visits bigbank.com using HTTPS')
  check('a hand-written link shows the link itself as its evidence: its sentence and its own endpoints, nothing to read', atm.names[1] === 'ATM' && /Withdraws cash using/.test(atm.code[0]) && /by hand/.test(atm.code[0]) && atm.read === 0 && !atm.prov.includes('Scanned') && !atm.code.some(t => /no line to show|Looking/.test(t)), JSON.stringify(atm))
  check('two hand-written links into one card read apart: ATM, then Web Application', web.names[1] === 'Web Application' && /Visits bigbank\.com using HTTPS/.test(web.code[0]) && JSON.stringify(web.code) !== JSON.stringify(atm.code), JSON.stringify({ atm, web }))
  await page.evaluate(() => [...document.querySelectorAll('.wire .w-strand')].find(x => x.querySelector('b')?.textContent === 'Withdraws cash using')?.click())
  await sleep(500)
  await shot('12-hand-written')

  // Each cited line reads whole where it is shown, on every size: every piece of its text inside its pane and the screen, nothing to scroll to.
  const citedWhole = () => page.evaluate(() => [...document.querySelectorAll('.wire .w-pane')].flatMap(p => {
    const at = p.querySelector('.w-at'), code = p.querySelector('.w-code')
    if (!at) return []
    const c = code.getBoundingClientRect(), range = document.createRange()
    range.selectNodeContents(at)
    const rects = [...range.getClientRects()].filter(r => r.width > 0)
    const cut = rects.filter(r => r.left < c.left - 1 || r.right > c.right + 1 || r.top < c.top - 1 || r.bottom > c.bottom + 1 || r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).length
    const last = rects.at(-1), hit = last && document.elementFromPoint(last.right - 2, (last.top + last.bottom) / 2)
    // What shows is the line as written: no reader tag ("call") glued to its end.
    const tags = [...at.querySelectorAll('b')].filter(b => b.getClientRects().length).map(b => b.textContent)
    return [{ where: p.querySelector('.w-where')?.textContent, cut, end: !!hit && at.contains(hit), scrolledAside: code.scrollLeft, tags }]
  }))
  const sizes = [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]
  for (const [label, vp] of sizes) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&wire=service~viewer&call=viewer.code.code~service.store~runtime')
    for (const step of ['first', 'next']) {
      if (step === 'next') await page.evaluate(() => [...document.querySelectorAll('.wire .w-step')].find(b => /Next/.test(b.textContent)).click())
      await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length >= 1, { timeout: 15000 }).catch(() => {})
      // The coach's toast has gone and the panes have settled.
      await sleep(3200)
      const whole = await citedWhole()
      check(`on ${label}, the ${step} call's cited lines read whole, nothing past the pane's edge`, whole.length >= 1 && whole.every(x => x.cut === 0 && x.end && x.scrolledAside === 0 && x.tags.length === 0), JSON.stringify(whole))
      await shot(`13-whole-${step}-${label.replace('%', 'pct')}`)
    }
  }

  // With the Changed lens and an investigation's path up, the open wire owns its rectangle: no legend or bar over it, its cited rows in view.
  const owned = () => page.evaluate(() => {
    const w = document.querySelector('.wire').getBoundingClientRect()
    const over = [...document.querySelectorAll('.lens-legend, #journey, #arrows')].filter(e => {
      if (!e.getClientRects().length) return false
      const r = e.getBoundingClientRect()
      return r.left < w.right && r.right > w.left && r.top < w.bottom && r.bottom > w.top
    }).map(e => e.id || e.className)
    const rows = [...document.querySelectorAll('.wire .w-pane')].map(p => {
      const at = p.querySelector('.w-at'), code = p.querySelector('.w-code')
      if (!at) return { at: false }
      const r = at.getBoundingClientRect(), c = code.getBoundingClientRect()
      const hit = document.elementFromPoint(Math.min(r.left + 40, r.right - 2), (r.top + Math.min(r.bottom, r.top + 20)) / 2)
      return { at: true, inCode: r.top >= c.top - 1 && r.bottom <= c.bottom + 1, hit: !!hit && at.contains(hit) }
    })
    return { over, rows }
  })
  for (const [label, vp] of sizes) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.investigations~viewer.model&call=viewer.investigations.investigate~viewer.model.changes~code')
    await page.waitForFunction(() => document.querySelector('.wire .w-near .w-at') && !document.querySelector('.wire .w-far .w-code')?.textContent.endsWith('…'), { timeout: 15000 }).catch(() => {})
    await sleep(3200)
    const o = await owned()
    // The far end of this import line is a related file, with no row of its own: every cited row there is, the caller's first.
    check(`on ${label}, with Changed on, no legend or bar stands over the open wire and its cited rows are in view`, o.over.length === 0 && o.rows.length === 2 && o.rows[0].at && o.rows.every(x => !x.at || (x.inCode && x.hit)), JSON.stringify(o))
    await shot(`14-changed-${label.replace('%', 'pct')}`)
  }
  await page.setViewport({ width: 1440, height: 900 })

  // The citation shown is part of the place: a reload and Back return to it.
  const cite = () => page.evaluate(() => ({ at: document.querySelector('.wire .w-near .w-cites span')?.textContent ?? null, where: document.querySelector('.wire .w-near .w-where')?.textContent ?? null, url: location.search }))
  await open('model=zoom-in-architecture&wire=viewer.investigations~viewer.model&call=viewer.investigations.investigate~viewer.model.changes~code')
  const total = Number((await cite()).at?.split(' of ')[1] ?? 0)
  check('the caller cites several lines', total >= 2, String(total))
  const fifth = Math.min(5, total)
  for (let n = 1; n < fifth; n++) { await page.click('.wire .w-near .w-cites button[aria-label="Next cited line"]'); await sleep(200) }
  await sleep(1000)
  const citedAt = await cite()
  check(`stepping to citation ${fifth} names it in the address`, citedAt.at === `${fifth} of ${total}` && /^\d+\.[0-9a-z]{4}~-$/.test(new URLSearchParams(citedAt.url).get('cite') ?? ''), JSON.stringify(citedAt))
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length >= 1, { timeout: 15000 }).catch(() => {})
  await sleep(1500)
  const reloaded = await cite()
  check(`a reload returns to citation ${fifth}`, reloaded.at === citedAt.at && reloaded.where === citedAt.where, JSON.stringify({ citedAt, reloaded }))
  await page.keyboard.press('Escape')
  await sleep(1200)
  const left = await page.evaluate(() => document.querySelector('.wire')?.hidden !== false || !document.querySelector('.wire .w-pane'))
  await page.goBack()
  await page.waitForFunction(() => document.querySelectorAll('.wire .w-at').length >= 1, { timeout: 15000 }).catch(() => {})
  await sleep(1500)
  const back = await cite()
  check(`the browser's Back from the folded wire returns to citation ${fifth}`, left && back.at === citedAt.at && back.where === citedAt.where, JSON.stringify({ left, citedAt, back }))

  // A trace-only store call says what the tests saw and that no source line makes it; no line-to-line wire.
  await open('model=knights-of-darkness&view=requests&wire=backend.kingdom.notifications.e1.s1~db&call=backend.kingdom.notifications.e1.s1~db~runtime')
  await sleep(1500)
  const traced = await page.evaluate(() => ({ code: [...document.querySelectorAll('.wire .w-pane .w-code')].map(c => c.textContent), firm: !!document.querySelector('.wire .w-one') }))
  check('a trace-only call says tests observed the store activity and the map has no source location, never that the other end’s line makes it', traced.code.length === 2 && /Tests observed/.test(traced.code[1]) && /no source location/.test(traced.code[1]) && !traced.code.some(t => /other end’s line/.test(t)) && !traced.firm, JSON.stringify(traced))
  await shot('13-trace-only')

  // The seventh review's 3.1 and 3.3: the dev tools' client call (`this.post(...)`, in a file no card of
  // the Requests view shows) is on the caller's side, and a Spring handler's route, split between the
  // class's @RequestMapping and the method's mapping, is one route: a single pair, the class line its context.
  for (const [q, near, far] of [
    ['in=backend.kingdom.e2&wire=devtools~backend.kingdom.e2.s1&call=devtools~backend.kingdom.e2.s1~runtime', 'acceptance/src/api/client.ts:219', 'POST /kingdom/build'],
    ['in=backend.kingdom.e1&wire=browser~backend.kingdom.e1.s1&call=browser~backend.kingdom.e1.s1~runtime', 'browser/src/api/endpoints.ts:83', 'GET /kingdom'],
  ]) {
    await open(`model=knights-of-darkness&view=requests&${q}`)
    await page.waitForFunction(() => document.querySelector('.wire .w-match'), { timeout: 15000 }).catch(() => {})
    await sleep(600)
    const got = await page.evaluate(() => ({
      near: document.querySelector('.wire .w-near .w-where')?.textContent, far: document.querySelector('.wire .w-far .w-where')?.textContent,
      under: document.querySelector('.wire .w-far .w-under')?.textContent ?? null, match: document.querySelector('.wire .w-match')?.textContent, pairs: !!document.querySelector('.wire .w-cites'),
    }))
    check(`Knights ${far}: the caller's own line ${near} faces the method's mapping, read under the class's @RequestMapping as one matched route, one pair`,
      got.near === near && /KingdomController\.java:(45|59)$/.test(got.far ?? '') && /^under line 34: @RequestMapping\("\/kingdom"\)$/.test(got.under ?? '') && got.match === `Matched · ${far}` && !got.pairs, JSON.stringify(got))
  }
  await shot('13-class-mapping')

  // A use's far end is the declaration of the name its selected caller line uses; where no one name is
  // established, a related file with the names to choose from, and no line-to-line wire.
  const settled = () => page.waitForFunction(() => { const f = document.querySelector('.wire .w-far .w-code, .wire .w-far .w-chooser'); return document.querySelector('.wire .w-near .w-at') && f && !/^Finding/.test(f.textContent) }, { timeout: 15000 }).then(() => sleep(400)).catch(() => {})
  const reach = () => page.evaluate(() => ({ caller: document.querySelector('.wire .w-near .w-where')?.textContent, far: document.querySelector('.wire .w-far .w-where')?.textContent, related: document.querySelector('.wire .w-far')?.classList.contains('w-related'), cands: [...document.querySelectorAll('.wire .w-far .w-cand')].map(b => b.textContent), firm: !!document.querySelector('.wire .w-one'), loose: !!document.querySelector('.wire .w-loose') }))
  // Where a file declares a name, read from the served source on its own.
  const declared = async (path, name) => (await (await fetch(new URL(`source/zoom-in-architecture?path=${encodeURIComponent(path)}`, base))).text()).replace(/\r/g, '').split('\n').findIndex(l => new RegExp(`^\\s*(export\\s+)?(async\\s+)?(function|const|let|interface|type|class)\\s+${name}\\b`).test(l)) + 1
  await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.investigations~viewer.model&call=viewer.investigations.investigate~viewer.model.changes~code')
  await settled()
  const seenUses = []
  // Every citation, round to the first again: each name's uses, then the import.
  for (let j = 0; j < 8; j++) {
    if (j) { await page.click('.wire .w-near .w-cites button:last-child'); await settled() }
    const r = await reach()
    if (j && r.caller === seenUses[0].caller) break
    seenUses.push(r)
  }
  await shot('14-use-per-line')
  // The caller lines, found in the served source as they read, not by numbers that move with the code.
  const lineOf = async (path, re) => (await (await fetch(new URL(`source/zoom-in-architecture?path=${encodeURIComponent(path)}`, base))).text()).replace(/\r/g, '').split('\n').findIndex(l => re.test(l)) + 1
  const inv = 'spike/src/investigate.ts'
  const want = Object.fromEntries([[await lineOf(inv, /\bChangeItem\[/), 'ChangeItem'], [await lineOf(inv, /= changeItems\(/), 'changeItems'], [await lineOf(inv, /\bsinceText\(/), 'sinceText'], [await lineOf(inv, /\bghostPairs\(items\)/), 'ghostPairs']])
  for (const [line, name] of Object.entries(want)) {
    const r = seenUses.find(u => u.caller === `spike/src/investigate.ts:${line}`), at = await declared('spike/src/changes.ts', name)
    check(`investigate.ts:${line} uses ${name}: its far end is changes.ts:${at}, wired line to line`, !!r && at > 0 && r.far === `spike/src/changes.ts:${at} · declares ${name}` && r.firm && !r.related, JSON.stringify(r))
  }
  const importAt = await lineOf(inv, /^import .* from '\.\/changes'/)
  const imports = seenUses.find(u => u.caller === `spike/src/investigate.ts:${importAt}`)
  check('a caller line that uses several of the names is a related file, its names to choose from, with no line-to-line wire', !!imports && imports.related && /Related file/.test(imports.far) && imports.cands.length > 1 && !imports.firm && imports.loose, JSON.stringify(imports))
  // Round again to the import line, the one that uses several names, and pick one of them.
  for (let j = 0; j < 6 && (await reach()).caller !== imports?.caller; j++) { await page.click('.wire .w-near .w-cites button:last-child'); await settled() }
  await shot('15-related-file')
  await page.evaluate(n => [...document.querySelectorAll('.wire .w-far .w-cand')].find(b => b.textContent === n)?.click(), imports?.cands[0])
  await settled()
  const picked = await reach()
  check('picking one of the names it uses shows that declaration, wired line to line', new RegExp(`declares ${imports?.cands[0]} · your pick$`).test(picked.far ?? '') && picked.firm, JSON.stringify(picked))
  await open('model=zoom-in-architecture&wire=viewer.shell.places~viewer.controls.logic&call=viewer.shell.places~viewer.controls.logic~code')
  await settled()
  const viewUse = []
  for (let j = 0; j < 3; j++) {
    if (j) { await page.click('.wire .w-near .w-cites button:last-child'); await settled() }
    viewUse.push(await reach())
  }
  const entryLine = await lineOf('spike/src/places.ts', /extends View\b/)
  const at31 = viewUse.find(u => u.caller === `spike/src/places.ts:${entryLine}`), viewAt = await declared('spike/src/controls/logic.ts', 'View')
  check(`places.ts:${entryLine} uses View: its far end is controls/logic.ts:${viewAt}, not same`, !!at31 && viewAt > 0 && at31.far === `spike/src/controls/logic.ts:${viewAt} · declares View` && at31.firm, JSON.stringify(viewUse))

  // The fifth review's false citation: ui.ts's `e.title.match(` (a string's own method) was cited first as
  // a use of logic.ts's match and wired to its declaration. The first citation is now a real call of the
  // imported match, wired to where logic.ts declares it, and no citation is a string's .match.
  await open('model=zoom-in-architecture&in=viewer.controls&wire=viewer.controls.ui~viewer.controls.logic&call=viewer.controls.ui~viewer.controls.logic~code')
  await settled()
  const uiSrc = (await (await fetch(new URL(`source/zoom-in-architecture?path=${encodeURIComponent('spike/src/controls/ui.ts')}`, base))).text()).replace(/\r/g, '').split('\n')
  const uiLine = w => uiSrc[Number(w?.match(/^spike\/src\/controls\/ui\.ts:(\d+)$/)?.[1]) - 1] ?? ''
  const matchAt = await declared('spike/src/controls/logic.ts', 'match')
  const uiCites = [await reach()]
  await shot('16-ui-logic-first')
  for (let j = 1; j < 8; j++) {
    await page.click('.wire .w-near .w-cites button:last-child'); await settled()
    const r = await reach()
    if (r.caller === uiCites[0].caller) break
    uiCites.push(r)
  }
  const uiFirst = uiCites[0], firstText = uiLine(uiFirst.caller)
  // The first citation is a real call of a name ui.ts imports from logic.ts, wired to where logic.ts declares that name;
  // the call of the imported match is among them, wired to match's declaration.
  const callOf = (u, name) => new RegExp(`(^|[^.\\w$])${name}\\(`).test(uiLine(u.caller)) && new RegExp(`^spike/src/controls/logic\\.ts:\\d+ · declares ${name}$`).test(u.far ?? '') && u.firm
  const firstName = uiFirst.far?.match(/· declares (\w+)$/)?.[1] ?? ''
  check('UI → Logic leads with a real call of an imported name, wired to where logic.ts declares it', !!firstName && callOf(uiFirst, firstName), JSON.stringify({ uiFirst, firstText }))
  check('UI → Logic cites a real call of the imported match, wired to where logic.ts declares it', matchAt > 0 && uiCites.some(u => callOf(u, 'match') && u.far === `spike/src/controls/logic.ts:${matchAt} · declares match`), JSON.stringify(uiCites.map(u => [u.caller, u.far, uiLine(u.caller).trim()])))
  check('no UI → Logic citation is a string’s own .match', uiCites.length > 1 && uiCites.every(u => uiLine(u.caller) && !/\.match\(/.test(uiLine(u.caller))), JSON.stringify(uiCites.map(u => [u.caller, uiLine(u.caller).trim()])))

  // A line that imports many names: its far end's names are a choice of their own, in the room the
  // code would take, every name reachable by scrolling or a filter; chosen, they fold to one chip
  // and the declaration's line shows whole. On a desktop, a phone and at 200%.
  const nearAt = () => page.evaluate(() => document.querySelector('.wire .w-near .w-at')?.textContent ?? '')
  const toImportLine = async () => { for (let j = 0; j < 8 && !/^\s*\d+\s*import\b/.test(await nearAt()); j++) { await page.click('.wire .w-near .w-cites button:last-child'); await settled() } }
  const choice = () => page.evaluate(() => {
    const far = document.querySelector('.wire .w-far'), list = far?.querySelector('.w-choose-list'), cands = [...(far?.querySelectorAll('.w-cand') ?? [])]
    if (list) list.scrollTop = list.scrollHeight
    const lr = list?.getBoundingClientRect(), last = cands.at(-1)?.getBoundingClientRect()
    return { names: cands.map(b => b.textContent), list: lr && Math.round(lr.height), lastShows: !!(lr && last && last.top >= lr.top - 1 && last.bottom <= lr.bottom + 1 && last.bottom <= innerHeight && last.right <= innerWidth), filter: !!far?.querySelector('.w-filter'), chip: far?.querySelector('.w-chip')?.textContent ?? null }
  })
  const declShows = () => page.evaluate(() => {
    const far = document.querySelector('.wire .w-far'), pre = far?.querySelector('.w-code'), at = pre?.querySelector('.w-at')
    const p = pre?.getBoundingClientRect(), a = at?.getBoundingClientRect()
    return { where: far?.querySelector('.w-where')?.textContent, code: p && Math.round(p.height), shows: !!(p && a && a.top >= p.top - 1 && a.bottom <= p.bottom + 1 && a.top >= 0 && a.bottom <= innerHeight), chip: far?.querySelector('.w-chip')?.textContent ?? null, cands: far?.querySelectorAll('.w-cand').length ?? 0 }
  })
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer.shell&wire=viewer.shell.details~viewer.shell.endpoints&call=viewer.shell.details~viewer.shell.endpoints~code')
    await settled()
    await toImportLine()
    const many = await choice()
    check(`${label}: an import of ${many.names.length} names offers them all, the last one scrolled to in the choice's own room`, many.names.length >= 12 && many.filter && many.lastShows && many.list >= 40, JSON.stringify(many))
    await shot(`16-many-names-${label.replace('%', '')}`)
    await page.type('.wire .w-far .w-filter', 'mark')
    await sleep(200)
    const filtered = await choice()
    check(`${label}: the filter leaves the names that hold what is typed, those starting with it first`, JSON.stringify(filtered.names) === JSON.stringify(['Mark', 'Marks']), JSON.stringify(filtered.names))
    await page.evaluate(() => { const f = document.querySelector('.wire .w-far .w-filter'); f.value = ''; f.dispatchEvent(new Event('input')) })
    await page.evaluate(() => [...document.querySelectorAll('.wire .w-far .w-cand')].find(b => b.textContent === 'clientParts')?.click())
    await settled()
    const chosen = await declShows()
    check(`${label}: chosen, the names fold to one chip and the declaration's line shows in its code`, chosen.chip === 'clientParts' && chosen.cands === 0 && /declares clientParts · your pick$/.test(chosen.where ?? '') && chosen.shows, JSON.stringify(chosen))
    await shot(`17-many-chosen-${label.replace('%', '')}`)
    await page.click('.wire .w-far .w-chip')
    await sleep(300)
    const again = await page.evaluate(() => [...document.querySelectorAll('.wire .w-far .w-cand[aria-pressed="true"]')].map(b => b.textContent))
    await page.evaluate(() => [...document.querySelectorAll('.wire .w-far .w-cand')].find(b => b.textContent === 'Marks')?.click())
    await settled()
    const replaced = await declShows()
    check(`${label}: the chip opens the names again, the pick pressed, and another replaces it`, JSON.stringify(again) === '["clientParts"]' && replaced.chip === 'Marks' && /declares Marks · your pick$/.test(replaced.where ?? '') && replaced.shows, JSON.stringify({ again, replaced }))
  }
  await page.setViewport({ width: 1440, height: 900 })

  // A chosen name is part of the place: the address carries it, a reload and Back and Forward show it
  // again as the reader's pick, and a link naming one the line does not leave open drops it.
  const invModel = 'model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.investigations~viewer.model&call=viewer.investigations.investigate~viewer.model.changes~code'
  const pickedNow = async () => ({ ...(await declShows()), url: decodeURIComponent(await page.evaluate(() => location.search)) })
  const reloadSettled = async () => {
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await page.waitForFunction(() => document.querySelector('.wire .w-near .w-at'), { timeout: 15000 }).catch(() => {})
    await settled()
  }
  await open(invModel)
  await settled()
  await toImportLine()
  await page.evaluate(() => [...document.querySelectorAll('.wire .w-far .w-cand')].find(b => b.textContent === 'ChangeItem')?.click())
  await settled()
  const chose = await pickedNow()
  const importCite = /[?&]cite=(\d+\.[0-9a-z]{4})~-~ChangeItem(&|$)/.exec(chose.url)?.[1]
  check('a chosen name is in the address with the citation it was chosen on', !!importCite && /declares ChangeItem · your pick$/.test(chose.where ?? ''), JSON.stringify(chose))
  await page.reload({ waitUntil: 'load' })
  await reloadSettled()
  const reloadedPick = await pickedNow()
  check('a reload shows the chosen declaration again, still said to be your pick', /declares ChangeItem · your pick$/.test(reloadedPick.where ?? '') && reloadedPick.chip === 'ChangeItem' && reloadedPick.shows, JSON.stringify(reloadedPick))
  await shot('18-pick-reloaded')
  await page.keyboard.press('Escape')
  await sleep(900)
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('.wire .w-far .w-chip'), { timeout: 15000 }).catch(() => {})
  await settled()
  const backPick = await pickedNow()
  await page.goForward()
  await sleep(900)
  const forwardLeft = await page.evaluate(() => !document.querySelector('.wire:not([hidden]) .w-far .w-chip'))
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('.wire .w-far .w-chip'), { timeout: 15000 }).catch(() => {})
  await settled()
  const backAgain = await pickedNow()
  check('Back to the call shows the chosen name, Forward leaves it, Back again shows it', backPick.chip === 'ChangeItem' && /declares ChangeItem · your pick$/.test(backPick.where ?? '') && forwardLeft && backAgain.chip === 'ChangeItem', JSON.stringify({ backPick, forwardLeft, backAgain }))
  await open(`${invModel}&cite=${importCite}~-~NoSuchName`)
  await settled()
  const stale = await pickedNow()
  check('a link naming a name the call does not import opens on the open choice, and the address drops it', !stale.chip && /Related file/.test(stale.where ?? '') && !/NoSuchName/.test(stale.url) && new RegExp(`cite=${importCite}~-(&|$)`).test(stale.url), JSON.stringify(stale))
  // The line the call opens on (a use of one name), named with a name chosen: that line establishes its own.
  await open(invModel)
  await settled()
  const useCite = /[?&]cite=(\d+\.[0-9a-z]{4})~/.exec(await page.evaluate(() => location.search))?.[1]
  check('the call opens on a line other than the import, named by what it says', !!useCite && useCite !== importCite, String(useCite))
  await open(`${invModel}&cite=${useCite}~-~ChangeItem`)
  await settled()
  const settledName = await pickedNow()
  check('a link naming a name on a line that establishes its own drops the name', !settledName.chip && !/~ChangeItem/.test(settledName.url) && / · declares \w+$/.test(settledName.where ?? ''), JSON.stringify(settledName))

  // A use leads with a line that uses what it imports, the import kept as a later citation: Controls →
  // Investigations opens on rival's call, not its import, on a desktop, a phone and at 200%.
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.controls~viewer.investigations')
    await page.waitForFunction(() => document.querySelector('.wire .w-near .w-at'), { timeout: 15000 }).catch(() => {})
    await settled()
    const seen = [await nearAt()]
    const count = await page.evaluate(() => Number(/of (\d+)/.exec(document.querySelector('.wire .w-near .w-cites')?.textContent ?? '')?.[1] ?? 1))
    if (label === 'desktop') await shot('19-use-leads')
    for (let j = 1; j < count; j++) { await page.click('.wire .w-near .w-cites button:last-child'); await settled(); seen.push(await nearAt()) }
    check(`${label}: a use opens on a line that uses its name, its import a later citation`, /\brival\(/.test(seen[0]) && !/\bimport\b/.test(seen[0]) && seen.slice(1).some(l => /^\s*\d+\s*import\b.*\brival\b/.test(l)), JSON.stringify(seen))
  }
  await page.setViewport({ width: 1440, height: 900 })

  // A citation in the address is the evidence itself, not its place in the list: a link names rival's
  // call by what it says, so after the citations are reordered or the line moves (a link made when it
  // stood elsewhere) it opens that expression; a line no citation says any more is said to have
  // changed, never another shown silently; and a reload keeps each, on a desktop, a phone and at 200%.
  const rivalModel = 'model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.controls~viewer.investigations&call=viewer.controls.install~viewer.investigations.rank~code'
  const citedNow = () => page.evaluate(() => ({
    at: document.querySelector('.wire .w-near .w-at')?.textContent ?? '',
    where: document.querySelector('.wire .w-near .w-where')?.textContent ?? '',
    of: document.querySelector('.wire .w-near .w-cites span')?.textContent ?? null,
    changed: document.querySelector('.wire .w-near .w-changed')?.textContent ?? null,
    cite: new URLSearchParams(location.search).get('cite'),
  }))
  await open(rivalModel)
  await settled()
  const rivalAt = await citedNow()
  const [rivalLine, rivalMark] = (rivalAt.cite ?? '').split('~')[0].split('.')
  await toImportLine()
  const importCited = await citedNow()
  const [importLine, importMark] = (importCited.cite ?? '').split('~')[0].split('.')
  check('the address names rival’s call and the import by line and fingerprint, each its own', /\brival\(/.test(rivalAt.at) && /^\s*\d+\s*import\b/.test(importCited.at) && /^\d+$/.test(rivalLine) && /^[0-9a-z]{4}$/.test(rivalMark ?? '') && /^[0-9a-z]{4}$/.test(importMark ?? '') && rivalMark !== importMark, JSON.stringify({ rivalAt, importCited }))
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    const tag = label.replace('%', 'pct')
    // Made when rival's call stood 37 lines higher and later in the list: it opens rival's call where it stands now.
    const moved = `${Number(rivalLine) + 37}.${rivalMark}`
    await open(`${rivalModel}&cite=${moved}~-`)
    await settled()
    const found = await citedNow()
    await shot(`20-cite-moved-${tag}`)
    check(`${label}: a link to rival’s call made before the line moved opens rival’s call, not the import, says nothing changed, and the address names where it stands now`, found.at === rivalAt.at && found.where === rivalAt.where && !found.changed && found.cite === rivalAt.cite, JSON.stringify(found))
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await settled()
    const again = await citedNow()
    check(`${label}: a reload of it shows rival’s call again`, again.at === rivalAt.at && !again.changed, JSON.stringify(again))
    // The import named by what it says opens the import, wherever the list now puts it.
    await open(`${rivalModel}&cite=${importLine}.${importMark}~-`)
    await settled()
    const imp = await citedNow()
    check(`${label}: a link to the import opens the import, at its own place in the list`, imp.at === importCited.at && imp.of === importCited.of && !imp.changed, JSON.stringify(imp))
    // A line no citation says any more: said, the first shown in its place, the link's own words kept.
    const lost = `${rivalLine}.zzzz`
    await open(`${rivalModel}&cite=${lost}~-`)
    await settled()
    const gone = await citedNow()
    await shot(`20-cite-changed-${tag}`)
    const noteShows = await page.evaluate(() => { const n = document.querySelector('.wire .w-near .w-changed'); if (!n) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight })
    check(`${label}: a link whose line says something else now says its evidence changed, shows the first citation, and keeps its words`, /has changed since it was made/.test(gone.changed ?? '') && new RegExp(`line ${rivalLine} then`).test(gone.changed ?? '') && noteShows && gone.at === rivalAt.at && gone.cite === `${lost}~-`, JSON.stringify({ gone, noteShows }))
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await settled()
    const goneAgain = await citedNow()
    check(`${label}: a reload says so again`, /has changed/.test(goneAgain.changed ?? '') && goneAgain.cite === `${lost}~-`, JSON.stringify(goneAgain))
    // Stepping to another citation is the reader's own pick: the note goes and the address names that line.
    await page.click('.wire .w-near .w-cites button:last-child')
    await settled()
    const stepped = await citedNow()
    check(`${label}: stepping on drops the note and names the line shown`, !stepped.changed && /^\d+\.[0-9a-z]{4}~-$/.test(stepped.cite ?? '') && stepped.cite !== `${lost}~-`, JSON.stringify(stepped))
  }
  await page.setViewport({ width: 1440, height: 900 })

  for (const [label, vp] of [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['desktop', { width: 1440, height: 900 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.controls~viewer.investigations&call=viewer.controls.install~viewer.investigations.rank~code')
    await landed()
    await page.click('.wire .w-close')
    await sleep(700); await landed()
    const linked = await relationShown()
    await shot(`closed-relation-${label.replace('%', '')}`)
    check(`at ${label} closing a linked wire lands on both its cards and the route between`, shown(linked), JSON.stringify(linked))
    // Cards at opposite corners of Viewer, too far apart for it to be open on a phone or at 200%: held open, both named.
    await open('model=zoom-in-architecture&in=viewer&wire=viewer.controls~viewer.rendering')
    await page.waitForFunction(() => { const w = document.querySelector('.wire'); return w && !w.hidden }, { timeout: 15000 })
    await sleep(500); await landed()
    await page.click('.wire .w-close')
    await sleep(700); await landed()
    const corners = await relationShown('viewer.controls', 'viewer.rendering')
    await shot(`closed-corners-${label.replace('%', '')}`)
    check(`at ${label} closing a wire between opposite corners of a part lands on both cards, named, and the route`, shown(corners), JSON.stringify(corners))
    // A file in Mapper and one in Viewer: too small to carry their names where both fit, so each is outlined and tagged.
    await open('model=zoom-in-architecture&in=mapper&wire=mapper.publish.extractLikec4~viewer.shell.main')
    await page.waitForFunction(() => { const w = document.querySelector('.wire'); return w && !w.hidden }, { timeout: 15000 })
    await sleep(500); await landed()
    await page.click('.wire .w-close')
    await sleep(700); await landed()
    const apart = await relationShown('mapper.publish.extractLikec4', 'viewer.shell.main')
    await shot(`closed-apart-${label.replace('%', '')}`)
    check(`at ${label} closing a wire between files of two apps lands on both, named, and the route`, shown(apart), JSON.stringify(apart))
    if (label === 'desktop') continue
    await open('model=zoom-in-architecture')
    await landed()
    await page.evaluate(() => { if (document.getElementById('more-menu')?.contains(document.getElementById('changes'))) document.getElementById('more-btn').click() })
    await page.click('#changes')
    await sleep(500)
    // What changed is measured against the server's last upload, so take the first change listed whose ends are cards of this map.
    const picked = await page.evaluate(() => { const s = window.__spike, byTitle = t => s.tree.els.find(e => e.title === t.trim())?.id
      for (const b of document.querySelectorAll('#details .d-changes button')) { const m = /^(.+?) → (.+?)$/.exec(b.textContent.trim()); const ends = m && [byTitle(m[1]), byTitle(m[2])]; if (ends?.every(Boolean)) { b.click(); return ends } }
      return null })
    await sleep(400); await landed()
    await page.evaluate(() => document.querySelector('#details .d-follow')?.click())
    await page.waitForFunction(() => { const w = document.querySelector('.wire'); return w && !w.hidden }, { timeout: 10000 })
    await sleep(500)
    await page.click('.wire .w-close')
    await sleep(700); await landed()
    const changed = picked ? await relationShown(...picked) : null
    await shot(`closed-change-${label.replace('%', '')}`)
    check(`at ${label} Changes, the change, its link followed and folded lands on both cards and the route`, !!picked && shown(changed), JSON.stringify({ picked, ...changed }))
  }

  // The reader is a place, and it owns the room it stands in. Read file on a call's far end, scroll:
  // the address names the file and line. Back closes the reader onto the same call, focus on the
  // Read file that opened it; Forward opens it again at the line left; Esc puts it down the way Back
  // does, so Back after it does not open it again. Short of the full layout (a phone, 200%) the
  // reader takes the width and nothing of the evidence behind it shows or takes Tab.
  const readerState = () => page.evaluate(() => {
    const R = document.querySelector('.reader'), r = R.getBoundingClientRect(), shown = e => e.checkVisibility({ visibilityProperty: true })
    return {
      open: !R.hidden, width: Math.round(r.width), vw: innerWidth, line: Number(document.querySelector('.reader-where .rw-line')?.textContent.slice(1)), k: history.state?.k,
      file: new URLSearchParams(location.search).get('file'), call: new URLSearchParams(location.search).get('call'),
      reads: [...document.querySelectorAll('.w-read')].filter(shown).length, details: shown(document.getElementById('details')), journey: shown(document.getElementById('journey')),
      focus: document.activeElement?.closest('.w-pane')?.classList.contains('w-far') && document.activeElement.classList.contains('w-read') ? 'far read' : document.activeElement?.className,
    }
  })
  for (const [label, vp] of [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['desktop', { width: 1440, height: 900 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.controls~viewer.rendering&call=viewer.controls.install~viewer.rendering.leaf~code')
    await page.waitForFunction(() => { const b = document.querySelector('.wire .w-far .w-read'); return b && !b.hidden }, { timeout: 15000 })
    await sleep(500)
    const k0 = await page.evaluate(() => history.state?.k ?? 0)
    await page.click('.wire .w-far .w-read')
    await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 })
    await sleep(400)
    await page.evaluate(() => { document.querySelector('.reader-scroll').scrollTop += 440 })
    await sleep(600)
    const read = await readerState()
    const narrow = vp.width < 1100
    check(`at ${label} Read file opens the reader as a place: the address names the file and its line, the call stays`, read.open && read.file === 'spike/src/leaf.ts' && read.line > 24 && read.k === k0 + 1 && !!read.call, JSON.stringify(read))
    check(`at ${label} the reader owns its room: ${narrow ? 'the whole width, nothing of the evidence or the inspector behind it shown' : 'nothing of the wire behind it shown'}`, read.reads === 0 && !read.journey && (narrow ? read.width >= read.vw - 24 && !read.details : true), JSON.stringify(read))
    await shot(`reader-place-${label.replace('%', '')}`)
    await page.evaluate(() => history.back())
    await page.waitForFunction(() => document.querySelector('.reader').hidden, { timeout: 5000 }).catch(() => {})
    await sleep(600)
    const back = await readerState(), wired = await state()
    check(`at ${label} Back closes the reader onto the same call, focus on the Read file that opened it`, !back.open && back.file === null && back.call === read.call && wired.open && wired.panes.length === 2 && back.focus === 'far read' && back.reads === 2, JSON.stringify({ back, wired }))
    await shot(`reader-back-${label.replace('%', '')}`)
    await page.evaluate(() => history.forward())
    await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 10000 }).catch(() => {})
    await sleep(600)
    const fwd = await readerState()
    check(`at ${label} Forward opens the reader again at the line it was left on`, fwd.open && fwd.file === 'spike/src/leaf.ts' && Math.abs(fwd.line - read.line) <= 1, JSON.stringify({ fwd, left: read.line }))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.reader').hidden, { timeout: 5000 }).catch(() => {})
    await sleep(700)
    const esc = await readerState()
    check(`at ${label} Esc puts the reader down the way Back does: the entry it opened is left, focus on its Read file`, !esc.open && esc.k === k0 && esc.file === null && esc.focus === 'far read', JSON.stringify({ esc, k0 }))
  }
  // At 200% the reader opened from a declaration's citation replaces the evidence: no second Read file beside it.
  await page.setViewport({ width: 720, height: 450, deviceScaleFactor: 2 })
  await open('model=zoom-in-architecture&in=viewer.shell&wire=viewer.shell.details~viewer.shell.endpoints&call=viewer.shell.details~viewer.shell.endpoints~code&cite=6~1~clientParts')
  await page.waitForFunction(() => { const b = document.querySelector('.wire .w-far .w-read'); return b && !b.hidden }, { timeout: 15000 })
  await sleep(500)
  await page.click('.wire .w-far .w-read')
  await page.waitForFunction(() => !document.querySelector('.reader').hidden, { timeout: 15000 })
  await sleep(500)
  const far = await readerState()
  await shot('reader-far-200')
  check('at 200% the reader of a cited declaration takes the width and no Read file or inspector shows beside it', far.width >= far.vw - 24 && far.reads === 0 && !far.details, JSON.stringify(far))
  await page.setViewport({ width: 1440, height: 900 })

  // A link's relation folded where the map already shows it stays the camera's subject: the window
  // shrunk to 720 × 450 (200% at DPR 2, and at DPR 1) frames both cards again, as the toolbar's
  // Changes would, instead of leaving the camera at a zoom that shows neither (App shell and Model).
  const framingNow = (a, b) => page.evaluate((a, b) => { const s = window.__spike, f = s.frameCards([s.id(a), s.id(b)]); return { cam: [s.cam.x, s.cam.y, s.cam.z], f: [f.x, f.y, f.z], intent: s.intent.kind } }, a, b)
  for (const dpr of [2, 1]) {
    await page.setViewport({ width: 1440, height: 900 })
    await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.controls~viewer.rendering&call=viewer.controls.install~viewer.rendering.leaf~code')
    await page.waitForFunction(() => { const w = document.querySelector('.wire'); return w && !w.hidden }, { timeout: 15000 })
    await sleep(500); await landed()
    await page.click('.wire .w-close')
    await sleep(700); await landed()
    const wide = await relationShown('viewer.controls', 'viewer.rendering'), kept = await framingNow('viewer.controls', 'viewer.rendering')
    check(`a linked relation folded on a desktop is shown and kept as the camera's subject (DPR ${dpr})`, shown(wide) && kept.intent === 'cards', JSON.stringify({ wide, kept }))
    await page.setViewport({ width: 720, height: 450, deviceScaleFactor: dpr })
    await sleep(3000); await landed()
    const small = await relationShown('viewer.controls', 'viewer.rendering'), now = await framingNow('viewer.controls', 'viewer.rendering')
    await shot(`resized-link-dpr${dpr}`)
    check(`resized to 720 × 450 at DPR ${dpr}, the linked relation still shows both cards, named, and the route`, shown(small), JSON.stringify(small))
    check(`resized at DPR ${dpr}, the camera is where any way into the relation frames it`, sameCam(now.cam, now.f) || (Math.hypot(now.cam[0] - now.f[0], now.cam[1] - now.f[1]) * now.cam[2] < 1 && Math.abs(now.cam[2] / now.f[2] - 1) < 1e-3), JSON.stringify(now))
  }

  // A route whose bends stand beyond both cards (Bigbank: the customer and the bank, joined round
  // their left side) is framed whole with its label, not just its two ends, at every size.
  for (const [label, vp] of [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['desktop', { width: 1440, height: 900 }]]) {
    await page.setViewport(vp)
    await open('model=bigbank&wire=customer~bigbank&call=customer~bigbank.atm~code')
    await page.waitForFunction(() => { const w = document.querySelector('.wire'); return w && !w.hidden }, { timeout: 15000 })
    await sleep(500); await landed()
    await page.click('.wire .w-close')
    await sleep(700); await landed()
    const bank = await page.evaluate(() => {
      const s = window.__spike, rd = s.renderer, e = rd.edge, frames = s.freeFrames()
      if (!e) return null
      const route = rd.router.route(rd.rep(e.s), rd.rep(e.t)) ?? []
      const into = (x, y, m = 0) => frames.some(f => x >= f[0] + m && x <= f[2] - m && y >= f[1] + m && y <= f[3] - m)
      const out = []
      for (let j = 2; j + 3 < route.length; j += 2) { const [x, y] = s.cam.toScreen(route[j], route[j + 1]); if (!into(x, y, 4)) out.push(['bend', Math.round(x), Math.round(y)]) }
      for (let j = 0; j + 3 < route.length; j += 2) { const [x, y] = s.cam.toScreen((route[j] + route[j + 2]) / 2, (route[j + 1] + route[j + 3]) / 2); if (!into(x, y, 4)) out.push(['middle', Math.round(x), Math.round(y)]) }
      const lab = rd.labels.find(l => l.text.visible && /×7$/.test(l.text.text))
      const labIn = !!lab && frames.some(f => lab.bg.x >= f[0] && lab.bg.y >= f[1] && lab.bg.x + lab.bg.width <= f[2] && lab.bg.y + lab.bg.height <= f[3])
      return { ends: [s.tree.els[e.s].id, s.tree.els[e.t].id], bends: route.length / 2, out, label: lab?.text.text ?? null, labIn }
    })
    await shot(`bank-route-${label.replace('%', '')}`)
    // On a phone the route bends round the cards' left side and carries its ×7; wider screens lay them
    // side by side, a stub too short for a label (render.ts stretches), but a label drawn must be in view.
    const bent = label === 'phone'
    check(`at ${label} a folded Bigbank wire shows its route's every bend and its ×7 label`, !!bank && !bank.out.length && (bent ? bank.bends >= 3 && bank.labIn : bank.bends >= 2 && (bank.label == null || bank.labIn)), JSON.stringify(bank))
  }

  // Back from a call deep in a long list (the cycle's seventh, whichever call the code ranks there) returns focus to its own
  // strand, the list scrolled where it was left (or, where the frame came back shorter, just enough to
  // show it), not to the first at the top. At 200% and on a desktop.
  for (const [label, vp] of [['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['desktop', { width: 1440, height: 900 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer&wire=viewer.shell~viewer.controls&problem=cycle~viewer.controls~viewer.shell&whatif=1')
    await page.waitForFunction(() => document.activeElement?.matches('.wire .w-strand'), { timeout: 10000 })
    for (let k = 0; k < 6; k++) { await page.keyboard.press('ArrowDown'); await sleep(60) }
    const where = () => page.evaluate(() => {
      const a = document.activeElement, r = a.getBoundingClientRect(), boxes = [...document.querySelectorAll('.wire .w-body, .wire .w-strands')].map(e => e.getBoundingClientRect())
      return { at: [...document.querySelectorAll('.wire .w-strand')].indexOf(a), title: a.querySelector('b')?.textContent, shown: boxes.every(b => r.top >= b.top - 1 && r.bottom <= b.bottom + 1), scroll: [...document.querySelectorAll('.wire .w-body, .wire .w-strands')].map(e => e.scrollTop), room: [...document.querySelectorAll('.wire .w-body, .wire .w-strands')].map(e => e.clientHeight) }
    })
    const before = await where()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('.wire .w-body.paired'), { timeout: 10000 })
    await sleep(500)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.wire .w-body.split'), { timeout: 10000 })
    await sleep(500)
    const after = await where()
    await shot(`strand-back-${label.replace('%', '')}`)
    check(`at ${label} Esc from the seventh call returns focus to its strand, in view, the list scrolled as it was or just enough to show it`,
      before.at === 6 && !!before.title && after.at === 6 && after.title === before.title && after.shown && after.scroll.every((y, k) => Math.abs(y - before.scroll[k]) <= 2 || after.room[k] < before.room[k]), JSON.stringify({ before, after }))
  }
  await page.setViewport({ width: 1440, height: 900 })

  // The sixth review's shadowed names (finding 3.3), on its own fixture: in ui.js the method parameter
  // match and its call are local, line 7 calls the import; in client.py a comprehension binds its own
  // match, line 5 calls the import. Each leads with that genuine use, wired to the declaration, and no
  // shadowed line is cited. traced.py binds match again at module level, so its lines say the scan
  // could not tell: a related file to pick from, no line-to-line wire. On a desktop, a phone and at 200%.
  execFileSync(process.execPath, [join(import.meta.dirname, 'zoom.mjs'), 'publish', 'test/fixtures/shadowing', 'test/fixtures/shadowing-map.json', '--name', SHADOW, '--to', base], { encoding: 'utf8' })
  const cycle = async () => {
    const out = [await reach()]
    for (let j = 1; j < 6; j++) {
      await page.click('.wire .w-near .w-cites button:last-child'); await settled()
      const r = await reach()
      if (r.caller === out[0].caller) break
      out.push(r)
    }
    return out
  }
  await open(`model=${SHADOW}&in=web&wire=web.ui~web.logic&call=web.ui~web.logic~code`)
  await settled()
  await shot('shadow-js')
  const jsCites = await cycle()
  check('ui.js leads with line 7, the one call of the imported match, wired to where logic.js declares it; the shadowed lines 3 and 4 are not cited',
    jsCites[0].caller === 'web/ui.js:7' && jsCites[0].far === 'web/logic.js:1 · declares match' && jsCites[0].firm && JSON.stringify(jsCites.map(c => c.caller)) === '["web/ui.js:7","web/ui.js:1"]', JSON.stringify(jsCites))
  await open(`model=${SHADOW}&in=app&wire=app.client~app.rules&call=app.client~app.rules~code`)
  await settled()
  await shot('shadow-py')
  const pyCites = await cycle()
  check('client.py leads with line 5, after the comprehension, wired to where rules.py declares match',
    pyCites[0].caller === 'app/client.py:5' && pyCites[0].far === 'app/rules.py:1 · declares match' && pyCites[0].firm && JSON.stringify(pyCites.map(c => c.caller)) === '["app/client.py:5","app/client.py:1"]', JSON.stringify(pyCites))
  // The seventh review's (finding 3.7): a match statement and a case pattern's capture of match are syntax and a
  // binding of its own; line 10, under __main__, is the one call of the import.
  await open(`model=${SHADOW}&in=app&wire=app.patterns~app.rules&call=app.patterns~app.rules~code`)
  await settled()
  await shot('shadow-patterns')
  const patCites = await cycle()
  check('patterns.py leads with line 10, the call of the imported match, wired to where rules.py declares it; the match statement (4) and the case capture (5, 6) are not cited',
    patCites[0].caller === 'app/patterns.py:10' && patCites[0].far === 'app/rules.py:1 · declares match' && patCites[0].firm && JSON.stringify(patCites.map(c => c.caller)) === '["app/patterns.py:10","app/patterns.py:1"]', JSON.stringify(patCites))
  // The seventh review's routes (finding 3.2): a fetch that sets no method sends GET, so against a POST
  // handler of the same path it is a conflict; /admin/health against /health with nothing cited that
  // mounts it is only possible; /info matches. Only the match is wired line to line.
  execFileSync(process.execPath, [join(import.meta.dirname, 'zoom.mjs'), 'publish', 'test/fixtures/routes', 'test/fixtures/routes-map.json', '--name', ROUTES, '--to', base], { encoding: 'utf8' })
  await open(`model=${ROUTES}&wire=web~app&call=web.main~app.server~runtime`)
  await settled()
  await shot('routes-conflict')
  const routePairs = []
  for (let j = 0; j < 3; j++) {
    if (j) { await page.click('.wire .w-near .w-cites button:last-child'); await settled() }
    routePairs.push({ ...(await reach()), match: await page.evaluate(() => document.querySelector('.wire .w-match')?.textContent) })
  }
  check('a default GET against a POST handler is a conflict, an unmounted prefix a possible match, and only the agreeing route is matched and wired firm',
    JSON.stringify(routePairs.map(p => [p.caller, p.far, p.match, p.firm])) === JSON.stringify([
      ['web/main.js:2', 'app/server.py:6', 'Conflict · request GET /orders, handler POST /orders', false],
      ['web/main.js:3', 'app/server.py:11', 'Possible match · GET /admin/health', false],
      ['web/main.js:4', 'app/server.py:16', 'Matched · GET /info', true],
    ]), JSON.stringify(routePairs))
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open(`model=${SHADOW}&in=app&wire=app.traced~app.rules&call=app.traced~app.rules~code`)
    await settled()
    const r = await reach()
    const why = await page.evaluate(() => {
      const far = document.querySelector('.wire .w-far'), text = far?.querySelector('.w-chooser, .w-code')
      const t = text?.getBoundingClientRect()
      return { text: text?.textContent ?? '', shows: !!(t && t.top >= 0 && t.left >= 0 && t.right <= innerWidth + 1 && t.top < innerHeight) }
    })
    await shot(`shadow-unsure-${label.replace('%', '')}`)
    check(`at ${label} a line the scan could not settle opens as a related file that says so, with no line-to-line wire`,
      r.caller === 'app/traced.py:4' && r.related && /Related file/.test(r.far ?? '') && !r.firm && /could not tell/.test(why.text) && why.shows, JSON.stringify({ r, why }))
  }

  // With a wire open, and with the reader open over it, every Tab stop is what shows where it stands:
  // its centre hit-tests to itself, never to the wire's footer over the zoom buttons or the map under it.
  const tabStops = async n => {
    const bad = [], seen = new Set()
    for (let k = 0; k < n; k++) {
      await page.keyboard.press('Tab'); await sleep(30)
      const f = await page.evaluate(() => {
        const e = document.activeElement
        if (!e || e === document.body) return null
        const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y)
        const name = n => n ? `${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className).split(' ')[0]} ${(n.getAttribute('aria-label') || n.textContent || '').trim().slice(0, 24)}` : 'nothing'
        return { me: name(e), hit: name(h), ok: !!h && (h === e || e.contains(h)) }
      })
      if (!f) continue
      seen.add(f.me)
      if (!f.ok) bad.push(f)
    }
    return { stops: seen.size, bad }
  }
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&in=viewer&lens=changed&wire=viewer.controls~viewer.investigations&call=viewer.controls.install~viewer.investigations.rank~code')
    await sleep(1500)
    const wired = await tabStops(60)
    await shot(`tab-under-wire-${label.replace('%', '')}`)
    check(`at ${label} with a wire open every Tab stop hit-tests to itself (none under the wire)`, wired.stops > 3 && wired.bad.length === 0, JSON.stringify(wired))
    await page.evaluate(() => document.querySelector('.wire .w-read:not([hidden])').click())
    await sleep(1500)
    const read = await tabStops(40)
    check(`at ${label} with the reader open over the wire every Tab stop hit-tests to itself`, read.stops > 2 && read.bad.length === 0, JSON.stringify(read))
    await page.keyboard.press('Escape'); await sleep(600)
  }

  // Two calls between one pair, of one kind, made for different reasons (synthetic: Ledger Module →
  // Loyalty Validator; Knights: the browser's two account requests): the second one picked survives
  // a reload as itself, its title in the address; a link naming a strand that is not there says so
  // over the list, never opening another in its place.
  const opened = () => page.evaluate(() => {
    const w = document.querySelector('.wire')
    return {
      title: w?.querySelector('.w-body.paired') ? w.getAttribute('aria-label').replace(/: the code on both ends$/, '') : null,
      call: new URLSearchParams(location.search).get('call'),
      gone: w?.querySelector('.w-gone')?.textContent ?? null,
      changed: w ? w.querySelectorAll('.w-pane .w-changed').length : 0,
      strands: w ? w.querySelectorAll('.w-strand').length : 0,
      where: w ? [...w.querySelectorAll('.w-where')].map(e => e.textContent) : [],
    }
  })
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    for (const [name, q] of [['synthetic', 'model=synthetic&n=10000&in=n0.n0.n1.n5&wire=n0.n0.n1.n5.n2~n0.n0.n1.n5.n4'], ['knights', 'model=knights-of-darkness&view=requests&in=backend.auth.e1&wire=browser~backend.auth.e1.s1']]) {
      const tag = `twin-${name}-${label.replace('%', '')}`
      await open(q)
      await page.waitForFunction(() => document.querySelectorAll('.wire .w-strand').length >= 2, { timeout: 15000 })
      await page.focus('.wire .w-strand')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => document.querySelector('.wire .w-body.paired'), { timeout: 10000 })
      await sleep(1200)
      const before = await opened()
      await shot(tag)
      await page.reload({ waitUntil: 'load' })
      await page.waitForFunction(() => window.__spike?.ready && document.querySelector('.wire .w-body.paired'), { timeout: 60000 })
      await sleep(1500)
      const after = await opened()
      await shot(`${tag}-reload`)
      check(`at ${label} the second of two ${name} calls between one pair reopens as itself after a reload, named by its title, its evidence unchanged`,
        !!before.title && after.title === before.title && !!before.call && before.call.endsWith(`~${before.title}`) && after.call === before.call && after.changed === 0 && after.where.join() === before.where.join(), JSON.stringify({ before, after }))
      // The same address naming a strand this pair does not have: said, the list left to choose from.
      const missing = new URL(page.url())
      missing.searchParams.set('call', before.call.replace(/~[^~]*$/, '~a strand nobody made'))
      missing.searchParams.delete('cite')
      await page.goto(missing.href, { waitUntil: 'load' })
      await page.waitForFunction(() => window.__spike?.ready && document.querySelector('.wire .w-strand'), { timeout: 60000 })
      await sleep(800)
      const lost = await opened()
      await shot(`${tag}-gone`)
      check(`at ${label} a ${name} link naming a strand that is gone says so over the list, opens no other, and no evidence note stands in for it`,
        lost.title === null && lost.strands >= 2 && /“a strand nobody made”, is no longer between/.test(lost.gone ?? '') && lost.changed === 0 && lost.call === missing.searchParams.get('call'), JSON.stringify(lost))
    }
  }
  await page.setViewport({ width: 1440, height: 900 })

  check('no page errors', errors.length === 0, errors.join('\n'))
} finally {
  await browser.close()
  for (const name of [SHADOW, ROUTES]) {
    rmSync(join('imports', name), { recursive: true, force: true })
    for (const f of [`${name}.json`, `${name}.requests.json`]) rmSync(join('public/models', f), { force: true })
  }
  writeIndex()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
