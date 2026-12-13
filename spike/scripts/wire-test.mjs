// Checks following a wire on this repo's own map: a click on the HTTP arrow between the viewer and
// its service splits it into its calls, a call opens on its two cited lines side by side, Esc and
// Back fold it up a step at a time to the same camera, a link reopens it, and a phone stacks it.
// Also: after a search, ] and Enter step from the selection's heading to what it uses; and a first
// visit's one question, followed on a desktop, a phone and at 200%.
// usage: node scripts/wire-test.mjs [outDir]   (dev server running)
import { launch } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv[2] ?? 'shots/wire'
const base = process.env.SPIKE_URL ?? 'http://localhost:5180/'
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

try {
  await open('model=zoom-in-architecture')
  await landed()
  // The arrow between Viewer and Viewer service, clicked where it is drawn.
  const point = await page.evaluate(() => {
    const s = window.__spike, a = s.id('viewer'), b = s.id('service')
    const r = s.renderer.router.route(a, b)
    if (!r || r.length < 4) return null
    // The middle of its longest stretch, in screen px.
    let best = 0, at = [0, 0]
    for (let j = 2; j < r.length; j += 2) { const d = Math.hypot(r[j] - r[j - 2], r[j + 1] - r[j - 1]); if (d > best) { best = d; at = [(r[j] + r[j - 2]) / 2, (r[j + 1] + r[j - 1]) / 2] } }
    return s.cam.toScreen(at[0], at[1])
  })
  check('the viewer and its service are joined by an arrow', !!point, JSON.stringify(point))
  const cam0 = (await state()).cam
  await page.mouse.click(point[0], point[1])
  await sleep(900)
  let st = await state()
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
  check('the camera is where the wire was opened', sameCam(st.cam, cam0), JSON.stringify([st.cam, cam0]))

  // Back reopens it as it was, a step at a time.
  await page.keyboard.press('Backspace')
  await sleep(1200)
  st = await state()
  check('Back reopens the calls', st.open && st.strands.length === 4, JSON.stringify(st))
  await page.goBack()
  await sleep(1200)
  st = await state()
  check('Back again reopens the call on its code', st.open && st.at.includes(nearLine), JSON.stringify(st))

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
      return { shown: !w.hidden, q: w.querySelector('.w-question')?.textContent, inside: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, reachable: !!hit && hit.closest('.follow') !== null }
    })
  }
  for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    const w = await firstVisit()
    check(`on ${label}, a first visit asks how the viewer talks to its service, inside the screen, Follow in reach`, w.shown && w.q === 'How does Viewer talk to Viewer service?' && w.inside && w.reachable, JSON.stringify(w))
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
    check(`on ${label}, Follow opens the link's 4 calls and puts the welcome away for good`, followed.open && followed.strands.length === 4 && !after.welcome && after.seen === '1', JSON.stringify({ strands: followed.strands, ...after }))
    await shot(`06-followed-${label.replace('%', 'pct')}`)
  }
  await page.setViewport({ width: 1440, height: 900 })
  await firstVisit()
  await page.click('#welcome .ok')
  await sleep(600)
  const freely = await page.evaluate(() => ({ welcome: !document.getElementById('welcome').hidden, wire: !!document.querySelector('.wire:not([hidden])'), seen: localStorage.getItem('zoom.introSeen') }))
  check('Explore freely puts the welcome away without opening anything', !freely.welcome && !freely.wire && freely.seen === '1', JSON.stringify(freely))

  check('no page errors', errors.length === 0, errors.join('\n'))
} finally {
  await browser.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
