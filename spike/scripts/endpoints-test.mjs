// Black-box checks that the map's surface comes first: every endpoint listed in one action from a
// cold map, in both views, grouped and filterable; search finds endpoints from any view; the default
// view states each part's endpoints and a controller what it serves; an endpoint is told by its
// effect; a feature meets its pages and endpoints; and the address and view switch keep the place
// and the request. On knights-of-darkness, whose Requests model is traced.
// usage: node scripts/endpoints-test.mjs [outDir]   (dev server running)
import { launch } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv[2] ?? 'shots/endpoints'
const base = process.env.SPIKE_URL ?? 'http://localhost:5180/'
mkdirSync(outDir, { recursive: true })
const browser = await launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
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
const map = 'model=knights-of-darkness'
const ready = async () => {
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await page.evaluate(() => { try { localStorage.setItem('zoom.introSeen', '1') } catch { /* */ } })
  // The Requests model beside the map arrives on its own: wait for the surface it gives.
  await page.waitForFunction(() => window.__spike.renderer.surface != null, { timeout: 10000 }).catch(() => {})
  await sleep(500)
}
// The outline, where the surface leads, is opened from the bar and stays until closed; a selection is kept.
const outlineOn = async () => { await page.evaluate(() => { const s = window.__spike, at = s.renderer.selected; document.getElementById('outline').click(); if (at > 0) s.select(at) }); await sleep(200) }
const open = async q => { await page.goto(`${base}?${q}`, { waitUntil: 'load' }); await ready(); await outlineOn() }
const landed = async () => { await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 }); await sleep(400) }
const selected = () => page.evaluate(() => { const s = window.__spike, i = s.renderer.selected; return i > 0 ? s.tree.els[i].id : null })
const query = () => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)))
const panel = () => page.evaluate(() => ({
  kind: document.querySelector('#details .d-kind')?.textContent, h2: document.querySelector('#details h2')?.textContent,
  text: document.getElementById('details').innerText,
  rows: [...document.querySelectorAll('#details .d-ep')].map(b => b.querySelector('b').textContent),
}))
/** The open feature's routes, "GET /vets", read from each row's method and path: its own, and the ones listed apart. */
const featureRoutes = () => page.evaluate(() => {
  const rows = sel => [...document.querySelectorAll(sel)].map(b => `${b.querySelector('.d-m').textContent} ${b.querySelector('b').textContent}`)
  return { own: rows('#details .d-serves:not(.d-shared) .d-ep'), shared: rows('#details .d-shared .d-ep') }
})
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/**
 * Opens a feature and waits for the lookup of which pages call which endpoints: the panel is drawn
 * again, for the last time, as that settles (its redraw was queued first).
 */
const showFeature = async name => {
  await page.evaluate(f => window.__spike.controls.feature(f), name)
  await page.evaluate(() => window.__spike.pageCalls().then(m => m.size))
  check(`the ${name} panel is open`, await page.evaluate(f => document.querySelector('#details h2')?.textContent === f, name))
}
const clickText = (sel, text) => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find(x => x.textContent.startsWith(text)); b?.click(); return !!b }, sel, text)
const crossed = async view => { await page.waitForFunction(v => (new URLSearchParams(location.search).get('view') ?? '') === v && window.__spike?.ready, { timeout: 60000 }, view); await ready(); await outlineOn() }

