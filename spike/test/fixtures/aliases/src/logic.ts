// Search words in titles.
export function search(q: string, text: string): number { return text.indexOf(q) }
export default function rank(xs: number[]): number[] { return xs.sort() }
export const LIMIT = 3
