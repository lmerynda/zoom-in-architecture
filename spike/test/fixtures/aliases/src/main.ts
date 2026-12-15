import { search as match } from './logic'
import order from './logic'
import * as all from './logic'

const title = 'a · b'
const step = title.match(/^(\d+) · /)?.[1]
const options = { search: 1, order: 2 }
const found = match('a', title)
const ranked = order([3, 1])
console.log(step, options, found, ranked, all.LIMIT)