try {
  // 1. From a cold map, the API in one press: the welcome counts the endpoints and lists them all.
  await page.goto(`${base}?model=acme`, { waitUntil: 'load' })
  await page.evaluate(() => localStorage.clear())
  await page.goto(`${base}?${map}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready && document.querySelector('#welcome button.api'), { timeout: 60000 })
  const welcome = await page.evaluate(() => document.getElementById('welcome').textContent)
  check('the welcome counts apps, a database and the endpoints, with See the API', /2 apps, 1 database, 2 people, 1 system, 67 endpoints, 21 features/.test(welcome) && /See the API · 67/.test(welcome), welcome)
  await shot('01-welcome')
  await page.click('#welcome button.api')
  await sleep(300)
  const list = await panel()
  const groups = await page.evaluate(() => [...document.querySelectorAll('#details .d-group h3')].map(h => h.textContent))
  const sum = groups.reduce((a, g) => a + Number(g.split(' · ').pop()), 0)
  check('one press lists all 67 endpoints, grouped by resource with counts', list.h2 === 'Endpoints · 67' && list.rows.length === 67 && groups.length === 10 && sum === 67, JSON.stringify({ h2: list.h2, rows: list.rows.length, groups }))
  check('the list says what the tests saw and what the code marks', /63 of 67 seen in tests · 72 routes marked in code, 67 placed/.test(list.text), list.text.slice(0, 300))
  check('focus goes to the list\'s heading', await page.evaluate(() => document.activeElement === document.querySelector('#details h2')))
  await shot('02-endpoint-list')
  await page.click('#welcome .ok')

  // Method filters and Unseen.
  const chips = await page.evaluate(() => [...document.querySelectorAll('#details .d-filters button')].map(b => `${b.textContent}:${b.getAttribute('aria-pressed')}`))
  check('method filters and Unseen · 4 are offered, All pressed', chips[0] === 'All · 67:true' && chips.some(c => /^GET · \d+:false$/.test(c)) && chips.some(c => /^POST · \d+:false$/.test(c)) && chips.at(-1) === 'Unseen · 4:false', JSON.stringify(chips))
  await page.focus('#details .d-filters button.unseen')
  await page.keyboard.press('Enter')
  await sleep(200)
  const unseen = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#details .d-ep')].map(b => b.getAttribute('aria-label')), focus: document.activeElement?.textContent, pressed: document.querySelector('#details .d-filters button.unseen')?.getAttribute('aria-pressed') }))
  check('Unseen lists the four endpoints no test called, and keeps focus on its chip', unseen.rows.length === 4 && unseen.rows.every(r => r.includes(', not seen in tests')) && unseen.focus === 'Unseen · 4' && unseen.pressed === 'true', JSON.stringify(unseen))
  await clickText('#details .d-filters button', 'POST')
  await sleep(200)
  const post = await page.evaluate(() => [...document.querySelectorAll('#details .d-ep .d-m')].map(m => m.textContent))
  check('POST and Unseen together narrow to the untested POSTs', post.length === 3 && post.every(m => m === 'POST'), JSON.stringify(post))
  await page.type('#details input[type=search]', 'refresh')
  await sleep(200)
  check('words narrow the list further', JSON.stringify((await panel()).rows) === '["/auth/refresh"]', JSON.stringify((await panel()).rows))
  await page.keyboard.press('Escape')
  await sleep(100)
  check('Esc in the words clears them first', (await panel()).rows.length === 3)
  await page.keyboard.press('Escape')
  await sleep(200)
  // The outline was not asked for: the list goes and the map takes its room back.
  check('a second Esc puts the list down and the panel with it, focus on the map', await page.evaluate(() => document.getElementById('details').hidden && document.activeElement === document.querySelector('#stage canvas')))
  await page.evaluate(() => document.getElementById('outline').click())
  await sleep(200)
  check('the outline, opened from the bar, is the whole map’s',(await panel()).kind === 'Whole map')

  // Reachable from the default view: the whole map's outline leads with the surface.
  const outline = await page.evaluate(() => [...document.querySelectorAll('#details .d-surface button')].map(b => b.textContent))
  check('the whole map\'s panel offers Endpoints · 67 and Unseen · 4', outline.includes('Endpoints · 67') && outline.includes('Unseen · 4'), JSON.stringify(outline))

  // 4. The default view states the surface: the apps' cards and panels, a controller's Serves.
  const cards = await page.evaluate(() => { const s = window.__spike; return ['backend', 'browser', 'devtools', 'backend.market', 'backend.market.offers.marketController'].map(id => s.renderer.surface(s.id(id))) })
  check('cards state their surface: endpoints served, endpoints called, scheduled jobs and event handlers, a controller\'s routes', cards[0] === '67 endpoints · 1 scheduled job · 1 event handler' && /^calls \d+ endpoints$/.test(cards[1]) && /^calls \d+ endpoints$/.test(cards[2]) && /^\d+ endpoints$/.test(cards[3]) && cards[4] === 'serves 5 endpoints', JSON.stringify(cards))
  await page.evaluate(() => { const s = window.__spike; s.controls.goSelect(s.id('browser')) })
  await landed()
  const client = await page.evaluate(() => [...document.querySelectorAll('#details .d-surface button')].map(b => b.textContent))
  check('a client\'s panel says how many endpoints it calls, and lists them', client.some(b => /^Calls \d+ endpoints$/.test(b)), JSON.stringify(client))
  await open(`${map}&at=backend.market.offers.marketController`)
  await landed()
  const serves = await page.evaluate(() => {
    // Under the head's way in and its stat row (and a rank line), the panel's first section.
    const d = document.getElementById('details')
    let first = d.querySelector('.d-stats').nextElementSibling
    while (first?.classList.contains('d-rank')) first = first.nextElementSibling
    return { lead: first?.querySelector('h3')?.textContent, rows: [...first.querySelectorAll('.d-ep b')].map(b => b.textContent) }
  })
  check('a controller\'s panel leads with Serves, its routes in file order', serves.lead === 'Serves · 5' && serves.rows.join() === '/market/create,/market/allies,/market/{resource},/market/{id}/buy,/market/{id}/withdraw', JSON.stringify(serves))
  await shot('03-controller-serves')
  // A Serves row crosses to Requests, on that endpoint.
  await clickText('#details .d-serves .d-ep', 'POST/market/{id}/buy')
  await crossed('requests')
  check('a Serves row opens its endpoint in Requests', (await selected()) === 'backend.market.e1', String(await selected()))

  // 4. Effect first: takes, reads and writes, returns (the generic kept), called by; the steps folded.
  await landed()
  const buy = await page.evaluate(() => {
    const d = document.getElementById('details'), sec = c => d.querySelector(`.d-effect.${c}`)
    const steps = d.querySelector('.d-impl')
    return {
      order: [...d.querySelectorAll('section')].map(s => s.querySelector('h3, .d-more')?.textContent.split(' · ')[0]),
      takes: [...sec('takes').querySelectorAll('b')].map(b => b.textContent),
      writes: [...sec('data').querySelectorAll('li.writes')].map(li => li.textContent),
      code: sec('data').querySelector('.d-rel b')?.textContent, note: sec('data').querySelector('.d-note')?.textContent ?? '',
      returns: sec('returns').querySelector('b')?.textContent, statuses: sec('returns').querySelector('.d-sub')?.textContent,
      callers: [...sec('callers').querySelectorAll('.d-rel')].map(b => `${b.querySelector('b').textContent}|${b.querySelector('em')?.textContent ?? ''}`),
      folded: steps?.querySelector('.d-more').getAttribute('aria-expanded') === 'false' && steps.querySelector('div').hidden,
      seen: d.querySelector('p.d-seen')?.textContent, handler: d.querySelector('.d-handler')?.textContent,
    }
  })
  await shot('04-buy-effects')
  // The counts are the published trace's: KoD's simulation tests make a different number of calls
  // each run, so the expected text is read from the model the viewer was given, in its grouping.
  const traced = (await fetch(new URL('models/knights-of-darkness.requests.json', base)).then(r => r.json())).elements.find(e => e.id === 'backend.market.e1').metadata
  const grouped = s => s.replace(/\d+/g, n => Number(n).toLocaleString('en-US'))
  check('buy leads with takes, reads and writes, returns and callers, steps after', buy.order.slice(0, 5).join() === 'Takes,Reads and writes,Returns,Called by,Implementation steps', JSON.stringify(buy.order))
  check('buy takes its id from the path and the DTO it is sent', buy.takes.includes('id') && buy.takes.includes('BuyMarketOfferDto') && !buy.takes.includes('MarketPurchaseDto'), JSON.stringify(buy.takes))
  check('buy returns ActionResult<MarketPurchaseDto>, with the statuses the tests saw', buy.returns === 'ActionResult<MarketPurchaseDto>' && buy.statuses === `Statuses in tests: ${grouped(traced.statuses)}`, JSON.stringify(buy))
  check('buy names the tables it writes in tests, apart from the store call on its code path, and says they differ', buy.writes.some(w => w.startsWith('market_offer_entity') && w.endsWith('deletes, updates')) && buy.writes.length === 4 && buy.code === 'Game database' && /^4 of the 5 tables the tests saw are not on the code path the map follows \(market_offer_entity, market_transaction_entity, notification_entity, user_entity\)/.test(buy.note), JSON.stringify(buy))
  check('buy is called by the game client (outside the trace) and the development tools', buy.callers.some(c => c.startsWith('Game client|outside the trace')) && buy.callers.some(c => c.startsWith('Development tools|')), JSON.stringify(buy.callers))
  check('buy says it was seen in tests and who handles it; its steps are one expand away', buy.seen === `Seen in tests: ${grouped(traced.seen)} HTTP requests · ${grouped(traced.statuses)}` && buy.handler === 'Handled by MarketController.buyOffer' && buy.folded, JSON.stringify(buy))
  await clickText('#details .d-impl .d-more', 'Implementation steps')
  check('Implementation steps opens the request in order', await page.evaluate(() => !document.querySelector('.d-impl > div').hidden && document.querySelector('.d-impl .d-steps h3')?.textContent === 'The request, in order'))
  const response = await page.evaluate(() => { const s = window.__spike; return s.tree.els[s.id('backend.market.e1.response')].description })
  check('the response card keeps the generic type', response === 'Returns ActionResult<MarketPurchaseDto> as JSON.', response)
  // An endpoint no test called says so first.
  await page.evaluate(() => { const s = window.__spike; s.select(s.tree.els.findIndex(e => e.title === 'POST /config')) })
  await sleep(200)
  check('an endpoint no test called says so, in light red', await page.evaluate(() => getComputedStyle(document.querySelector('#details p.d-seen.none')).color === 'rgb(252, 165, 165)' && document.querySelector('#details p.d-seen.none')?.textContent.startsWith('Not seen in tests')))

  // 1 in Requests too: the list, a row selects its endpoint, and its panel leads back to the list.
  await page.evaluate(() => { window.__spike.controls.enterPlace(0) })
  await landed()
  await clickText('#details .d-surface button', 'Endpoints · 67')
  await sleep(200)
  await clickText('#details .d-filters button', 'GET')
  await clickText('#details .d-ep', 'GET/war/spy-reports')
  await landed()
  check('in Requests a row selects its endpoint', (await selected()) === (await page.evaluate(() => window.__spike.tree.els.find(e => e.title === 'GET /war/spy-reports').id)))
  await clickText('#details .d-back', '← Back to Endpoints')
  await sleep(200)
  check('the endpoint leads back to the list, filter kept', await page.evaluate(() => document.querySelector('#details h2').textContent === 'Endpoints · 67' && document.querySelector('#details .d-filters button[aria-pressed=true]').textContent.startsWith('GET')))

  // 2. Search: one file shown by many endpoints is one row, opening out into them.
  await page.keyboard.press('Escape')
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('KingdomRepository')
  await sleep(300)
  const shared = await page.evaluate(() => [...document.querySelectorAll('.palette .row')].map(r => `${r.querySelector('.kind').textContent}|${r.querySelector('b').textContent}`))
  check('search shows a shared file once, with how many places hold it', shared.filter(r => r.endsWith('|KingdomRepository')).length === 1 && /^file ×\d\d+\|KingdomRepository$/.test(shared.find(r => r.endsWith('|KingdomRepository'))), JSON.stringify(shared))
  await page.evaluate(() => [...document.querySelectorAll('.palette .row')].find(r => r.querySelector('b').textContent === 'KingdomRepository').click())
  await sleep(200)
  const out = await page.evaluate(() => ({ open: !document.querySelector('.palette').hidden, rows: [...document.querySelectorAll('.palette .row .sub')].map(s => s.textContent) }))
  check('picking it opens out into each endpoint it is a step of', out.open && out.rows.length > 20 && out.rows.slice(1).every(s => /^step \d+ of (GET|POST) /.test(s)), JSON.stringify(out).slice(0, 300))
  await shot('05-shared-file')
  await page.keyboard.press('Escape')

  // 2. Search from Architecture finds an endpoint by its words and crosses to it.
  await open(map)
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('endpoints')
  await sleep(300)
  check('"endpoints" offers the whole list first', await page.evaluate(() => document.querySelector('.palette .row b').textContent === 'Endpoints · 67'))
  await page.evaluate(() => { const i = document.querySelector('.palette input'); i.value = '' })
  await page.keyboard.type('buy')
  await sleep(300)
  const found = await page.evaluate(() => [...document.querySelectorAll('.palette .row')].map(r => `${r.querySelector('.kind').textContent}|${r.querySelector('b').textContent}`))
  check('search in Architecture finds the buy endpoints', found.includes('endpoint|POST /market/{id}/buy') && found.includes('endpoint|POST /kingdom/buy-land'), JSON.stringify(found))
  await shot('06-search-architecture')
  await page.evaluate(() => [...document.querySelectorAll('.palette .row')].find(r => r.querySelector('b').textContent === 'POST /market/{id}/buy').click())
  await crossed('requests')
  check('picking it opens Requests on that endpoint', (await selected()) === 'backend.market.e1', String(await selected()))

  // 5. A feature meets its pages, endpoints and data, nothing selected.
  await open(map)
  await page.evaluate(() => window.__spike.controls.feature('Market'))
  await landed()
  const feat = await page.evaluate(() => {
    const d = document.getElementById('details'), sec = c => [...d.querySelectorAll(`.${c} li`)].map(li => li.textContent)
    return { kind: d.querySelector('.d-kind').textContent, h2: d.querySelector('h2').textContent, pages: sec('d-pages'), endpoints: [...d.querySelectorAll('.d-serves .d-ep b')].map(b => b.textContent), data: sec('d-tables'), parts: sec('d-parts'), selected: window.__spike.renderer.selected }
  })
  await shot('07-feature')
  check('a feature shows its pages, its endpoints and the data they touch, nothing selected', feat.kind === 'Feature' && feat.h2 === 'Market' && feat.pages.join() === 'Market' && feat.endpoints.includes('/market/{id}/buy') && feat.endpoints.length === 5 && feat.data.some(t => t.startsWith('market_offer_entity')) && feat.parts.length > 0 && feat.selected === -1, JSON.stringify(feat))
  await page.keyboard.press('Escape')
  await sleep(200)
  check('Esc puts the feature down: the outline is back', await page.evaluate(() => document.getElementById('details').classList.contains('outline')))

  // 6. The address names the place and the selection together, and a reload restores both.
  await page.evaluate(() => { const s = window.__spike; s.controls.enterPlace(s.id('backend.market')) })
  await landed()
  await page.evaluate(() => { const s = window.__spike; s.select(s.id('backend.market.offers')) })
  await sleep(700)
  const q1 = await query()
  check('the address writes in= and at= together', q1.in === 'backend.market' && q1.at === 'backend.market.offers', JSON.stringify(q1))
  await page.reload({ waitUntil: 'load' })
  await ready()
  const back = await page.evaluate(() => { const s = window.__spike, p = s.renderer.breadcrumb(); return { sel: s.tree.els[s.renderer.selected]?.id, here: s.tree.els[p[p.length - 1]]?.id } })
  check('a reload frames the place and selects the selection', back.sel === 'backend.market.offers' && back.here === 'backend.market', JSON.stringify(back))

  // 6. Switching views keeps the request: a step of withdraw (in a file buy runs too) goes to Architecture and comes back to withdraw.
  await open(`${map}&view=requests`)
  const step = await page.evaluate(() => {
    const s = window.__spike, t = s.tree
    const ep = t.els.findIndex(e => e.title === 'POST /market/{id}/withdraw')
    const k = t.children[ep].find(c => t.els[c].title.endsWith('· MarketService'))
    s.controls.goSelect(k)
    return { id: t.els[k].id, ep: t.els[ep].id }
  })
  await landed()
  await sleep(400)
  const toArch = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Architecture').href)
  check('leaving Requests carries the file and the request', toArch.includes('file=backend/src/main/java/com/knightsofdarkness/web/market/MarketService.java') && toArch.includes(`req=${step.id}`), toArch)
  await page.goto(toArch, { waitUntil: 'load' })
  await ready()
  await sleep(400)
  check('Architecture selects the file and keeps the request in its address', /marketService$/.test(await selected()) && (await query()).req === step.id, JSON.stringify({ sel: await selected(), q: await query() }))
  const toReq = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Requests').href)
  await page.goto(toReq, { waitUntil: 'load' })
  await ready()
  check('switching back returns to the same step of withdraw, not of buy', (await selected()) === step.id, JSON.stringify({ sel: await selected(), want: step.id, toReq }))
  // A part crosses to the resource its handlers serve.
  await open(`${map}&at=backend.market`)
  await sleep(600)
  const part = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Requests').href)
  check('a part crosses to the resource of the endpoints it handles', new URL(part).searchParams.get('in') === 'backend.market', part)

  // Returning from Architecture comes back to the card left: the endpoint itself, or its response.
  for (const at of ['backend.market.e1', 'backend.market.e1.response']) {
    await open(`${map}&view=requests&at=${at}`)
    await sleep(500)
    await page.goto(await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Architecture').href), { waitUntil: 'load' })
    await ready()
    await sleep(500)
    await page.goto(await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Requests').href), { waitUntil: 'load' })
    await ready()
    check(`Requests → Architecture → Requests comes back to ${at}`, (await selected()) === at, String(await selected()))
  }

  // Takes reads the handler's parameters: what it is sent, apart from what it only builds for its reply.
  await open(`${map}&view=requests&at=backend.auth.e2`)
  await page.waitForFunction(() => /Also names/.test(document.querySelector('#details .d-effect.takes')?.textContent ?? ''), { timeout: 10000 }).catch(() => {})
  const auth = await page.evaluate(() => { const s = document.querySelector('#details .d-effect.takes'); return { taken: [...s.querySelectorAll('ul')[0].querySelectorAll('.d-rel')].map(b => b.innerText.replace(/\s+/g, ' ')), also: s.querySelectorAll('ul')[1]?.innerText ?? '' } })
  check('authenticate takes AuthRequestDto as its body and only names AuthResponseDto', auth.taken.some(t => t.startsWith('AuthRequestDto the request body')) && !auth.taken.some(t => t.startsWith('AuthResponseDto')) && auth.also.includes('AuthResponseDto'), JSON.stringify(auth))
  // The pages whose code calls buy, read from their source; each opens in Architecture.
  await open(`${map}&view=requests&at=backend.market.e1`)
  await page.waitForFunction(() => /Pages · /.test(document.querySelector('#details .d-effect.callers')?.textContent ?? ''), { timeout: 15000 }).catch(() => {})
  const callingPages = await page.evaluate(() => [...document.querySelectorAll('#details .d-effect.callers ul')].at(-1)?.innerText.split('\n').filter(t => !/calls this/.test(t) && t.trim() && t !== '←') ?? [])
  check('buy names both pages that call it: Market and Alliance', callingPages.includes('Market') && callingPages.includes('Alliance'), JSON.stringify(callingPages))
  await clickText('#details .d-effect.callers .d-rel', '←Market')
  await crossed('')
  check('a calling page opens in Architecture', (await selected()) === 'browser.pages.market', String(await selected()))

  // A type it returns can be what it is sent too: create takes the offer it answers with.
  await open(`${map}&view=requests`)
  const createId = await page.evaluate(() => window.__spike.tree.els.find(e => e.title === 'POST /market/create').id)
  await open(`${map}&view=requests&at=${createId}`)
  await page.waitForFunction(() => /^Takes · /.test(document.querySelector('#details .d-effect.takes h3')?.textContent ?? ''), { timeout: 10000 }).catch(() => {})
  const create = await page.evaluate(() => [...document.querySelector('#details .d-effect.takes ul').querySelectorAll('.d-rel')].map(b => b.innerText.replace(/\s+/g, ' ')))
  check('create takes MarketOfferDto as its body, though it also returns one', create.some(t => t.startsWith('MarketOfferDto the request body')), JSON.stringify(create))
  await open(`${map}&view=requests&at=backend.market.e1`)
  check('a table written and read counts as both', /In tests: writes 4 tables, reads 3/.test((await panel()).text), (await panel()).text.slice(0, 900))

  // The request as a journey under the bar: who calls it, its steps in order with their lines and stores, its response.
  const route = () => page.evaluate(() => {
    const j = document.getElementById('journey')
    return { shown: !j.hidden, kind: j.className, route: !!j.querySelector('.j-stops.j-route'), title: j.querySelector('.j-title')?.textContent, stops: [...j.querySelectorAll('.j-stop')].map(b => ({ tone: [...b.classList].find(c => c.startsWith('t-')), label: b.querySelector('.j-label').textContent, sub: b.querySelector('small')?.textContent ?? '' })), current: [...j.querySelectorAll('.j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step'), extra: j.querySelector('.j-extra')?.getAttribute('href') ?? null }
  })
  let jr = await route()
  const steps = jr.stops.filter(s => s.tone === 't-observed' || s.tone === 't-inferred')
  const want = await page.evaluate(() => { const s = window.__spike, t = s.tree, e = t.byId.get('backend.market.e1'); return { n: t.children[e].filter(c => t.els[c].metadata?.role === 'step').length, title: t.els[e].title } })
  check('a selected request puts its route on the journey bar, a step per stop in order', jr.shown && jr.kind === 'j-request' && jr.route && jr.title === want.title && steps.length === want.n && want.n > 0, JSON.stringify(jr))
  check('each step names its line, steps the tests ran set apart from steps read from code', steps.every(s => /line \d+/.test(s.sub)) && steps.some(s => s.tone === 't-observed'), JSON.stringify(steps))
  check('the route ends in its response, and starts with who calls it', /^Response/.test(jr.stops.at(-1).label) && jr.stops.some(s => s.sub === 'calls it'), JSON.stringify(jr.stops.map(s => s.label)))
  check('a store a step reaches is named on its stop', steps.some(s => / · .+/.test(s.sub)), JSON.stringify(steps.map(s => s.sub)))
  const at = jr.stops.findIndex(s => s.tone === 't-observed' || s.tone === 't-inferred')
  await page.evaluate(k => document.querySelectorAll('#journey .j-stop')[k].click(), at)
  await sleep(1200)
  const stepSel = await page.evaluate(() => { const s = window.__spike; return { role: s.tree.els[s.renderer.selected]?.metadata?.role, current: [...document.querySelectorAll('#journey .j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step') } })
  check('a step on the bar selects that step on the map and marks it current', stepSel.role === 'step' && stepSel.current === at, JSON.stringify(stepSel))
  await page.focus('#journey .j-next')
  await page.keyboard.press('Enter')
  await sleep(900)
  check('the bar’s → goes on to the next stop', (await route()).current === at + 1)
  // Back in Architecture, the route stays on the bar, drawn between the cards it passes, with a way back.
  const arch = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => !/view=requests/.test(a.href))?.href)
  await page.goto(arch, { waitUntil: 'load' })
  await ready()
  await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
  jr = await route()
  const drawn = await page.evaluate(() => window.__spike.inv.drawn.routes.length)
  check('switching to Architecture keeps the request’s route on the bar, current stop kept', jr.shown && jr.kind === 'j-request' && jr.title === want.title && jr.current === at + 1 && drawn > 0, JSON.stringify({ ...jr, drawn }))
  check('and offers Resume in Requests, back at that request', /view=requests/.test(jr.extra ?? '') && /at=backend\.market\.e1/.test(jr.extra ?? ''), jr.extra)
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await sleep(300)
  check('Esc leaves the route', !(await route()).shown)

  // A request relation cites its own call and handler, not every call its two files share: POST
  // /kingdom/build's strand from the game client opens on its POST call and its @PostMapping, and
  // every pair the cited-line arrows step through names /build, on a desktop, a phone and at 200%.
  const sizes = [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]
  const ends = () => page.evaluate(() => {
    const side = s => ({ at: document.querySelector(`.wire .w-${s} .w-at`)?.textContent ?? '', where: document.querySelector(`.wire .w-${s} .w-where`)?.textContent ?? '', of: document.querySelector(`.wire .w-${s} .w-cites span`)?.textContent ?? '1 of 1' })
    return { near: side('near'), far: side('far') }
  })
  const endsShown = () => page.waitForFunction(() => document.querySelector('.wire .w-near .w-at') && document.querySelector('.wire .w-far .w-at'), { timeout: 15000 }).then(() => sleep(300)).catch(() => {})
  for (const [label, vp] of sizes) {
    await page.setViewport(vp)
    await page.goto(`${base}?${map}&view=requests&in=backend.kingdom.e2&wire=browser~backend.kingdom.e2.s1&call=browser~backend.kingdom.e2.s1~runtime`, { waitUntil: 'load' })
    await ready()
    await endsShown()
    const first = await ends()
    await shot(`10-build-post-${label.replace('%', 'pct')}`)
    check(`${label}: POST /kingdom/build opens on its own POST call and its @PostMapping handler`, /post\("\/kingdom\/build"/.test(first.near.at) && /@PostMapping\("\/build"\)/.test(first.far.at), JSON.stringify(first))
    const count = s => Number(s.of.split(' of ')[1])
    const n = count(first.near), m = count(first.far), pairs = []
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < m; b++) {
        pairs.push(await ends())
        if (m > 1) { await page.click('.wire .w-far .w-cites button[aria-label="Next cited line"]'); await endsShown() }
      }
      if (n > 1) { await page.click('.wire .w-near .w-cites button[aria-label="Next cited line"]'); await endsShown() }
    }
    check(`${label}: every pair of cited lines it steps through names /build (${n} × ${m})`, n >= 1 && m >= 1 && n * m <= 4 && pairs.every(p => /\/build(?![\w-])/.test(p.near.at) && /\/build(?![\w-])/.test(p.far.at)), JSON.stringify({ n, m, pairs: pairs.map(p => [p.near.at.trim(), p.far.at.trim()]) }))
  }

  // GET /kingdom has two callers, each calling it on its own: the bar shows them as a fork, one
  // followed at a time, its steps counted with the path; Next goes from the caller into the handler,
  // never from one caller to the other, and no arrow joins them on the map. The caller chosen is
  // part of the place: a reload and Back keep it.
  const fork = () => page.evaluate(() => {
    const j = document.getElementById('journey'), s = window.__spike, id = i => s.tree.els[i]?.id
    const f = j.querySelector('.j-fork')
    return {
      shown: !j.hidden, title: j.querySelector('.j-title')?.textContent,
      options: f ? [...f.querySelectorAll('.j-stop, .j-alt')].map(b => `${b.classList.contains('j-stop') ? '*' : ''}${b.querySelector('.j-label').textContent}`) : null,
      stops: [...j.querySelectorAll('.j-stop')].map(b => b.querySelector('.j-label').textContent),
      current: [...j.querySelectorAll('.j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step'),
      pos: j.querySelector('.j-pos')?.textContent, sel: id(s.renderer.selected),
      routes: s.inv.drawn.routes.map(r => [id(r.a), id(r.b), !!r.ghost]),
      q: Object.fromEntries(new URLSearchParams(location.search)),
    }
  })
  const forkUp = () => page.waitForFunction(() => document.querySelector('#journey .j-fork'), { timeout: 15000 }).then(() => sleep(400)).catch(() => {})
  const next = async () => { await page.click('#journey .j-next'); await landed() }
  const joined = (rs, a, b) => rs.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
  for (const [label, vp] of sizes) {
    const tag = label.replace('%', 'pct')
    await page.setViewport(vp)
    await page.goto(`${base}?${map}&view=requests&at=backend.kingdom.e1`, { waitUntil: 'load' })
    await ready()
    await forkUp()
    const opened = await fork()
    const path = opened.stops.length - 1
    check(`${label}: GET /kingdom's two callers stand as alternatives on the bar, the step count one caller plus the path`, opened.title === 'GET /kingdom' && JSON.stringify(opened.options) === JSON.stringify(['*Game client', 'Development tools']) && opened.stops[0] === 'Game client' && !opened.stops.includes('Development tools') && path >= 1 && opened.pos === `${opened.stops.length} stops`, JSON.stringify(opened))
    await next()
    const onCaller = await fork()
    await next()
    const second = await fork()
    await shot(`11-callers-fork-${tag}`)
    check(`${label}: Next twice goes Game client, then into the handler, not to Development tools`, onCaller.sel === 'browser' && onCaller.current === 0 && second.current === 1 && second.sel === 'backend.kingdom.e1.s1' && /getKingdom/.test(second.stops[1]), JSON.stringify({ onCaller: [onCaller.sel, onCaller.current], second: [second.sel, second.current, second.stops[1]] }))
    check(`${label}: on the map no arrow joins the two callers; the one not followed only forks into the handler, dashed`, !joined(onCaller.routes, 'browser', 'devtools') && onCaller.routes.some(([a, b, g]) => a === 'browser' && b === 'backend.kingdom.e1.s1' && !g) && onCaller.routes.some(([a, b, g]) => a === 'devtools' && b === 'backend.kingdom.e1.s1' && g), JSON.stringify(onCaller.routes))
    // Development tools instead: chosen on the bar, then on into the handler; the address names it.
    await page.evaluate(() => document.querySelector('#journey .j-fork .j-alt').click())
    await landed()
    const dev = await fork()
    await next()
    const devStep = await fork()
    await shot(`12-callers-dev-${tag}`)
    check(`${label}: choosing Development tools follows the route from it, the other caller now the alternative`, dev.sel === 'devtools' && JSON.stringify(dev.options) === JSON.stringify(['Game client', '*Development tools']) && dev.current === 0 && devStep.current === 1 && devStep.stops.length === opened.stops.length && devStep.q.from === 'devtools' && !joined(dev.routes, 'browser', 'devtools'), JSON.stringify({ dev, devStep: devStep.q }))
    await page.reload({ waitUntil: 'load' })
    await ready()
    await forkUp()
    const reloaded = await fork()
    check(`${label}: a reload keeps Development tools as the caller followed, on the handler's stop`, reloaded.options?.[1] === '*Development tools' && reloaded.current === 1 && reloaded.sel === 'backend.kingdom.e1.s1', JSON.stringify(reloaded))
    await page.evaluate(() => document.querySelector('#stage canvas').focus())
    await page.goBack()
    await landed()
    const back1 = await fork()
    await page.goBack()
    await landed()
    const back2 = await fork()
    check(`${label}: Back returns to Development tools chosen, then to the handler followed from Game client`, back1.sel === 'devtools' && back1.options?.[1] === '*Development tools' && back2.sel === 'backend.kingdom.e1.s1' && back2.options?.[0] === '*Game client' && !back2.q.from?.includes('devtools'), JSON.stringify({ back1: [back1.sel, back1.options, back1.q], back2: [back2.sel, back2.options, back2.q] }))
  }
  await page.setViewport({ width: 1600, height: 1000 })

  // The seventh review (3.2): GET /auth/account's second caller, Development tools, is the map's say-so:
  // none of its cited lines makes the request. The bar's alternative and the details' Called by say so,
  // the row with that one tag, not stacked over the trace's.
  await page.goto(`${base}?${map}&view=requests&at=backend.auth.e1`, { waitUntil: 'load' })
  await ready()
  await forkUp()
  const account = await page.evaluate(() => {
    const j = document.getElementById('journey'), d = document.getElementById('details')
    const alt = j.querySelector('.j-fork .j-alt'), chosen = j.querySelector('.j-fork .j-stop')
    return {
      alt: [alt?.querySelector('.j-label')?.textContent, alt?.querySelector('small')?.textContent, [...(alt?.classList ?? [])].find(c => c.startsWith('t-'))],
      chosen: [chosen?.querySelector('.j-label')?.textContent, [...(chosen?.classList ?? [])].find(c => c.startsWith('t-'))],
      callers: [...d.querySelectorAll('.d-effect.callers .d-rel')].map(b => `${b.querySelector('b').textContent}|${[...b.querySelectorAll('em')].map(e => e.textContent).join('+')}`),
    }
  })
  await shot('11-caller-uncited')
  check('GET /auth/account: Development tools stands on the bar as mapped with no cited call, Game client as the caller it is', JSON.stringify(account.alt) === '["Development tools","mapped · no cited call","t-unsupported"]' && account.chosen[0] === 'Game client' && account.chosen[1] !== 't-unsupported', JSON.stringify(account))
  check('GET /auth/account: Called by tags Development tools "mapped · no cited call", one tag on the row', account.callers.includes('Development tools|mapped · no cited call') && account.callers.some(c => c.startsWith('Game client|') && !c.includes('no cited call')), JSON.stringify(account.callers))

  // The request being followed is part of the place: on its first stop, its caller (outside the
  // endpoint), the address names the request too, and a reload comes back to that stop on that
  // route, on a phone, at 200% and on a desktop. Switched to Architecture from there, the caller is
  // the subject there too, the stop current on the bar without picking it again, and Resume returns
  // to it (review six, 3.9: Resume went back to the endpoint's overview).
  await open(`${map}&view=requests`)
  const kingdom = await page.evaluate(() => window.__spike.tree.els.find(e => e.title === 'GET /kingdom')?.id)
  check('Requests has GET /kingdom', !!kingdom, String(kingdom))
  for (const [label, vp] of [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }], ['desktop', { width: 1440, height: 900 }]]) {
    const tag = label.replace('%', 'pct')
    await page.setViewport(vp)
    await open(`${map}&view=requests&at=${kingdom}`)
    await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
    await page.evaluate(() => document.querySelectorAll('#journey .j-stop')[0].click())
    await sleep(1200)
    const stop = { ...(await route()), q: await query(), sel: await selected() }
    await shot(`09-request-stop-${tag}`)
    check(`${label}: on the request's caller stop the address names the stop and the request`, stop.current === 0 && stop.q.at === stop.sel && stop.q.req === kingdom && stop.title === 'GET /kingdom', JSON.stringify(stop))
    await page.reload({ waitUntil: 'load' })
    await ready()
    await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
    await sleep(600)
    const again = { ...(await route()), q: await query(), sel: await selected() }
    await shot(`09-request-reloaded-${tag}`)
    check(`${label}: a reload comes back to that stop on GET /kingdom's route`, again.shown && again.title === 'GET /kingdom' && again.current === 0 && again.sel === stop.sel && again.stops.length === stop.stops.length && again.q.req === kingdom, JSON.stringify(again))
    // The view switch, as the reader takes it: the link once the page has brought it up to date.
    await page.waitForFunction(() => [...document.querySelectorAll('#views a')].find(a => !/view=requests/.test(a.href))?.href.includes('req='), { timeout: 30000 })
    const fromCaller = await page.evaluate(() => { const a = [...document.querySelectorAll('#views a')].find(a => !/view=requests/.test(a.href)); a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return a.href })
    const toArch = new URL(fromCaller).searchParams
    check(`${label}: switching to Architecture from the caller stop carries the request and the caller`, toArch.get('req') === kingdom && toArch.get('at') === stop.sel, fromCaller)
    await page.goto(fromCaller, { waitUntil: 'load' })
    await ready()
    await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
    await sleep(1200)
    const archBar = { ...(await route()), sel: await selected() }
    await shot(`09-request-architecture-${tag}`)
    const resume = archBar.extra, rq = resume ? new URL(resume, base).searchParams : null
    check(`${label}: Architecture keeps GET /kingdom on the bar on the caller's stop, unpicked, and Resume names that stop`, archBar.title === 'GET /kingdom' && archBar.current === 0 && archBar.sel === stop.sel && !!rq && rq.get('at') === stop.sel && rq.get('req') === kingdom, JSON.stringify({ title: archBar.title, current: archBar.current, sel: archBar.sel, resume }))
    await page.goto(new URL(resume, base).href, { waitUntil: 'load' })
    await ready()
    await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
    await sleep(600)
    const resumed = { ...(await route()), sel: await selected() }
    await shot(`09-request-resumed-${tag}`)
    check(`${label}: Resume opens GET /kingdom's route on the caller's stop it was left on`, resumed.title === 'GET /kingdom' && resumed.current === 0 && resumed.sel === stop.sel, JSON.stringify({ archBar: archBar.current, resumed: resumed.current, sel: resumed.sel, title: resumed.title }))
  }
  // The seventh review (3.2, 3.5): the caller chosen governs the drawing, the stops after it, Architecture,
  // Resume and a reload. Development tools chosen on GET /kingdom, at every stop of its route: the map
  // draws its arrow into the handler as the route and Game client's only as a dashed fork, Game client's
  // own arrows into the endpoint taken off; switched to Architecture the address and the bar keep
  // Development tools, and Resume and a reload come back to the same stop from it. Next goes on from there.
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(`${base}?${map}&view=requests&at=backend.kingdom.e1`, { waitUntil: 'load' })
  await ready()
  await forkUp()
  await page.evaluate(() => document.querySelector('#journey .j-fork .j-alt').click())
  await landed()
  const devStops = (await fork()).stops
  const mutedFrom = () => page.evaluate(() => { const s = window.__spike; return [...new Set([...(s.renderer.mute ?? [])].map(k => s.tree.els[s.tree.rels[k * 2]]?.id))] })
  const archLink = () => page.evaluate(() => { const a = [...document.querySelectorAll('#views a')].find(a => !/view=requests/.test(a.href)); a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return a.href })
  const devChosen = f => f.options?.[1] === '*Development tools'
  // An address names the caller once: as the stop itself on the caller's stop, as from= on every other.
  const namesDev = (q, k) => k === 0 ? q.get('at') === 'devtools' && !q.has('from') : q.get('from') === 'devtools'
  check('GET /kingdom from Development tools has a route of more than two stops to walk', devStops.length > 2, JSON.stringify(devStops))
  for (let k = 0; k < devStops.length; k++) {
    if (k) await next()
    const here = { ...(await fork()), muted: await mutedFrom() }
    await shot(`13-chosen-caller-${k}`)
    check(`stop ${k + 1} (${here.stops[k]}): Development tools followed, its arrow into the handler drawn as the route, Game client's dashed and its own arrows off the map`,
      devChosen(here) && here.current === k && namesDev(new URLSearchParams(here.q), k) &&
      here.routes.some(([a, b, g]) => a === 'devtools' && b === 'backend.kingdom.e1.s1' && !g) && here.routes.some(([a, b, g]) => a === 'browser' && b === 'backend.kingdom.e1.s1' && g) &&
      !here.routes.some(([a, b, g]) => a === 'browser' && !g) && JSON.stringify(here.muted) === '["browser"]', JSON.stringify(here))
    const toArch = await archLink()
    check(`stop ${k + 1}: switching to Architecture carries the caller chosen`, new URL(toArch).searchParams.get('from') === 'devtools', toArch)
    await page.goto(toArch, { waitUntil: 'load' })
    await ready()
    await forkUp()
    const arch = await fork()
    const resume = (await route()).extra
    await shot(`13-chosen-caller-${k}-architecture`)
    check(`stop ${k + 1}: Architecture follows GET /kingdom from Development tools, and Resume names it`, devChosen(arch) && arch.q.from === 'devtools' && !!resume && namesDev(new URL(resume, base).searchParams, k), JSON.stringify({ arch, resume }))
    await page.goto(new URL(resume, base).href, { waitUntil: 'load' })
    await ready()
    await forkUp()
    await landed()
    const back = await fork()
    check(`stop ${k + 1}: Resume comes back to ${here.stops[k]} followed from Development tools`, devChosen(back) && back.current === k && back.sel === here.sel, JSON.stringify({ back, was: here.sel }))
    await page.reload({ waitUntil: 'load' })
    await ready()
    await forkUp()
    await landed()
    const again = { ...(await fork()), muted: await mutedFrom() }
    check(`stop ${k + 1}: a reload keeps it, Game client's arrows still off the map`, devChosen(again) && again.current === k && again.sel === here.sel && JSON.stringify(again.muted) === '["browser"]', JSON.stringify(again))
  }
  await page.setViewport({ width: 1600, height: 1000 })
  // An upload from before a request's steps were marked (served here with the marks taken off) has
  // no route to draw: the bar says so where the stops would be, and how to get one, in both views.
  const unmarked = async req => {
    if (!req.url().includes('/models/knights-of-darkness.requests.json')) return req.continue()
    const m = await (await fetch(req.url())).json()
    for (const e of m.elements) if (e.metadata) { delete e.metadata.role; delete e.metadata.step }
    req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(m) })
  }
  await page.setRequestInterception(true)
  page.on('request', unmarked)
  try {
    await open(`${map}&view=requests&at=backend.market.e1`)
    await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
    const note = () => page.evaluate(() => { const j = document.getElementById('journey'); return { shown: !j.hidden, kind: j.className, title: j.querySelector('.j-title')?.textContent, note: j.querySelector('.j-note')?.textContent ?? '', stops: j.querySelectorAll('.j-stop').length, nav: j.querySelectorAll('.j-prev, .j-next').length } })
    let jn = await note()
    check('a request on an upload without step marks says on the journey bar that it has no route, and that publishing again with the current tool adds one', jn.shown && jn.kind === 'j-request' && jn.title === want.title && jn.stops === 0 && jn.nav === 0 && /does not mark a request's steps/.test(jn.note) && /older version of the tool/.test(jn.note) && /Publishing the map again with the current tool/.test(jn.note), JSON.stringify(jn))
    await shot('05b-unmarked-requests')
    const archOld = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => !/view=requests/.test(a.href))?.href)
    await page.goto(archOld, { waitUntil: 'load' })
    await ready()
    await page.waitForFunction(() => !document.getElementById('journey').hidden, { timeout: 15000 }).catch(() => {})
    jn = await note()
    check('switching to Architecture keeps saying why, with no route drawn', jn.shown && jn.title === want.title && /older version of the tool/.test(jn.note) && (await page.evaluate(() => window.__spike.inv.drawn.routes.length)) === 0, JSON.stringify(jn))
    await shot('05c-unmarked-architecture')
  } finally {
    page.off('request', unmarked)
    await page.setRequestInterception(false)
  }

  // A surface that arrives after a selection by keyboard is drawn, and focus stays on the heading.
  await page.setRequestInterception(true)
  const slow = r => { if (r.url().includes('knights-of-darkness.requests.json')) setTimeout(() => r.continue(), 2500); else r.continue() }
  page.on('request', slow)
  await page.goto(`${base}?${map}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await outlineOn()
  await page.evaluate(() => [...document.querySelectorAll('#details .d-outline button')].find(b => b.querySelector('b').textContent === 'Game server').focus())
  await page.keyboard.press('Enter')
  await sleep(3500)
  const late = await page.evaluate(() => ({ surface: [...document.querySelectorAll('#details .d-surface button')].map(b => b.textContent), focus: document.activeElement === document.querySelector('#details h2') }))
  check('a surface that arrives late reaches the open panel, focus kept on its heading', late.surface.includes('Endpoints · 67') && late.focus, JSON.stringify(late))
  page.off('request', slow)
  await page.setRequestInterception(false)

  // A client's pages are on its surface.
  await open(`${map}&at=browser`)
  check('the game client lists its pages (MonumentPanel is a piece of one)', await page.evaluate(() => [...document.querySelectorAll('#details .d-surface .d-more')].some(b => b.textContent === 'Pages · 14')))

  // A search's whole match list holds what the search matched.
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('post kingdom')
  await sleep(300)
  const more = await page.evaluate(() => [...document.querySelectorAll('.palette .row b')].map(b => b.textContent).find(t => /^All \d+ matching endpoints$/.test(t)))
  await page.evaluate(() => [...document.querySelectorAll('.palette .row')].find(r => /^All \d+ matching/.test(r.querySelector('b').textContent)).click())
  await sleep(300)
  check('"All N matching endpoints" lists those N', !!more && (await panel()).rows.length === Number(more.match(/\d+/)[0]), JSON.stringify({ more, rows: (await panel()).rows.length }))
  await page.keyboard.press('Escape')

  // Keyboard: an endpoint picked by search in Architecture opens in Requests with focus on its heading.
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('market buy')
  await sleep(300)
  await page.keyboard.press('Enter')
  await crossed('requests')
  check('an endpoint picked by keyboard opens with focus on its heading', await page.evaluate(() => document.activeElement === document.querySelector('#details h2')), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)))

  // A scheduled job shown from Requests opens its file in Architecture.
  await open(`${map}&view=requests`)
  // The other ways in come from the map's entry points, each naming what it starts; the browser's own timers are not among them.
  const ways = await page.evaluate(() => [...document.querySelectorAll('#details .d-surface .d-more')].map(b => `${b.textContent} = ${[...b.nextElementSibling.querySelectorAll('.cite')].map(c => c.textContent).join(', ')}`))
  check('the surface lists the entry points beyond HTTP by kind, each naming what it starts', JSON.stringify(ways) === JSON.stringify(['Scheduled jobs · 1 = BotClock · runBots:21', 'Message and event handlers · 1 = MaintenanceController · markReady:18', 'Starts at · 1 = GameApplication · main:20']), JSON.stringify(ways))
  await page.evaluate(() => { document.querySelector('#details .d-surface .d-more')?.click() })
  await clickText('#details .d-jobs .cite', 'BotClock')
  await crossed('')
  check('a scheduled job from Requests opens in Architecture', /botClock$/i.test(await selected() ?? ''), String(await selected()))

  // Older maps: every route, whole; their Serves name no line they do not know; a shared file's places differ.
  await open('model=petclinic')
  const pc = await page.evaluate(() => { [...document.querySelectorAll('#details .d-surface button')].find(b => b.textContent.startsWith('Endpoints')).click(); return [...document.querySelectorAll('#details .d-ep b')].map(b => b.textContent) })
  check('an older map lists every route, a shortened one whole', pc.length === 17 && pc.includes('/owners/{ownerId}/edit'), JSON.stringify(pc))
  await open('model=petclinic&at=petclinic.owners.ownerController')
  check('Serves names no line the map does not know', !/line 1\b/.test(await page.evaluate(() => document.querySelector('#details .d-serves').innerText)))
  await showFeature('Find owners')
  const fo = { pages: await page.evaluate(() => [...document.querySelectorAll('#details .d-pages li')].map(l => l.textContent)), eps: (await featureRoutes()).own }
  check('a feature on a shared controller gets the endpoints it names, and its templates as pages', fo.pages.length === 2 && !fo.eps.some(e => e.startsWith('POST /owners/new')) && fo.eps.some(e => e.startsWith('GET /owners/find')), JSON.stringify(fo))
  await showFeature('Owner information')
  const oi = await featureRoutes()
  check('a feature its words cannot place owns only the route that renders its page, and lists the controller\'s others apart', same(oi, { own: ['GET /owners/{ownerId}'], shared: ['GET /owners', 'GET /owners/find', 'GET /owners/new', 'POST /owners/new', 'GET /owners/{ownerId}/edit', 'POST /owners/{ownerId}/edit'] }), JSON.stringify(oi))
  // A route whose answer is a type the feature lists is its own: GET /vets returns Vets, which only Vets as JSON or XML carries.
  await showFeature('Vets as JSON or XML')
  const vj = await featureRoutes()
  await shot('09-feature-vets-json')
  check('Vets as JSON or XML owns GET /vets, the route that returns Vets, and leaves the vet list page\'s route apart', same(vj, { own: ['GET /vets'], shared: ['GET /vets.html'] }), JSON.stringify(vj))
  await showFeature('Veterinarians')
  const vl = await featureRoutes()
  check('Veterinarians keeps GET /vets.html, the route that renders its page, and leaves the JSON route apart', same(vl, { own: ['GET /vets.html'], shared: ['GET /vets'] }), JSON.stringify(vl))
  // An older map's handler with no line opens where it is declared.
  await open('model=petclinic&view=requests&at=petclinic.owners.ownerid.e2')
  await clickText('#details .d-handler .cite', 'OwnerController')
  await page.waitForFunction(() => !document.querySelector('.reader')?.hidden, { timeout: 15000 }).catch(() => {})
  await sleep(300)
  const where = await page.evaluate(() => document.querySelector('.reader-where')?.textContent ?? '')
  check('an older map\'s handler opens at its declaration, not line 1', /:(\d+)$/.test(where) && Number(where.split(':').pop()) > 1, where)
  await page.keyboard.press('Escape')
  await open('model=knights-of-darkness')
  await page.evaluate(() => window.__spike.controls.feature('Building plans'))
  await sleep(400)
  check('a helper module is no page', await page.evaluate(() => ![...document.querySelectorAll('#details .d-pages li')].some(l => l.textContent === 'plans')))
  await open('model=fastapi-template&at=web')
  const dash = await page.evaluate(() => [...document.querySelectorAll('#details .d-surface button')].map(b => b.textContent))
  check('an older map\'s client says what it calls and lists its route pages, not their layouts', dash.some(b => /^Calls \d+ endpoints?$/.test(b)) && dash.includes('login') && dash.includes('items') && !dash.includes('__root') && !dash.includes('_layout'), JSON.stringify(dash))
  await open('model=galaxy-wars')
  check('a person who builds and runs the system calls no endpoint', await page.evaluate(() => { const s = window.__spike; return s.renderer.surface(s.id('developer')) === '' }))
  // Words that tell a shared handler's routes apart give each feature its own; reset-password is
  // recovery's because its reset page calls it.
  for (const [f, want, not] of [['Login with JWT authentication', 'POST /api/v1/login/access-token', 'POST /api/v1/password-recovery/{email}'], ['Email-based password recovery', 'POST /api/v1/password-recovery/{email}', 'POST /api/v1/login/access-token'], ['Email-based password recovery', 'POST /api/v1/reset-password', 'POST /api/v1/login/test-token']]) {
    await open('model=fastapi-cold')
    await showFeature(f)
    const got = (await featureRoutes()).own
    check(`${f} gets ${want}, not ${not}`, got.includes(want) && !got.includes(not), JSON.stringify(got))
  }
  // A route word that joins the feature's words ("signup" for "Sign up") names it; the users file's other routes stay shared.
  await open('model=fastapi-cold')
  await showFeature('Sign up')
  const su = await featureRoutes()
  await shot('10-feature-sign-up')
  const users = ['GET /api/v1/users', 'POST /api/v1/users', 'GET /api/v1/users/me', 'PATCH /api/v1/users/me', 'DELETE /api/v1/users/me', 'PATCH /api/v1/users/me/password', 'POST /api/v1/users/signup', 'GET /api/v1/users/{user_id}', 'PATCH /api/v1/users/{user_id}', 'DELETE /api/v1/users/{user_id}']
  check('Sign up owns POST /api/v1/users/signup and only that; the users file\'s other routes are listed apart', same(su, { own: ['POST /api/v1/users/signup'], shared: users.filter(r => r !== 'POST /api/v1/users/signup') }), JSON.stringify(su))
  await showFeature('User settings')
  const us = await featureRoutes()
  check('User settings, whose words name every users route alike, claims none of them', same(us, { own: [], shared: users }), JSON.stringify(us))
  // A switch back before the Requests model arrives still returns to the card left.
  await open(`${map}&view=requests&at=backend.market.e1.response`)
  // The view links carry the request once the place is written: wait for that, not a fixed time.
  await page.waitForFunction(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Architecture')?.href.includes('req='), { timeout: 30000 })
  const toA = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Architecture').href)
  await page.setRequestInterception(true)
  const hold = r => { if (r.url().includes('knights-of-darkness.requests.json')) setTimeout(() => r.continue(), 4000); else r.continue() }
  page.on('request', hold)
  await page.goto(toA, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await sleep(600)
  const toR = await page.evaluate(() => [...document.querySelectorAll('#views a')].find(a => a.textContent === 'Requests').href)
  page.off('request', hold)
  await page.setRequestInterception(false)
  await page.goto(toR, { waitUntil: 'load' })
  await ready()
  check('a quick switch back returns to the response left', (await selected()) === 'backend.market.e1.response', JSON.stringify({ sel: await selected(), toR }))

  await open('model=petclinic&view=requests')
  await page.evaluate(() => document.querySelector('#stage canvas').focus())
  await page.keyboard.press('/')
  await page.keyboard.type('OwnerRepository')
  await sleep(300)
  await page.evaluate(() => [...document.querySelectorAll('.palette .row')].find(r => /^file ×/.test(r.querySelector('.kind').textContent))?.click())
  await sleep(200)
  const subs = await page.evaluate(() => [...document.querySelectorAll('.palette .row .sub')].slice(1).map(s => s.textContent))
  check('an older map\'s shared file opens out into places that say their route', subs.length > 2 && new Set(subs).size === subs.length && subs.every(s => /^step \d+ of (GET|POST) \//.test(s)), JSON.stringify(subs))
  await page.keyboard.press('Escape')
  await open('model=zoom-in-architecture')
  await page.evaluate(() => window.__spike.controls.feature('Map a repository'))
  await sleep(400)
  check('a map with no pages calls nothing a page', await page.evaluate(() => document.querySelector('#details .d-kind').textContent === 'Feature' && !document.querySelector('#details .d-pages')))

  // On a phone, See the API puts the welcome away so the list is in view.
  await page.setViewport({ width: 320, height: 568, isMobile: true, hasTouch: true })
  await page.evaluate(() => localStorage.clear())
  await page.goto(`${base}?${map}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready && document.querySelector('#welcome button.api'), { timeout: 60000 })
  await page.click('#welcome button.api')
  await sleep(500)
  const phone = await page.evaluate(() => {
    const top = el => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight && document.elementFromPoint(r.left + 10, r.top + r.height / 2)?.closest('#details') != null }
    return { welcome: document.getElementById('welcome').hidden, h2: top(document.querySelector('#details h2')), filters: top(document.querySelector('#details .d-filters')), row: top(document.querySelector('#details .d-ep')), focus: document.activeElement === document.querySelector('#details h2') }
  })
  await shot('08-phone-list')
  check('on a phone See the API shows the list clear of the welcome, its first route in view, focus on its heading', phone.welcome && phone.h2 && phone.filters && phone.row && phone.focus, JSON.stringify(phone))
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
