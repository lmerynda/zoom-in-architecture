import { match } from './logic.js'
class Filter {
  async apply(match) {
    return match(1)
  }
}
console.log('Imported', match(2))
console.log('Local', await new Filter().apply(n => 'callback ' + n))
