// Black-box checks of the Problems view: the outline's list, a problem's arrow and why it is listed,
// the warning mark on the map, ] and [ through problems, and where there are none.
// usage: node scripts/problems-test.mjs [outDir]   (dev server running; SPIKE_URL names it)
import { launch } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv[2] ?? 'shots/problems'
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
page.on('console', m => { if (m.type() === 'error' && !/404|Outdated Optimize Dep|dynamically imported module/.test(m.text())) errors.push(m.text()) })
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('zoom.introSeen', '1') } catch { /* */ } })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const shot = name => page.screenshot({ path: join(outDir, `${name}.png`) })
let failed = 0
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'pass' : 'FAIL', name, ok ? '' : detail) }
const open = async q => {
  await page.goto(`${base}?${q}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await sleep(400)
  // The outline, where the problems are listed, opens from the bar and stays until closed.
  await page.evaluate(() => document.getElementById('outline').click())
  await sleep(200)
}
const landed = async () => { await page.waitForFunction(() => !window.__spike.cam.flying, { timeout: 30000 }); await sleep(400) }
const focusMap = () => page.evaluate(() => document.querySelector('#stage canvas').focus())
const key = async k => { await focusMap(); await page.keyboard.press(k); await sleep(150); await landed() }
/** A key pressed where focus is now (the panel, after a row was opened). */
const press = async k => { await page.keyboard.press(k); await sleep(150); await landed() }
/** What the panel and the map say about problems now. */
const state = () => page.evaluate(() => {
  const s = window.__spike, r = s.renderer, d = document.getElementById('details')
  const note = d.querySelector('.d-problem')
  return {
    summary: d.querySelector('.d-problems > summary')?.textContent ?? null,
    listOpen: d.querySelector('.d-problems')?.open ?? null,
    rows: d.querySelectorAll('.d-problems li:not([hidden]) button').length,
    note: note?.querySelector('.d-kindtag')?.textContent ?? null,
    why: note?.querySelector('p')?.textContent ?? null,
    heading: d.querySelector('h2')?.textContent ?? null,
    cites: d.querySelectorAll('.d-edge .cite').length,
    flagged: [...d.querySelectorAll('.d-edge li.d-flagged')].map(li => ({ rel: Number(li.dataset.rel), first: li === li.parentElement.firstElementChild || li.previousElementSibling?.classList.contains('d-flagged'), tag: li.querySelector('.d-flag')?.textContent })),
    flaggedWant: s.problemAt >= 0 && s.problems.list[s.problemAt].kind !== 'coupling' ? s.problems.list[s.problemAt].rels.length : 0,
    warn: r.warn ? { all: r.warn.all.size, open: r.warn.open.size } : null,
    warnedLines: [...r.warnedLines().values()],
    // Drawn lines carrying the open problem's mark, and whether one runs above a phone's sheet.
    strongDrawn: (() => { const w = r.warnedLines(), n = s.tree.size; return r.lines.filter(l => w.get(Math.min(l.s, l.t) * n + Math.max(l.s, l.t)) === 2).length })(),
    strongAboveSheet: (() => {
      const w = r.warnedLines(), n = s.tree.size, sheet = d.getBoundingClientRect(), bottom = sheet.top >= innerHeight / 2 ? sheet.top : innerHeight
      const right = sheet.top >= innerHeight / 2 ? innerWidth : Math.min(innerWidth, sheet.left), top = document.getElementById('top').getBoundingClientRect().bottom
      const inside = (x, y) => x >= 0 && x <= right && y >= top && y <= bottom
      return r.lines.some(l => w.get(Math.min(l.s, l.t) * n + Math.max(l.s, l.t)) === 2 && l.pts.some((_, j) => j % 2 === 0 && j + 3 < l.pts.length && Array.from({ length: 21 }, (_, q) => q / 20).some(u => inside(l.pts[j] + (l.pts[j + 2] - l.pts[j]) * u, l.pts[j + 1] + (l.pts[j + 3] - l.pts[j + 1]) * u))))
    })(),
    strongVisible: (() => {
      const w = r.warnedLines(), n = s.tree.size, sheet = d.getBoundingClientRect(), bottom = sheet.top >= innerHeight / 2 ? sheet.top : innerHeight
      const right = sheet.top >= innerHeight / 2 ? innerWidth : Math.min(innerWidth, sheet.left), top = document.getElementById('top').getBoundingClientRect().bottom
      const inside = (x, y) => x >= 0 && x <= right && y >= top && y <= bottom
      let len = 0, full = 0
      for (const l of r.lines) {
        if (w.get(Math.min(l.s, l.t) * n + Math.max(l.s, l.t)) !== 2) continue
        for (let j = 0; j + 3 < l.pts.length; j += 2) {
          const x0 = l.pts[j], y0 = l.pts[j + 1], x1 = l.pts[j + 2], y1 = l.pts[j + 3], seg = Math.hypot(x1 - x0, y1 - y0)
          let inn = 0
          for (let q = 0; q < 20; q++) if (inside(x0 + (x1 - x0) * (q + 0.5) / 20, y0 + (y1 - y0) * (q + 0.5) / 20)) inn++
          len += seg * inn / 20
          full += seg
        }
      }
      // Enough of it: 16 px, or most of a line that is shorter (two neighbours a gutter apart).
      return { len: Math.round(len), enough: len >= Math.min(16, 0.8 * full) && full > 0 }
    })(),
    sourceHeading: (() => {
      if (s.problemAt < 0) return null
      const p = s.problems.list[s.problemAt], [x, y] = r.screenRectOf(p.a), sheet = d.getBoundingClientRect()
      const bottom = sheet.top >= innerHeight / 2 ? sheet.top : innerHeight, right = sheet.top >= innerHeight / 2 ? innerWidth : sheet.left
      return x >= -2 && x <= right - 40 && y >= document.getElementById('top').getBoundingClientRect().bottom - 2 && y <= bottom - 20
    })(),
    drawnWarned: (() => { const w = r.warnedLines(), n = s.tree.size; return r.lines.filter(l => w.has(Math.min(l.s, l.t) * n + Math.max(l.s, l.t))).length })(),
    legend: !!document.querySelector('#arrows .a-problem'),
    at: s.problemAt,
    total: s.problems?.list.length ?? null,
    selected: r.selected,
    target: r.target,
    toast: document.querySelector('.toast')?.textContent ?? '',
  }
})

/**
 * An open problem and its what-if preview are in the address: a reload opens both again, and Back
 * from the next problem returns to this one with its preview, on the self-map's App shell ↔
 * Controls cycle.
 */
async function problemInAddress() {
  await open('model=zoom-in-architecture')
  const k = await page.evaluate(() => {
    const s = window.__spike, id = i => s.tree.els[i].id
    return s.problems.list.findIndex(p => p.kind === 'cycle' && [id(p.a), id(p.b)].sort().join() === 'viewer.controls,viewer.shell')
  })
  check('the self-map lists the App shell ↔ Controls cycle', k >= 0, String(k))
  await page.evaluate(k => window.__spike.openProblem(k), k)
  await landed()
  await page.click('.d-whatif-toggle')
  // The address follows the view on the next tick of the page's timer.
  await sleep(1000)
  const now = () => page.evaluate(() => {
    const s = window.__spike, d = document.getElementById('details'), q = new URLSearchParams(location.search)
    return {
      at: s.problemAt, note: d.querySelector('.d-problem .d-kindtag')?.textContent ?? null, heading: d.querySelector('h2')?.textContent ?? null,
      pressed: d.querySelector('.d-whatif-toggle')?.getAttribute('aria-pressed') ?? null, verdict: d.querySelector('.d-whatif p')?.textContent ?? null,
      mute: s.renderer.mute ? [...s.renderer.mute].sort().join() : null, problem: q.get('problem'), whatif: q.get('whatif'),
    }
  })
  const before = await now()
  check('the address names the open problem and its preview', before.problem === 'cycle~viewer.controls~viewer.shell' && before.whatif === '1' && before.pressed === 'true', JSON.stringify(before))
  await shot('self-whatif')
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await landed()
  const reloaded = await now()
  check('a reload opens the same problem with its what-if previewed', JSON.stringify(reloaded) === JSON.stringify(before), JSON.stringify({ before, reloaded }))
  await shot('self-whatif-reloaded')
  await page.evaluate(() => document.querySelector('#journey .j-next').click())
  await landed()
  await sleep(1000)
  const next = await now()
  check('the next problem replaces it in the address, with no preview', next.at !== before.at && next.problem && next.problem !== before.problem && next.whatif === null, JSON.stringify(next))
  await page.evaluate(() => history.back())
  await sleep(300)
  await landed()
  const back = await now()
  check('Back returns to the problem with its preview', JSON.stringify(back) === JSON.stringify(before), JSON.stringify({ before, back }))
  await page.evaluate(() => history.forward())
  await sleep(300)
  await landed()
  const forward = await now()
  check('Forward returns to the next problem, its preview not carried over', forward.at === next.at && forward.pressed === 'false' && forward.mute === null, JSON.stringify(forward))
}

/**
 * A preview opened from a link, left by Follow this link and come back to with Back draws what
 * toggling it draws: the cut use ghosted and muted, no strong problem mark, the inspector previewing.
 */
async function previewDrawnAfterBack() {
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(`${base}?model=zoom-in-architecture&in=viewer&problem=cycle~viewer.controls~viewer.shell&whatif=1`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await landed()
  const drawn = () => page.evaluate(() => {
    const s = window.__spike, r = s.renderer
    return {
      whatif: new URLSearchParams(location.search).get('whatif'), pressed: document.querySelector('.d-whatif-toggle')?.getAttribute('aria-pressed') ?? null,
      warn: r.warn ? { all: [...r.warn.all].sort().join(), open: r.warn.open.size } : null, mute: r.mute ? [...r.mute].sort().join() : null,
      strong: [...r.warnedLines().values()].filter(v => v === 2).length, ghosts: s.inv.drawn.routes.filter(x => x.ghost).length,
    }
  })
  const direct = await drawn()
  await page.evaluate(() => [...document.querySelectorAll('#details button')].find(b => b.textContent.startsWith('Follow this link')).click())
  await sleep(600)
  await landed()
  await page.evaluate(() => history.back())
  await sleep(1500)
  await landed()
  const back = await drawn()
  await shot('preview-back')
  await page.click('.d-whatif-toggle')
  await sleep(200)
  await page.click('.d-whatif-toggle')
  await sleep(400)
  const toggled = await drawn()
  check('a linked preview draws no strong problem mark', direct.pressed === 'true' && direct.strong === 0 && direct.warn?.open === 0 && !!direct.mute && direct.ghosts > 0, JSON.stringify(direct))
  check('Back after Follow this link draws the preview as toggling it does', back.whatif === '1' && back.strong === 0 && JSON.stringify(back) === JSON.stringify(toggled), JSON.stringify({ back, toggled }))
  await page.setViewport({ width: 1600, height: 1000 })
}

/** Each highlighted line of the open call: its height, how much of it shows inside its pane and the wire, and how many of its points another element covers. */
const evidenceSeen = () => ({
  sheet: document.getElementById('details').className,
  lines: [...document.querySelectorAll('.wire:not([hidden]) .w-pane .w-code .w-at')].map(a => {
    const r = a.getBoundingClientRect(), c = a.closest('.w-code').getBoundingClientRect(), w = a.closest('.wire').getBoundingClientRect()
    const top = Math.max(r.top, c.top, w.top, 0), bottom = Math.min(r.bottom, c.bottom, w.bottom, innerHeight)
    let covered = 0
    for (let y = Math.ceil(top) + 2; y < bottom - 2; y += 4) { const h = document.elementFromPoint(r.left + Math.min(60, r.width / 2), y); if (!h || !a.contains(h)) covered++ }
    return { h: Math.round(r.height), visible: Math.max(0, Math.round(bottom - top)), covered }
  }),
})
const SIZES = [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]

/**
 * A cycle's What-if explains its counting beside the preview (all, left out, counted, after, way
 * by way), and following its link leads with the flagged use, open on the line that makes it real;
 * the calls counted as context and those left out read apart. The self-map's App shell → Controls,
 * whose entry file main.ts wires Controls three times, on a desktop, a phone and at 200%.
 */
async function cycleCounting() {
  for (const [name, vp] of SIZES) {
    await page.setViewport(vp)
    await page.goto(`${base}?model=zoom-in-architecture&in=viewer&problem=cycle~viewer.controls~viewer.shell&whatif=1`, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await landed()
    const counted = await page.evaluate(() => {
      const s = window.__spike, p = s.problems.list[s.problemAt], t = s.tree, d = document.getElementById('details')
      const table = d.querySelector('.d-whatif .d-count-table'), box = d.querySelector('.d-whatif')
      const rows = table ? [...table.querySelectorAll('tr')].map(tr => [...tr.children].map(c => c.textContent)) : []
      const num = label => rows.find(r => r[0].startsWith(label))?.slice(1).map(Number) ?? null
      const out = rows.filter(r => r[0].startsWith('Not counted')).reduce((acc, r) => acc.map((v, k) => v + Number(r[k + 1])), [0, 0])
      const tr = table?.getBoundingClientRect(), dr = d.getBoundingClientRect()
      return {
        head: rows[0]?.slice(1) ?? null, want: [`${t.els[p.a].title} → ${t.els[p.b].title}`, `${t.els[p.b].title} → ${t.els[p.a].title}`], flagged: p.rels.length,
        all: num('All uses'), entry: num('Not counted: main.ts'), out, counted: num('Counted by'), after: num('After the preview'),
        hint: [...box.querySelectorAll('.d-hint')].map(h => h.textContent).find(h => h.startsWith('An entry file')) ?? null,
        fits: !!tr && tr.left >= dr.left - 1 && tr.right <= dr.right + 1 && box.scrollWidth <= box.clientWidth + 1,
        uncounted: [...d.querySelectorAll('.d-edge li.d-uncounted')].map(li => li.querySelector('.d-flag')?.textContent),
        flaggedRows: d.querySelectorAll('.d-edge li.d-flagged').length,
      }
    })
    await shot(`cycle-count-${name}`)
    check(`${name}: the What-if counts each way beside its verdict, the flagged way first`, JSON.stringify(counted.head) === JSON.stringify(counted.want), JSON.stringify(counted))
    check(`${name}: all = left out + counted, the flagged way's counted uses are the ones cut and none are left`,
      !!counted.all && counted.all.every((v, k) => v === counted.out[k] + counted.counted[k]) && counted.counted[0] === counted.flagged && counted.after[0] === 0 && counted.after[1] === counted.counted[1] && counted.counted[1] > 0, JSON.stringify(counted))
    check(`${name}: main.ts's wiring is named as left out, and why`, !!counted.entry && counted.entry[0] > 0 && /^An entry file wires every part by design, so this rule leaves out main\.ts’s \d+ uses? here\.$/.test(counted.hint ?? ''), JSON.stringify(counted))
    check(`${name}: the table fits the panel`, counted.fits, JSON.stringify(counted))
    check(`${name}: the panel marks each use left out as not counted, apart from the flagged one`, counted.uncounted.length === counted.out[0] + counted.out[1] && counted.uncounted.every(x => x === 'not counted') && counted.flaggedRows === counted.flagged, JSON.stringify(counted))
    // The sheet as it stood before the wire took the screen: given back when the wire folds up.
    const sheetBefore = await page.evaluate(() => document.getElementById('details').className)
    // Follow this link: the flagged call leads, focused, then the calls counted, then those left out.
    await page.evaluate(() => [...document.querySelectorAll('#details button')].find(b => b.textContent.startsWith('Follow this link')).click())
    await sleep(900)
    await landed()
    const strands = await page.evaluate(() => {
      const list = [...document.querySelectorAll('.wire:not([hidden]) .w-strand')]
      const style = b => { const c = getComputedStyle(b); return { style: c.borderTopStyle, left: parseFloat(c.borderLeftWidth), color: c.borderLeftColor } }
      return {
        roles: list.map(b => b.dataset.role ?? null), first: list[0]?.querySelector('.w-pair')?.textContent ?? null, focused: document.activeElement === list[0],
        tags: list.map(b => b.querySelector('.w-role')?.textContent ?? null), looks: list.map(style),
      }
    })
    await shot(`cycle-strands-${name}`)
    const rank = { flagged: 0, counted: 1, excluded: 2 }
    check(`${name}: following the link leads with the flagged use, focused`, strands.roles[0] === 'flagged' && strands.first === 'places → logic' && strands.focused && strands.roles.filter(r => r === 'flagged').length === counted.flagged, JSON.stringify(strands))
    check(`${name}: then the uses counted as context, then those left out, each saying so`, strands.roles.every((r, k) => k === 0 || rank[r] >= rank[strands.roles[k - 1]]) && strands.roles.filter(r => r === 'excluded').length === counted.out[0] + counted.out[1] && strands.tags.every((x, k) => x?.startsWith({ flagged: 'Flagged', counted: 'Counted', excluded: 'Not counted' }[strands.roles[k]])), JSON.stringify(strands))
    const ex = strands.roles.indexOf('excluded'), co = strands.roles.indexOf('counted')
    check(`${name}: the flagged, counted and left-out calls look apart`, strands.looks[0].left >= 3 && strands.looks[ex].style === 'dashed' && strands.looks[co].style === 'solid' && strands.looks[0].color !== strands.looks[co].color, JSON.stringify(strands.looks))
    // Enter on it opens the flagged use on the line that calls a value, not one naming a type.
    await page.keyboard.press('Enter')
    await sleep(900)
    await landed()
    const call = await page.evaluate(() => ({
      far: document.querySelector('.wire:not([hidden]) .w-far .w-where')?.textContent ?? null, near: document.querySelector('.wire:not([hidden]) .w-near .w-where')?.textContent ?? null,
      at: document.querySelector('.wire:not([hidden]) .w-near .w-at')?.textContent ?? null, role: document.querySelector('.wire:not([hidden]) .w-foot .w-role')?.textContent ?? null,
    }))
    await shot(`cycle-flagged-call-${name}`)
    check(`${name}: Enter opens the flagged use on its call of a value, and its declaration`, /places\.ts:\d+$/.test(call.near ?? '') && /same\(/.test(call.at ?? '') && /declares same$/.test(call.far ?? '') && call.role === 'Flagged: the use to cut', JSON.stringify(call))
    // The wire owns the investigation space: both highlighted lines read whole, clipped by nothing and
    // under nothing, in the first settled frame; on a phone the sheet folds to its bar for it.
    const seen = await page.evaluate(evidenceSeen)
    check(`${name}: both highlighted lines of the flagged use read whole as it opens${name === 'phone' ? ', the sheet folded under the wire' : ''}`, seen.lines.length === 2 && seen.lines.every(l => l.visible >= l.h - 1 && l.covered === 0) && (name !== 'phone' || seen.sheet.includes('collapsed')), JSON.stringify(seen))
    // Back a step at a time to the map: the sheet as it was before the wire.
    await page.keyboard.press('Escape'); await sleep(500)
    await page.keyboard.press('Escape'); await sleep(900)
    await landed()
    const after = await page.evaluate(() => ({ wire: !!document.querySelector('.wire:not([hidden])'), sheet: document.getElementById('details').className }))
    check(`${name}: folding the wire gives the sheet back as it was`, !after.wire && after.sheet === sheetBefore, JSON.stringify({ sheetBefore, ...after }))
  }
  await page.setViewport({ width: 1600, height: 1000 })
}

