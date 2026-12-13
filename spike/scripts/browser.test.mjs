import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('browser launches', () => {
  it('every script launches Chrome through browser.mjs, which runs one browser at a time', () => {
    const dir = import.meta.dirname
    const direct = readdirSync(dir).filter(f => /\.m?[jt]s$/.test(f) && f !== 'browser.mjs' && f !== 'browser.test.mjs')
      .filter(f => /puppeteer\.launch\(|\.launch\(\s*\{\s*executablePath/.test(readFileSync(join(dir, f), 'utf8')) && !/from '\.\/browser\.mjs'/.test(readFileSync(join(dir, f), 'utf8')))
    expect(direct, "launch Chrome with launch() from './browser.mjs'").toEqual([])
  })
})
