// One browser at a time on this machine: every suite, probe and recording launches Chrome here.
// A software-rendered WebGL page takes several cores, so runs from parallel worktrees wait their
// turn on a lock folder (ZOOM_BROWSER_LOCK, else zoom-browser.lock in the temp folder) instead of
// sharing the CPU. The lock goes when the browser closes or the process ends; a lock older than
// 20 minutes is taken as left by a run that died. A wrapper that already holds the lock for this
// process says so in ZOOM_BROWSER_HELD (the same path), so the run does not wait on itself.
import puppeteer from 'puppeteer-core'
import { mkdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const lock = process.env.ZOOM_BROWSER_LOCK ?? join(tmpdir(), 'zoom-browser.lock')
const stale = 20 * 60_000
let held = false

const release = () => { if (held) { held = false; rmSync(lock, { recursive: true, force: true }) } }
process.on('exit', release)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { release(); process.exit(130) })

// A long run keeps its lock fresh, so only a dead run's lock goes stale.
const keep = () => { const t = setInterval(() => { if (!held) return clearInterval(t); try { const now = new Date(); utimesSync(lock, now, now) } catch { /* taken away */ } }, 60_000); t.unref() }

async function acquire() {
  let said = false
  for (;;) {
    try { mkdirSync(lock); held = true; keep(); return } catch (e) { if (e.code !== 'EEXIST') throw e }
    try { if (Date.now() - statSync(lock).mtimeMs > stale) { rmSync(lock, { recursive: true, force: true }); continue } } catch { continue }
    if (!said) { console.error(`waiting for another browser run to finish (${lock})`); said = true }
    await new Promise(r => setTimeout(r, 2000))
  }
}

/** puppeteer.launch, after the machine's other browser runs have finished. */
export async function launch(opts) {
  if (!held && process.env.ZOOM_BROWSER_HELD !== lock) await acquire()
  const browser = await puppeteer.launch(opts)
  browser.on('disconnected', release)
  return browser
}