/**
 * Bigbank's two people tie exactly on the coupling rank: the comparison says so, and that the map's
 * order puts one first, never that volume decides, on a desktop, a phone and at 200%.
 */
async function honestTie() {
  for (const [name, vp] of SIZES) {
    await page.setViewport(vp)
    await page.goto(`${base}?model=bigbank&layout=coupling&at=customer&rank=compare`, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await landed()
    await sleep(400)
    const tie = await page.evaluate(() => {
      const t = document.querySelector('.d-rank-table'), hint = t?.parentElement.querySelector('.d-hint')
      const rows = t ? [...t.querySelectorAll('tr')].map(tr => [...tr.children].map(c => c.textContent)) : []
      const r = hint?.getBoundingClientRect(), d = document.getElementById('details').getBoundingClientRect()
      return { rows, hint: hint?.textContent ?? null, bold: t?.querySelectorAll('td.more').length ?? -1, inView: !!r && r.top >= Math.max(0, d.top) - 1 && r.bottom <= Math.min(innerHeight, d.bottom) + 1 }
    })
    if (!tie.inView) await page.evaluate(() => document.querySelector('.d-rank-table')?.parentElement.querySelector('.d-hint')?.scrollIntoView({ block: 'center' }))
    await shot(`bigbank-tie-${name}`)
    const score = tie.rows.find(r => r[0] === 'Score')
    check(`${name}: an exact tie is said as one, the map's order putting the first first`, !!score && score[1] === score[2] && tie.hint === 'Both reach 1 of 1 sibling and have 7 relations. Their coupling scores are equal; original map order puts Personal Banking Customer first.' && tie.bold === 0, JSON.stringify(tie))
  }
  await page.setViewport({ width: 1600, height: 1000 })
}

try {
  await problemInAddress()
  await previewDrawnAfterBack()
  await cycleCounting()
  await honestTie()
  // Knights of Darkness: a game server whose parts use each other.
  // Not asked for, no panel takes room; the bar's problems button opens the outline on the list.
  await page.goto(`${base}?model=knights-of-darkness`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
  await sleep(400)
  const chip = await page.evaluate(() => ({ panel: !document.getElementById('details').hidden, chip: document.getElementById('problems').textContent, shown: !document.getElementById('problems').hidden, total: window.__spike.problems.list.length }))
  check('at load no panel is open and the bar names how many problems', !chip.panel && chip.shown && chip.chip === `${chip.total} problem${chip.total === 1 ? '' : 's'}`, JSON.stringify(chip))
  await page.evaluate(() => document.getElementById('problems').click())
  await sleep(300)
  const fromChip = await page.evaluate(() => ({ panel: !document.getElementById('details').hidden, open: document.querySelector('.d-problems')?.open, focus: document.activeElement?.matches('.d-problems > summary'), expanded: document.getElementById('outline').getAttribute('aria-expanded') }))
  check('the problems button opens the outline on its list, open, focus on it', fromChip.panel && fromChip.open === true && fromChip.focus && fromChip.expanded === 'true', JSON.stringify(fromChip))
  await open('model=knights-of-darkness')
  let st = await state()
  check('the whole map’s outline ends with a folded Problems list naming how many', /^Problems · \d+$/.test(st.summary ?? '') && st.listOpen === false && st.total > 0 && st.summary === `Problems · ${st.total}`, JSON.stringify(st))
  check('folded, the map marks no problems', st.warn === null && !st.legend, JSON.stringify(st))

  await page.click('.d-problems > summary')
  await sleep(300)
  st = await state()
  check('open, it lists the problems and the map marks them all', st.listOpen && st.rows > 0 && st.warn?.all > 0 && st.warn.open === 0 && st.legend, JSON.stringify(st))
  const groups = await page.evaluate(() => [...document.querySelectorAll('.d-problems h4')].map(h => h.textContent))
  check('the list is grouped by kind, each with its count', groups.length >= 2 && groups.every(g => /^(Cycles|Against the grain|Heaviest couplings) · \d+$/.test(g)), JSON.stringify(groups))
  // Knights lists more than five cycles: the rest are one press away, and the first of them takes focus.
  const more = await page.$('.d-problems .d-more')
  check('a group of more than five offers Show more', !!more)
  const before = (await state()).rows
  await more?.click()
  await sleep(200)
  const sixth = await page.evaluate(() => ({ rows: document.querySelectorAll('.d-problems li:not([hidden]) button').length, focus: document.activeElement === document.querySelectorAll('.d-problems ul')[0]?.querySelectorAll('button')[5] }))
  check('Show more lists the rest of the group and focuses the sixth row', sixth.rows > before && sixth.focus, JSON.stringify({ before, ...sixth }))
  await shot('kod-list')

  // A row opens the problem: its two cards framed, its arrow in the panel with every cited line, and why.
  await page.click('.d-problems li button')
  await landed()
  st = await state()
  check('a row opens that problem’s arrow, with why it is listed above its relations and lines', st.note === `Problem 1 of ${st.total} · Cycle` && !!st.why && st.cites > 0 && /→|↔/.test(st.heading ?? ''), JSON.stringify(st))
  check('the open problem’s own line is drawn in the strong warning mark', st.warn?.open > 0 && st.strongDrawn > 0, JSON.stringify(st))
  check('its flagged uses lead their list, each tagged', st.flagged.length === st.flaggedWant && st.flagged.length > 0 && st.flagged.every(f => f.first && f.tag === 'flagged'), JSON.stringify(st.flagged))
  const names = await page.evaluate(() => [...document.querySelectorAll('#details .d-edge li .d-rel b')].map(b => { const r = b.getBoundingClientRect(), lh = parseFloat(getComputedStyle(b).lineHeight) || parseFloat(getComputedStyle(b).fontSize) * 1.3; return { t: b.textContent, w: Math.round(r.width), lines: Math.round(r.height / lh) } }).filter(x => x.lines > 2 || x.w < 120))
  check('the cycle’s relations read on one or two lines each, not a letter a line', names.length === 0, JSON.stringify(names.slice(0, 4)))
  await shot('kod-problem-1')

  // ] and [ work from where focus is after opening a row (the panel's heading), not only the map.
  check('opening a row leaves focus in the panel', await page.evaluate(() => document.getElementById('details').contains(document.activeElement)))
  await press(']')
  st = await state()
  check('] from the panel opens the next problem', st.at === 1 && st.note?.startsWith(`Problem 2 of ${st.total}`) && /^Problem 2\//.test(st.toast), JSON.stringify(st))
  await press('[')
  st = await state()
  check('[ opens the one before', st.at === 0 && st.note?.startsWith('Problem 1 of'), JSON.stringify(st))
  await press('[')
  st = await state()
  check('[ from the first wraps to the last', st.at === st.total - 1, JSON.stringify(st))
  // The note's buttons do the same, for a screen with no keys.
  await page.click('.d-problem-nav button:nth-child(2)')
  await landed()
  st = await state()
  check('the note’s Next button opens the next problem', st.at === 0, JSON.stringify(st))
  // Back to the list: the whole map again, its outline, focus on the problem's row.
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(500)
  const back = await page.evaluate(() => ({ here: window.__spike.renderer.breadcrumb().length, focus: document.activeElement?.dataset?.problem ?? document.activeElement?.tagName, note: !!document.querySelector('.d-problem') }))
  check('Back to the list returns to the whole map with focus on the problem’s row', back.here === 0 && back.focus === '0' && !back.note, JSON.stringify(back))

  // Esc from a problem opened with the keys: the outline there, focus on its row, the marks kept.
  await press(']')
  await press(']')
  await press('Escape')
  await sleep(300)
  st = await state()
  const escFocus = await page.evaluate(() => document.activeElement?.dataset?.problem ?? document.activeElement?.tagName)
  check('Esc puts the problem down: the outline, focus on its row, the list still marked', st.note === null && st.listOpen === true && st.warn?.open === 0 && st.warn.all > 0 && escFocus === '2', JSON.stringify({ ...st, escFocus }))
  await key(']')
  st = await state()
  check('] after Esc goes on from the last one opened', st.at === 3, JSON.stringify(st))
  await key('Escape')

  // A live update that keeps the problem keeps it open.
  await key(']')
  const kept = await page.evaluate(async () => {
    const s = window.__spike, before = s.problemAt
    await s.swapModel(await (await fetch('/models/knights-of-darkness.json')).json())
    return { before, after: s.problemAt, note: document.querySelector('.d-problem .d-kindtag')?.textContent }
  })
  check('a live update that keeps the problem keeps it open', kept.after === kept.before && kept.note?.startsWith(`Problem ${kept.before + 1} of`), JSON.stringify(kept))
  await key('Escape')
  await page.evaluate(() => window.__spike.select(window.__spike.id('backend')))
  await sleep(200)
  await page.evaluate(() => window.__spike.openProblem(0))
  await landed()
  await page.focus('.d-problem-nav button:nth-child(2)')
  const swapKeeps = await page.evaluate(async () => {
    await window.__spike.swapModel(await (await fetch('/models/knights-of-darkness.json')).json())
    return { focus: document.activeElement?.textContent, back: document.querySelector('.d-back')?.textContent ?? null }
  })
  check('a live update keeps focus on the note’s button and the way back to the selection', swapKeeps.focus === 'Next →' && swapKeeps.back === '← Back to Game server', JSON.stringify(swapKeeps))
  await key('Escape')
  const tangle = await page.evaluate(async () => {
    const s = window.__spike, k = s.problems.list.findIndex(p => p.title.includes('↔') && /Buildings and land/.test(p.title))
    if (k < 0) return { k }
    s.openProblem(k)
    const json = await (await fetch('/models/knights-of-darkness.json')).json()
    const p = s.problems.list[k], ids = [s.tree.els[p.a].id, s.tree.els[p.b].id]
    const one = json.relations.find(r => r.source.startsWith(ids[0] + '.') && r.target.startsWith(ids[1] + '.') && r.kind === 'code')
    json.relations.push({ ...one })
    await s.swapModel(json)
    return { k, after: s.problemAt, title: s.problems.list[s.problemAt]?.title, note: !!document.querySelector('.d-problem') }
  })
  check('a tangle whose counts change in a live update stays open', tangle.k >= 0 && tangle.after >= 0 && /Buildings and land/.test(tangle.title ?? '') && tangle.note, JSON.stringify(tangle))
  await key('Escape')
  await open('model=knights-of-darkness')
  await page.click('.d-problems > summary')
  await sleep(200)

  // With a card selected, ] and [ still step through what it uses.
  await page.evaluate(() => window.__spike.select(window.__spike.id('backend.kingdom')))
  await sleep(200)
  await key(']')
  st = await state()
  check('with a card selected, ] steps its Uses, not problems', st.target > 0 && st.note === null && st.selected > 0, JSON.stringify(st))
  await key('Escape')
  await key('Escape')

  // A card selected from the outline replaces the list: its marks go with it.
  await page.evaluate(() => [...document.querySelectorAll('.d-outline button')].find(b => b.querySelector('b')?.textContent === 'Game server')?.click())
  await sleep(300)
  st = await state()
  check('selecting a card in place of the open list drops the list’s marks', st.selected > 0 && st.warn === null && !st.legend, JSON.stringify(st))
  await key('Escape')

  // A hidden row: the sixth cycle, behind Show more, opened, stepped past, then Back to the list.
  await page.evaluate(() => window.__spike.fit(0))
  await landed()
  await sleep(300)
  await page.evaluate(() => document.querySelector('.d-problems .d-more')?.click())
  await page.evaluate(() => document.querySelectorAll('.d-problems ul')[0].querySelectorAll('button')[5].click())
  await landed()
  await press(']')
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(500)
  const hidden = await page.evaluate(() => { const a = document.activeElement; return { at: window.__spike.problemAt, focus: a?.dataset?.problem, shown: !!a && !a.closest('li')?.hidden } })
  check('Back to the list focuses the open problem’s row, its group expanded even past Show more', Number(hidden.focus) === hidden.at && hidden.shown, JSON.stringify(hidden))

  // A Tab on the way back is the reader's: landing does not take focus back.
  await page.click('.d-problems li button')
  await landed()
  await page.click('.d-problem-nav button:nth-child(3)')
  await page.keyboard.press('Tab')
  const tabbed = await page.evaluate(() => document.activeElement)
  await landed()
  await sleep(500)
  const afterTab = await page.evaluate(() => ({ problem: document.activeElement?.dataset?.problem ?? null, tag: document.activeElement?.tagName }))
  check('a Tab during the flight back keeps the focus the reader chose', afterTab.problem === null, JSON.stringify(afterTab))

  // From a file, which lists nothing: Back to the list goes to the part holding it.
  await page.evaluate(() => { const s = window.__spike, i = s.id('backend.kingdom.state.kingdomEntity'), r = s.world.rect; s.cam.set(r[i * 4] + r[i * 4 + 2] / 2, r[i * 4 + 1] + r[i * 4 + 3] / 2, (s.cam.w / r[i * 4 + 2]) * 1.1) })
  await sleep(400)
  await key(']')
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const fromFile = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return { here: s.tree.els[path[path.length - 1] ?? 0].id, list: !!document.querySelector('.d-problems'), focus: document.activeElement?.dataset?.problem ?? document.activeElement?.tagName } })
  check('Back to the list from a file returns to the part holding it, its list shown', fromFile.here === 'backend.kingdom.state' && fromFile.list, JSON.stringify(fromFile))

  // A live update with a citation focused keeps focus on that citation, not another "line 5".
  await page.evaluate(() => window.__spike.openProblem(0))
  await landed()
  const relFocus = await page.evaluate(async () => {
    const li = document.querySelectorAll('.d-edge li[data-rel]')[1], s = window.__spike, k = Number(li.dataset.rel)
    li.querySelector('button.d-rel').focus()
    const want = `${s.tree.els[s.tree.rels[k * 2]].id}>${s.tree.els[s.tree.rels[k * 2 + 1]].id}`
    await s.swapModel(await (await fetch('/models/knights-of-darkness.json')).json())
    const row = document.activeElement?.closest('li[data-rel]'), j = Number(row?.dataset.rel ?? -1)
    return { want, got: j >= 0 ? `${s.tree.els[s.tree.rels[j * 2]].id}>${s.tree.els[s.tree.rels[j * 2 + 1]].id}` : null }
  })
  check('a live update keeps focus on the same relation’s row, not a neighbour with the same tooltip', relFocus.got === relFocus.want, JSON.stringify(relFocus))
  const cite = await page.evaluate(() => { const b = document.querySelectorAll('.d-edge .cite')[1]; b.focus(); return b.title })
  const citeAfter = await page.evaluate(async () => { await window.__spike.swapModel(await (await fetch('/models/knights-of-darkness.json')).json()); return document.activeElement?.title })
  check('a live update keeps focus on the same citation', citeAfter === cite, JSON.stringify({ cite, citeAfter }))
  const citeShift = await page.evaluate(async () => {
    const s = window.__spike, b = [...document.querySelectorAll('.d-edge li[data-rel] .cite')].find(x => x.closest('li').querySelectorAll('.cite').length > 1 && x !== x.closest('li').querySelector('.cite'))
    b.focus()
    const title = b.title.split(': ')[0], k = Number(b.closest('li').dataset.rel), src = s.tree.els[s.tree.rels[k * 2]].id, dst = s.tree.els[s.tree.rels[k * 2 + 1]].id
    const json = await (await fetch('/models/knights-of-darkness.json')).json()
    const rel = json.relations.find(r => r.source === src && r.target === dst && r.lines?.length > 1)
    const line = Number(title.split(':').pop())
    rel.lines = [...rel.lines.filter(n => n < line), line - 1, ...rel.lines.filter(n => n >= line)]
    await s.swapModel(json)
    return { title, after: document.activeElement?.title?.split(': ')[0] }
  })
  check('a line added before the focused citation leaves focus on that citation', citeShift.after === citeShift.title, JSON.stringify(citeShift))
  const citeGone = await page.evaluate(async () => {
    await window.__spike.swapModel(await (await fetch('/models/knights-of-darkness.json')).json())
    const s = window.__spike, b = [...document.querySelectorAll('.d-edge li[data-rel] .cite')].find(x => /: open the code here$/.test(x.title) && x.closest('li').querySelectorAll('.cite').length > 1 && x !== x.closest('li').querySelector('.cite'))
    b.focus()
    const k = Number(b.closest('li').dataset.rel), src = s.tree.els[s.tree.rels[k * 2]].id, dst = s.tree.els[s.tree.rels[k * 2 + 1]].id, line = Number(b.title.split(': ')[0].split(':').pop())
    const json = await (await fetch('/models/knights-of-darkness.json')).json()
    const rel = json.relations.find(r => r.source === src && r.target === dst && r.lines?.includes(line))
    rel.lines = rel.lines.map(n => (n === line ? n + 1 : n))
    await s.swapModel(json)
    const row = document.activeElement?.closest('li[data-rel]'), j = Number(row?.dataset.rel ?? -1)
    return { want: `${src}>${dst}`, got: j >= 0 ? `${s.tree.els[s.tree.rels[j * 2]].id}>${s.tree.els[s.tree.rels[j * 2 + 1]].id}` : document.activeElement?.tagName }
  })
  check('a focused citation that moves leaves focus in its relation’s row', citeGone.got === citeGone.want, JSON.stringify(citeGone))
  await key('Escape')
  await page.evaluate(() => window.__spike.fit(0))
  await landed()

  // Inside a part, the list holds only the problems at or under it, and the map marks only those.
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.kingdom')))
  await landed()
  await sleep(400)
  st = await state()
  const inside = await page.evaluate(() => { const s = window.__spike, k = s.id('backend.kingdom'), ks = s.problems.list.filter(p => p.level === k || s.tree.isAncestor(k, p.level)); return { n: ks.length, rels: new Set(ks.flatMap(p => p.rels)).size } })
  check('inside Kingdom the list counts only Kingdom’s problems, and the map marks only theirs', st.summary === `Problems · ${inside.n}` && inside.n < st.total && st.warn?.all === inside.rels, JSON.stringify({ ...st, inside }))
  await shot('kod-kingdom')
  // Zoomed until the file fills the screen: the place is the file, which lists nothing.
  await page.evaluate(() => { const s = window.__spike, i = s.id('backend.kingdom.state.kingdomEntity'), r = s.world.rect; s.cam.set(r[i * 4] + r[i * 4 + 2] / 2, r[i * 4 + 1] + r[i * 4 + 3] / 2, (s.cam.w / r[i * 4 + 2]) * 1.1) })
  await landed()
  await sleep(400)
  const inFile = await page.evaluate(() => ({ list: !!document.querySelector('.d-problems'), warn: window.__spike.renderer.warn, legend: !!document.querySelector('#arrows .a-problem') }))
  check('into a file, where no list shows, the map marks nothing', !inFile.list && inFile.warn === null && !inFile.legend, JSON.stringify(inFile))

  // 11: a run started from Kingdom's list comes back there, focus on the row it started from.
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.kingdom')))
  await landed()
  await sleep(400)
  const startRow = await page.evaluate(() => Number(document.querySelector('.d-problems li button')?.dataset.problem))
  await page.click('.d-problems li button')
  await landed()
  await press(']')
  await press(']')
  await press(']')
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const local = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return { here: s.tree.els[path[path.length - 1] ?? 0].id, focus: document.activeElement?.dataset?.problem, at: s.problemAt } })
  check('Back to the list from a run started in Kingdom returns there, focus on the row it started from when the open one is not listed', local.here === 'backend.kingdom' && Number(local.focus) === (await page.evaluate(k => document.querySelector(`.d-problems [data-problem="${k}"]`) ? k : -1, local.at) >= 0 ? local.at : startRow), JSON.stringify({ ...local, startRow }))

  // A live edit that renumbers the cards: Back still goes to Kingdom.
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.kingdom')))
  await landed()
  await sleep(400)
  await page.click('.d-problems li button')
  await landed()
  await press(']')
  await page.evaluate(async () => {
    const json = await (await fetch('/models/knights-of-darkness.json')).json()
    json.elements = json.elements.filter(e => e.id !== 'developer')
    json.relations = json.relations.filter(r => r.source !== 'developer' && r.target !== 'developer')
    await window.__spike.swapModel(json)
  })
  await landed()
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const renumbered = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return s.tree.els[path[path.length - 1] ?? 0].id })
  check('after a live edit renumbers the cards, Back to the list still returns to Kingdom', renumbered === 'backend.kingdom', renumbered)
  await open('model=knights-of-darkness')
  await page.click('.d-problems > summary')
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.kingdom')))
  await landed()
  await sleep(400)

  // A window resized while a problem is open: Back still returns to Kingdom's list.
  await page.click('.d-problems li button')
  await landed()
  await page.setViewport({ width: 1300, height: 900 })
  await sleep(600)
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const resized = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return { here: s.tree.els[path[path.length - 1] ?? 0].id, focus: document.activeElement?.dataset?.problem ?? null } })
  check('after the window is resized, Back to the list still returns to Kingdom, focus on a row', resized.here === 'backend.kingdom' && resized.focus !== null, JSON.stringify(resized))
  await page.setViewport({ width: 1600, height: 1000 })
  await sleep(600)
  await focusMap()
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await sleep(300)
  const recent = await page.evaluate(() => document.querySelector('.palette')?.textContent ?? '')
  check('a part returned to by Back to the list is among search’s recent places', /Recent places/.test(recent) && recent.indexOf('Kingdom') > recent.indexOf('Recent places'), recent.slice(0, 200))
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.kingdom')))
  await landed()
  await sleep(400)

  // N2: search opened during the flight back keeps focus.
  await page.click('.d-problems li button')
  await landed()
  await page.click('.d-problem-nav button:nth-child(3)')
  await sleep(50)
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await landed()
  await sleep(500)
  const searching = await page.evaluate(() => ({ open: !document.querySelector('.palette')?.hidden && document.activeElement?.tagName === 'INPUT', tag: document.activeElement?.tagName }))
  check('search opened during the flight back keeps focus when it lands', searching.open, JSON.stringify(searching))
  await page.keyboard.press('Escape')

  // N3: with a card selected and its heading focused, ] steps that card's relations on the map, where Enter finishes it; problems stay put.
  await page.evaluate(() => window.__spike.fit(0))
  await landed()
  await page.evaluate(() => [...document.querySelectorAll('.d-outline button')].find(b => b.querySelector('b')?.textContent === 'Game server')?.click())
  await sleep(300)
  await press(']')
  st = await state()
  const onMap = await page.evaluate(() => document.activeElement?.tagName)
  check('from a selected card’s heading ] steps its relations on the map, not problems', st.target > 0 && st.note === null && st.selected > 0 && /Enter goes there/.test(st.toast ?? '') && onMap === 'CANVAS', JSON.stringify({ ...st, onMap }))
  await key('Escape')
  await key('Escape')
  // A part with none listed says so, and marks nothing.
  await page.evaluate(() => window.__spike.fit(window.__spike.id('backend.market')))
  await landed()
  await sleep(400)
  const market = await page.evaluate(() => ({ text: document.querySelector('.d-problems .d-hint')?.textContent, warn: window.__spike.renderer.warn, legend: !!document.querySelector('#arrows .a-problem') }))
  check('a part with nothing listed says so and marks nothing', /^No problems listed here/.test(market.text ?? '') && market.warn === null && !market.legend, JSON.stringify(market))

  // Search reaches it too, and Back returns to the selection it was run from.
  await page.evaluate(() => { window.__spike.fit(0); window.__spike.select(window.__spike.id('backend')) })
  await landed()
  await focusMap()
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await page.keyboard.type('>problems')
  await sleep(300)
  await page.keyboard.press('Enter')
  await landed()
  st = await state()
  check('search’s Problems command opens the first problem, wherever ] had got to', st.note?.startsWith('Problem 1 of') === true, JSON.stringify(st))
  await key('Backspace')
  await sleep(500)
  check('Back returns to the selection the command was run from', (await page.evaluate(() => window.__spike.tree.els[window.__spike.renderer.selected]?.id)) === 'backend')

  // A phone: rows are touch targets, and every problem opened has its own line marked on screen above the sheet.
  await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true })
  await open('model=knights-of-darkness')
  await page.evaluate(() => { const d = document.getElementById('details'); if (d.classList.contains('collapsed')) d.querySelector('.d-grip')?.click() })
  await sleep(300)
  await page.evaluate(() => { const p = document.querySelector('.d-problems'); p.open = true; p.scrollIntoView() })
  await sleep(300)
  const touch = await page.evaluate(() => [...document.querySelectorAll('.d-problems li:not([hidden]) button, .d-problems > summary')].map(b => b.getBoundingClientRect().height))
  check('on a phone every problem row and the list’s fold are 44 px tall at least', touch.length > 1 && touch.every(h => h >= 44), JSON.stringify(touch))
  await shot('kod-phone')
  const total = (await state()).total
  const offscreen = []
  for (let k = 0; k < total; k++) {
    await page.evaluate(k => window.__spike.openProblem(k), k)
    await landed()
    await sleep(200)
    const s = await state()
    if (!s.strongDrawn || !s.strongAboveSheet) offscreen.push(k)
  }
  check('on a phone every problem opens with its own line marked on screen, above the sheet', offscreen.length === 0, JSON.stringify(offscreen))
  await shot('kod-phone-problem')
  await open('model=galaxy-wars')
  const gwTotal = await page.evaluate(() => window.__spike.problems.list.length)
  const gwOff = []
  for (let k = 0; k < gwTotal; k++) {
    await page.evaluate(k => window.__spike.openProblem(k), k)
    await landed()
    await sleep(150)
    const s = await state()
    if (!s.strongDrawn || !s.strongAboveSheet || !s.sourceHeading) gwOff.push(k)
  }
  check('on a phone every Galaxy Wars problem opens with its own line marked on screen and the flagged card’s name in view', gwOff.length === 0, JSON.stringify(gwOff))
  await shot('gw-phone-problem')
  const navs = await page.evaluate(() => [...document.querySelectorAll('.d-problem-nav button')].map(b => b.getBoundingClientRect().height))
  check('on a phone the note offers Previous, Next and Back to the list, each a touch target', navs.length === 3 && navs.every(h => h >= 44), JSON.stringify(navs))
  // A phone's Back to the list keeps the sheet open on the list, focus on the row.
  await page.evaluate(() => window.__spike.openProblem(0))
  await landed()
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const phoneBack = await page.evaluate(() => ({ collapsed: document.getElementById('details').classList.contains('collapsed'), focus: document.activeElement?.dataset?.problem ?? document.activeElement?.tagName }))
  check('on a phone Back to the list keeps the sheet open with focus on the row', !phoneBack.collapsed && phoneBack.focus === '0', JSON.stringify(phoneBack))
  // The window changed in between: back to the whole map as it frames, its cards above the sheet.
  for (const [w, h] of [[430, 844], [390, 845]]) {
    await page.evaluate(() => window.__spike.openProblem(0))
    await landed()
    await page.setViewport({ width: w, height: h, hasTouch: true, isMobile: true })
    await sleep(600)
    await page.click('.d-problem-nav button:nth-child(3)')
    await landed()
    await sleep(700)
    const root = await page.evaluate(() => {
      const s = window.__spike, path = s.renderer.breadcrumb(), sheet = document.getElementById('details').getBoundingClientRect().top
      const shown = s.tree.children[0].filter(i => { const [, y, , hh] = s.renderer.screenRectOf(i); return y + hh / 2 < sheet })
      return { place: path.length, list: document.querySelector('.d-problems > summary')?.textContent, total: s.problems.list.length, above: shown.length, parts: s.tree.children[0].length }
    })
    check(`at ${w} × ${h}, Back to the list returns to the whole map's list, its parts above the sheet`, root.place === 0 && root.list === `Problems · ${root.total}` && root.above === root.parts, JSON.stringify(root))
    await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true })
    await sleep(600)
  }
  await open('model=excalidraw')
  // The editor across the screen's width: its outline, with its own problems, is the place.
  await page.evaluate(() => { const s = window.__spike, i = s.tree.els.findIndex(e => e.title === 'Excalidraw editor'), r = s.world.rect; s.cam.set(r[i * 4] + r[i * 4 + 2] / 2, r[i * 4 + 1] + r[i * 4 + 3] / 2, s.cam.w / r[i * 4 + 2]) })
  await sleep(800)
  const exHome = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return s.tree.els[path[path.length - 1] ?? 0].title })
  await page.evaluate(() => { const d = document.getElementById('details'); if (d.classList.contains('collapsed')) d.querySelector('.d-grip')?.click(); const p = document.querySelector('.d-problems'); p.open = true })
  await page.evaluate(() => document.querySelector('.d-problems li button').click())
  await landed()
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const exBack = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return { here: s.tree.els[path[path.length - 1] ?? 0].title, list: document.querySelector('.d-problems > summary')?.textContent, focus: document.activeElement?.dataset?.problem ?? document.activeElement?.tagName } })
  check('on a phone Back to the list returns to the outline it was opened from, not a card inside it', exBack.here === exHome && exBack.list !== 'Problems · 0' && /^\d+$/.test(exBack.focus ?? ''), JSON.stringify({ exHome, ...exBack }))
  // The same with the screen a pixel taller in between: the part across the screen keeps it the place.
  await page.evaluate(() => document.querySelector('.d-problems li button').click())
  await landed()
  await page.setViewport({ width: 390, height: 845, hasTouch: true, isMobile: true })
  await sleep(600)
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(600)
  const exResized = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return { here: s.tree.els[path[path.length - 1] ?? 0].title, list: document.querySelector('.d-problems > summary')?.textContent } })
  check('on a phone resized in between, Back to the list still returns to that outline', exResized.here === exHome && exResized.list !== 'Problems · 0', JSON.stringify({ exHome, ...exResized }))
  // A phone on its side: Kingdom's list, a pixel taller in between, Back still lists Kingdom's.
  await page.setViewport({ width: 844, height: 390, hasTouch: true, isMobile: true })
  await open('model=knights-of-darkness')
  await page.evaluate(() => { const s = window.__spike, i = s.id('backend.kingdom'), r = s.world.rect; s.cam.set(r[i * 4] + r[i * 4 + 2] / 2, r[i * 4 + 1] + r[i * 4 + 3] / 2, Math.min(s.cam.w / r[i * 4 + 2], s.cam.h / r[i * 4 + 3])) })
  await sleep(800)
  const sideHome = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return s.tree.els[path[path.length - 1] ?? 0].id })
  await page.evaluate(() => { const d = document.getElementById('details'); if (d.classList.contains('collapsed')) d.querySelector('.d-grip')?.click(); const p = document.querySelector('.d-problems'); if (p) p.open = true })
  await page.evaluate(() => document.querySelector('.d-problems li button')?.click())
  await landed()
  await page.setViewport({ width: 844, height: 391, hasTouch: true, isMobile: true })
  await sleep(600)
  await page.click('.d-problem-nav button:nth-child(3)')
  await landed()
  await sleep(700)
  const side = await page.evaluate(() => { const s = window.__spike, path = s.renderer.breadcrumb(); return { here: s.tree.els[path[path.length - 1] ?? 0].id, list: document.querySelector('.d-problems > summary')?.textContent } })
  check('a phone on its side, a pixel taller in between: Back to the list returns to Kingdom’s list', sideHome === 'backend.kingdom' && side.here === 'backend.kingdom', JSON.stringify({ sideHome, ...side }))
  const sideTitle = await page.evaluate(() => ({ top: window.__spike.renderer.screenRectOf(window.__spike.id('backend.kingdom'))[1], bar: document.getElementById('top').getBoundingClientRect().bottom }))
  check('and its title shows below the bar', sideTitle.top >= sideTitle.bar, JSON.stringify(sideTitle))
  await page.setViewport({ width: 320, height: 568, hasTouch: true, isMobile: true })
  await open('model=excalidraw')
  const exTotal = await page.evaluate(() => window.__spike.problems.list.length)
  const exShort = []
  for (let k = 0; k < exTotal; k++) {
    await page.evaluate(k => window.__spike.openProblem(k), k)
    await landed()
    await sleep(150)
    const s = await state()
    if (!s.strongVisible.enough) exShort.push([k, s.strongVisible.len])
  }
  check('at 320 × 568 every Excalidraw problem shows 16 px of its marked line, or most of a shorter one', exTotal > 0 && exShort.length === 0, JSON.stringify(exShort))
  await shot('ex-320-problem')
  await page.setViewport({ width: 1600, height: 1000 })

  // The Requests view lays out steps, not parts: no list, and ] keeps its own meaning.
  await open('model=knights-of-darkness&view=requests')
  st = await state()
  check('the Requests view lists no problems', st.summary === null && st.total === null, JSON.stringify(st))
  await key(']')
  st = await state()
  check('there ] with nothing selected says to select a card', /Select a card first/.test(st.toast), JSON.stringify(st))

  // A code map with nothing to flag (RealWorld on Express) says so and how it was judged; the search
  // command keeps the selection. This repo's own map is not one: it lists its own cycles.
  await open('model=rw-node-express')
  await page.click('.d-problems > summary')
  await sleep(300)
  const none = await page.evaluate(() => ({ summary: document.querySelector('.d-problems > summary')?.textContent, text: document.querySelector('.d-problems .d-hint')?.textContent, warn: window.__spike.renderer.warn, legend: !!document.querySelector('#arrows .a-problem') }))
  check('a map with no problems says none, how it judged, and marks nothing', none.summary === 'Problems · 0' && /^No problems listed here/.test(none.text ?? '') && /not judged/.test(none.text ?? '') && none.warn === null && !none.legend, JSON.stringify(none))
  await key(']')
  st = await state()
  check('there ] with nothing selected falls back to its usual hint', /Select a card first/.test(st.toast) && st.note === null, JSON.stringify(st))
  await shot('rw-none')
  const picked = await page.evaluate(() => { const s = window.__spike; s.select(s.tree.children[0][0]); return s.renderer.selected })
  await focusMap()
  await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control')
  await page.keyboard.type('>problems')
  await sleep(300)
  await page.keyboard.press('Enter')
  await sleep(300)
  st = await state()
  check('the search command on a map with none says so and keeps the selection', /No problems found/.test(st.toast) && picked > 0 && st.selected === picked, JSON.stringify(st))

  // Galaxy Wars: a larger map with uses against the grain; stepping works there and the mark holds.
  await open('model=galaxy-wars')
  st = await state()
  check('Galaxy Wars lists its problems', st.total > 0 && st.summary === `Problems · ${st.total}`, JSON.stringify(st))
  await page.click('.d-problems > summary')
  await sleep(200)
  await key(']')
  st = await state()
  check('Galaxy Wars: ] opens its first problem with its own line marked', st.note?.startsWith(`Problem 1 of ${st.total}`) === true && st.strongDrawn > 0, JSON.stringify(st))
  await shot('gw-problem-1')
  for (let k = 0; k < 5; k++) await key(']')
  st = await state()
  check('five more steps land on the sixth', st.at === 5, JSON.stringify({ at: st.at }))
  const gwJson = await page.evaluate(async () => await (await fetch('/models/galaxy-wars.json')).text())
  const moved = await page.evaluate(async text => {
    const s = window.__spike, out = []
    const rings = s.problems.list.flatMap((p, k) => (p.ring && p.ring.length > 3 ? [k] : []))
    for (const k of rings.slice(0, 6)) {
      s.openProblem(k)
      const before = s.problems.list[k], ids = [s.tree.els[before.a].id, s.tree.els[before.b].id]
      await s.swapModel(JSON.parse(text))
      const after = s.problems.list[s.problemAt]
      if (!after || s.tree.els[after.a].id !== ids[0] || s.tree.els[after.b].id !== ids[1]) out.push(k)
    }
    return { rings: rings.length, moved: out }
  }, gwJson)
  const replaced = await page.evaluate(async text => {
    const s = window.__spike, k = s.problems.list.findIndex(p => p.ring && p.ring.length > 3)
    s.openProblem(k)
    const p = s.problems.list[k], a = s.tree.els[p.a].id, b = s.tree.els[p.b].id
    const json = JSON.parse(text), one = json.relations.find(r => r.source.startsWith(a + '.') && r.target.startsWith(b + '.'))
    // Twenty uses back the other way: the two parts become a pair using each other, no longer this ring.
    json.relations.push(...Array.from({ length: 20 }, () => ({ ...one, source: one.target, target: one.source })))
    await s.swapModel(json)
    const now = s.problemAt >= 0 ? s.problems.list[s.problemAt] : null
    await s.swapModel(JSON.parse(text))
    return { was: p.title, now: now?.title ?? null, ring: now?.ring?.length ?? null, note: !!document.querySelector('.d-problem') }
  }, gwJson)
  const handBack = await page.evaluate(async text => {
    const s = window.__spike, client = s.tree.els.find(e => e.title === 'Browser client')
    s.select(s.id(client.id))
    const k = s.problems.list.findIndex(p => p.ring && p.ring.length > 3)
    s.openProblem(k)
    document.querySelector('.d-problem-nav button:nth-child(2)').focus()
    const p = s.problems.list[k], a = s.tree.els[p.a].id, b = s.tree.els[p.b].id
    const json = JSON.parse(text), one = json.relations.find(r => r.source.startsWith(a + '.') && r.target.startsWith(b + '.'))
    json.relations.push(...Array.from({ length: 20 }, () => ({ ...one, source: one.target, target: one.source })))
    await s.swapModel(json)
    const out = { selected: s.tree.els[s.renderer.selected]?.title ?? null, focus: document.activeElement?.tagName, note: !!document.querySelector('.d-problem') }
    await s.swapModel(JSON.parse(text))
    return out
  }, gwJson)
  check('a problem an update closes hands back the selection it was opened over, focus on its heading', handBack.selected === 'Browser client' && handBack.focus === 'H2' && !handBack.note, JSON.stringify(handBack))
  await key('Escape')
  check('a ring an edit turns into another problem is not shown as that problem', replaced.now === null || (replaced.now === replaced.was && replaced.ring > 3), JSON.stringify(replaced))
  check('an identical live update keeps each ring problem open as itself', moved.rings > 0 && moved.moved.length === 0, JSON.stringify(moved))
  await key('Escape')
  await page.evaluate(() => window.__spike.fit(0))
  await landed()
  const grainRow = await page.$('.d-problems li.k-grain button')
  check('Galaxy Wars lists a use against the grain', !!grainRow)
  await grainRow?.click()
  await landed()
  st = await state()
  check('a use against the grain opens with its why, its flagged uses first, and its lines', /Against the grain$/.test(st.note ?? '') && /against the grain/.test(st.why ?? '') && st.flagged.length === st.flaggedWant && st.flagged.every(f => f.first && f.tag === 'flagged') && st.strongDrawn > 0, JSON.stringify(st))
  await shot('gw-grain')

  // The problems as a journey under the bar, a cycle as its two ways, and what the graph says without its flagged uses.
  await open('model=knights-of-darkness')
  await page.evaluate(() => window.__spike.openProblem(0))
  await landed()
  const bar = () => page.evaluate(() => {
    const j = document.getElementById('journey'), s = window.__spike
    return { shown: !j.hidden, kind: j.className, stops: j.querySelectorAll('.j-stop').length, current: [...j.querySelectorAll('.j-stop')].findIndex(b => b.getAttribute('aria-current') === 'step'), pos: j.querySelector('.j-pos')?.textContent, routes: s.inv.drawn.routes.map(r => ({ ghost: !!r.ghost, red: r.color === 0xf87171, side: r.side })) }
  })
  let jb = await bar()
  const count = (await state()).total
  check('an open problem puts the list of problems on the journey bar, this one current', jb.shown && jb.kind === 'j-problems' && jb.stops === count && jb.current === 0 && jb.pos === `1 / ${count}`, JSON.stringify(jb))
  const ring = await page.evaluate(() => window.__spike.problems.list[0].ring.length - 1)
  check('a cycle is drawn as its ways round, the flagged one red, side by side', jb.routes.length === ring && jb.routes.filter(r => r.red).length >= 1 && jb.routes.every(r => r.side === 6 && !r.ghost), JSON.stringify(jb.routes))
  await page.evaluate(() => document.querySelectorAll('#journey .j-stop')[2].click())
  await landed()
  check('a stop on the bar opens that problem', (await state()).at === 2 && (await bar()).current === 2)
  await page.evaluate(() => document.querySelector('#journey .j-prev').click())
  await landed()
  check('the bar’s ← opens the previous problem', (await state()).at === 1)
  await page.evaluate(() => window.__spike.openProblem(0))
  await landed()
  const listed = (await state()).total
  await page.click('.d-whatif-toggle')
  await sleep(400)
  const wi = await page.evaluate(() => {
    const s = window.__spike, p = s.problems.list[0], d = document.querySelector('.d-whatif')
    return { mute: s.renderer.mute ? [...s.renderer.mute].sort().join() : null, rels: [...p.rels].sort().join(), text: d?.innerText ?? '', pressed: document.querySelector('.d-whatif-toggle').getAttribute('aria-pressed'), open: s.renderer.warn?.open.size, routes: s.inv.drawn.routes.map(r => !!r.ghost) }
  })
  check('What if takes the flagged uses off the map and says whether the cycle survives, as the graph’s answer only', wi.mute === wi.rels && wi.pressed === 'true' && /this cycle (is gone|is still found)/.test(wi.text) && /Cycles in .+: \d+ now, \d+ after/.test(wi.text) && /cannot say a refactoring/.test(wi.text), JSON.stringify(wi))
  check('the flagged way turns into a ghost route and loses its strong mark', wi.open === 0 && wi.routes.includes(true), JSON.stringify(wi))
  check('the preview changes neither the map nor its problems', (await state()).total === listed && (await page.evaluate(() => window.__spike.problems.list.length)) === listed)
  await shot('kod-whatif')
  await key('Escape')
  const ended = await page.evaluate(() => ({ mute: window.__spike.renderer.mute, note: !!document.querySelector('.d-problem'), pressed: document.querySelector('.d-whatif-toggle')?.getAttribute('aria-pressed'), strong: window.__spike.renderer.warn?.open.size }))
  check('Esc ends the preview first, the problem still open with its marks back', ended.mute === null && ended.note && ended.pressed === 'false' && ended.strong > 0, JSON.stringify(ended))
  await page.click('.d-whatif-toggle')
  await sleep(200)
  await page.evaluate(() => document.querySelector('#journey .j-next').click())
  await landed()
  check('moving to another problem ends the preview', await page.evaluate(() => window.__spike.renderer.mute === null && window.__spike.problemAt === 1))
  await key('Escape')
  check('Esc puts the problem down, and its journey with it', !(await bar()).shown && !(await state()).note)

  // Coupling: why a card ranks where it does, apart from any problem.
  await open('model=knights-of-darkness&layout=coupling')
  await key('.')
  const why = await page.evaluate(() => {
    const d = document.querySelector('.d-why-rank')
    if (!d) return null
    d.open = true
    return { summary: d.querySelector('summary').textContent, rank: window.__spike.renderer.ranking.rank[window.__spike.renderer.selected] }
  })
  await sleep(300)
  const told = await page.evaluate(() => {
    const d = document.querySelector('.d-why-rank'), s = window.__spike
    return { text: d.innerText, partners: d.querySelectorAll('.d-rank-partners li').length, rings: s.inv.drawn.rings.length }
  })
  check('a card ranked by coupling explains its rank: breadth, volume and their sum', why?.summary === `Why #${why?.rank}?` && /Breadth \d\.\d\d: reaches \d+ of \d+ siblings/.test(told.text) && /Volume \d\.\d\d: \d+ relations? across its edge/.test(told.text) && /Rank score \d\.\d\d = breadth/.test(told.text), JSON.stringify({ why, told }))
  check('open, the siblings it reaches are outlined on the map, one per row', told.partners > 0 && told.rings === told.partners, JSON.stringify(told))
  check('it names its strongest relationship, and tells the Coupling lens apart from rank, and centrality from guilt', /Strongest relationship: with .+, \d+ relations?/.test(told.text) && /Coupling colour lens shades by relations crossing/.test(told.text) && /Central is not guilty/.test(told.text), told.text)
  await page.evaluate(() => [...document.querySelectorAll('.d-why-rank button')].find(b => b.textContent.startsWith('Compare with'))?.click())
  await sleep(300)
  const cmp = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.d-rank-table tr')].map(r => r.firstElementChild.textContent), cols: document.querySelectorAll('.d-rank-table tr:first-child th').length, cyan: window.__spike.inv.drawn.rings.filter(r => r.color === 0x22d3ee).length }))
  check('Compare with #2 sets the next card’s parts beside it and outlines its siblings too', cmp.cols === 3 && ['Siblings reached', 'Relations', 'Breadth', 'Volume', 'Score'].every(r => cmp.rows.includes(r)) && cmp.cyan > 0, JSON.stringify(cmp))
  await shot('kod-why-rank')
  await page.evaluate(() => [...document.querySelectorAll('.d-why-rank .d-link')].find(b => b.textContent.startsWith('Open its'))?.click())
  await sleep(400)
  check('the strongest relationship opens its arrow, with its lines', await page.evaluate(() => document.querySelector('#details .d-kind')?.textContent === 'Arrow' && document.querySelectorAll('#details .d-edge li[data-rel]').length > 0))

  // Rank, its Why and its comparison frame the cards compared, at their level, clear of the panel:
  // never the selected card's inside (this repo's own map, where #1 is a large container).
  await page.setViewport({ width: 1440, height: 900 })
  await open('model=zoom-in-architecture&layout=coupling')
  await landed()
  const framedRank = () => page.evaluate(() => {
    const s = window.__spike, R = s.renderer, t = s.tree, sel = R.selected, rank = R.ranking.rank, frames = s.freeFrames()
    const seen = i => { const [x, y, w, h] = R.screenRectOf(i); return frames.some(([l, top, r, b]) => x >= l - 1 && y >= top - 1 && x + w <= r + 1 && y + h <= b + 1) }
    const want = rank[sel] === 1 ? 2 : rank[sel] - 1, rival = t.children[t.parent[sel]].find(k => rank[k] === want)
    const partners = [...document.querySelectorAll('.d-rank-partners b')].map(b => t.children[t.parent[sel]].find(k => t.els[k].title === b.textContent))
    return { sel: t.els[sel].title, rival: t.els[rival].title, inside: R.breadcrumb().includes(sel), pair: seen(sel) && seen(rival), partners: partners.filter(k => k > 0 && !seen(k)).map(k => t.els[k].title) }
  })
  await key('.')
  const ranked = await framedRank()
  await page.click('.d-why-rank summary')
  await sleep(200)
  await landed()
  const whyFramed = await framedRank()
  await page.evaluate(() => [...document.querySelectorAll('.d-why-rank button')].find(b => b.textContent.startsWith('Compare with')).click())
  await sleep(200)
  await landed()
  const compared = await framedRank()
  await shot('coupling-compare-framed')
  check('. frames the #1 beside the card it is compared with, not its inside', !ranked.inside && ranked.pair, JSON.stringify(ranked))
  check('Why frames the card with the siblings it reaches', !whyFramed.inside && whyFramed.partners.length === 0, JSON.stringify(whyFramed))
  check('Compare frames the two cards compared together', !compared.inside && compared.pair, JSON.stringify(compared))

  // Compare's answer comes into view where it is pressed, and the comparison is in the address:
  // a reload and Back set it back, both cards framed, on a desktop, a phone and at 200%.
  for (const [name, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['200%', { width: 720, height: 450, deviceScaleFactor: 2 }]]) {
    await page.setViewport(vp)
    await open('model=zoom-in-architecture&layout=coupling')
    await landed()
    const answer = () => page.evaluate(() => {
      const s = window.__spike, R = s.renderer, t = s.tree, sel = R.selected, rank = R.ranking.rank, frames = s.freeFrames()
      const seen = i => { const [x, y, w, h] = R.screenRectOf(i); return frames.some(([l, top, r, b]) => x >= l - 1 && y >= top - 1 && x + w <= r + 1 && y + h <= b + 1) }
      const rival = sel > 0 ? t.children[t.parent[sel]].find(k => rank[k] === (rank[sel] === 1 ? 2 : rank[sel] - 1)) : -1
      const tab = document.querySelector('.d-rank-table')?.getBoundingClientRect(), d = document.getElementById('details').getBoundingClientRect()
      const mid = tab ? tab.top + tab.height / 2 : NaN
      return {
        rank: new URLSearchParams(location.search).get('rank'), at: new URLSearchParams(location.search).get('at'),
        pressed: document.querySelector('.d-rank-compare')?.previousElementSibling?.getAttribute('aria-pressed') ?? null,
        centre: Math.round(mid), inView: mid >= Math.max(0, d.top) && mid <= Math.min(innerHeight, d.bottom),
        both: sel > 0 && rival > 0 && seen(sel) && seen(rival), inside: R.breadcrumb().includes(sel),
      }
    })
    await key('.')
    await page.click('.d-why-rank summary')
    await sleep(200)
    await landed()
    await page.evaluate(() => [...document.querySelectorAll('.d-why-rank button')].find(b => b.textContent.startsWith('Compare with')).click())
    await sleep(900)
    await landed()
    const pressed = await answer()
    await shot(`coupling-compare-${name}`)
    check(`${name}: Compare brings its table into view and names the comparison in the address`, pressed.inView && pressed.pressed === 'true' && pressed.both, JSON.stringify(pressed))
    // The address follows the view on the next tick of the page's timer.
    await sleep(1000)
    check(`${name}: the address names the comparison`, (await answer()).rank === 'compare', JSON.stringify(await answer()))
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction(() => window.__spike?.ready, { timeout: 60000 })
    await landed()
    await sleep(400)
    const reloaded = await answer()
    await shot(`coupling-compare-${name}-reloaded`)
    check(`${name}: a reload sets the comparison back, both cards framed and its table in view`, reloaded.rank === 'compare' && reloaded.pressed === 'true' && reloaded.inView && reloaded.both && !reloaded.inside, JSON.stringify(reloaded))
    // Away to the card compared with, then Back to the comparison.
    await page.evaluate(() => document.querySelector('.d-rank-table th button').click())
    await sleep(300)
    await landed()
    await sleep(1000)
    const away = await answer()
    await page.evaluate(() => history.back())
    await sleep(300)
    await landed()
    const back = await answer()
    check(`${name}: Back from the card compared with sets the comparison back`, away.at !== reloaded.at && away.rank === null && back.at === reloaded.at && back.pressed === 'true' && back.inView && back.both, JSON.stringify({ away, back }))
  }
  await page.setViewport({ width: 1600, height: 1000 })

  // A problem's two cards framed are what the reader asked to see, over a card flown to before:
  // a narrower window frames both again, and the first size frames them as they were.
  await open('model=knights-of-darkness')
  await page.evaluate(() => { const s = window.__spike; s.fly(s.tree.children[0][0]) })
  await landed()
  await page.evaluate(() => window.__spike.openProblem(0))
  await sleep(200)
  await landed()
  const framing = () => page.evaluate(() => {
    const s = window.__spike, p = s.problems.list[s.problemAt], [l, t, r, b] = s.freeFrames()[0]
    const inside = i => { const [x, y, w, h] = s.renderer.screenRectOf(i); return x >= l - 1 && y >= t - 1 && x + w <= r + 1 && y + h <= b + 1 }
    return { both: inside(p.a) && inside(p.b), cam: [s.cam.x, s.cam.y, s.cam.z] }
  })
  const framedAt = await framing()
  await page.setViewport({ width: 1000, height: 900 })
  await sleep(1500)
  await landed()
  const narrow = await framing()
  await page.setViewport({ width: 1600, height: 1000 })
  await sleep(1500)
  await landed()
  const again = await framing()
  const same = again.cam.every((v, k) => Math.abs(v - framedAt.cam[k]) <= 1e-6 * Math.max(1, Math.abs(framedAt.cam[k])))
  check('a resize after a problem is framed keeps its two cards framed, and the old size frames them as before', framedAt.both && narrow.both && again.both && same, JSON.stringify({ framedAt, narrow, again }))

  check('no page errors', errors.length === 0, errors.join('\n'))
} catch (e) {
  failed++
  console.log('FAIL', 'scenario threw', e?.stack ?? e)
} finally {
  await browser.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
